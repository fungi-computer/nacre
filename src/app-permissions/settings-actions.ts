import { forkableAppsSchema } from "@fungi.computer/agar/apps/fork";
import {
  noInput,
  settingsChange,
  settingsQuestion,
  settingsRead,
} from "@fungi.computer/agar/settings";
import { workbenchDirectorySchema } from "../workbench-directory.js";
import {
  ownerApprovedCapabilities,
  parseAppId,
  parseReleaseId,
  parseStableRoute,
  type AppCapabilityId,
} from "@fungi.computer/puffball";
import * as z from "zod";
import { installationPhaseSchema } from "./installation-progress.js";
import { permissionCatalog } from "./catalog.js";
import { updateDecisionSchema } from "./held-updates.js";
import {
  appAuthoritySchema,
  grantChangeSchema,
  type GrantChange,
} from "./installation.js";
import {
  appPermissionPageSchema,
  appPermissionsWireSchema,
  permissionPinsSchema,
  type AppPermissionsViewData,
  type PermissionPins,
} from "./permissions.js";

/** An App as its host's list names it; an App never takes the key apart. */
const appKey = z.string().min(1).max(256);
const releaseId = z.string().min(1).max(256);

/** Text in exactly the form Puffball writes it. */
const written = (parse: (text: string) => string, message: string) =>
  z.string().refine((text) => {
    try {
      return parse(text) === text;
    } catch {
      return false;
    }
  }, message);

/** A host that has stored nothing for an App yet starts at zero. */
const authorityVersion = z.number().int().nonnegative();
/** What the person read. */
const pins = permissionPinsSchema.extend({
  authorityVersion,
}) satisfies z.ZodType<PermissionPins>;
const page = appPermissionPageSchema.extend({
  /** What the App may do, and what it asks for. */
  permissions: appPermissionsWireSchema.extend({
    /** What the App may do now. */
    authority: appAuthoritySchema.extend({ authorityVersion }),
  }),
}) satisfies z.ZodType<AppPermissionsViewData>;

/** How a host answered one save; "owner_required" and "stale" change nothing. */
const saved = z.enum([
  "accepted",
  "stale",
  "refused",
  "owner_required",
  "unavailable",
  "unconfirmed",
]);

/** What the App permissions page asks its host for. */
export const appPermissionActions = {
  /** Every App, with its permission facts. */
  list: settingsRead("apps.list", noInput, workbenchDirectorySchema),
  /** One App's permissions, as the shared editor shows them. */
  read: settingsRead(
    "apps.read-permissions",
    z.strictObject({ appKey }),
    z.discriminatedUnion("kind", [
      z.object({
        /** The App can be shown. */
        kind: z.literal("permissions"),
        /** What the editor shows. */
        page,
        /** An update that is still being installed; the page follows it here. */
        updating: z
          .object({
            /** The request that installs it. */
            requestId: z.string(),
            /** The version on its way. */
            releaseId,
            /** How far it is. */
            phase: installationPhaseSchema,
          })
          .optional(),
      }),
      z.object({
        /** The App is gone, or its permissions cannot be read. */
        kind: z.literal("unavailable"),
      }),
    ]),
  ),
  /**
   * Save permission changes. Refused with code "own-access" or "host-approved"
   * for a change only the host may make: ask `confirmPermissions` instead.
   */
  save: settingsChange(
    "apps.save-permissions",
    z.strictObject({
      appKey,
      pins,
      /** What changes; nothing else does. */
      changes: z.array(grantChangeSchema).min(1).max(64),
    }),
    z.object({
      /** How the host answered. */
      result: saved,
    }),
  ),
  /** Answer an update that asks for more; the same two codes refuse it. */
  decideUpdate: settingsChange(
    "apps.decide-update",
    z.strictObject({
      appKey,
      pins,
      /** The answer, and the update it answers. */
      decision: updateDecisionSchema,
    }),
    z.object({
      /** How the host answered. */
      result: saved,
      /** Why it was not done, or null. */
      reason: z.string().nullable(),
    }),
  ),
  /** Change what only the host may change: full access, approvals, this App itself. */
  confirmPermissions: settingsQuestion(
    "apps.confirm-permissions",
    z.strictObject({
      appKey,
      /** What changes; nothing else does. */
      changes: z.array(grantChangeSchema).min(1).max(64),
    }),
  ),
  /** Answer an update that asks for access only the host may give. */
  confirmUpdate: settingsQuestion(
    "apps.confirm-update",
    z.strictObject({
      appKey,
      /** The held version. */
      releaseId,
    }),
  ),
  /**
   * Move an App to a newer version, or to exactly the one an owner names:
   * then `source` says whose version it is.
   */
  chooseVersion: settingsQuestion(
    "apps.choose-version",
    // The host's window shows these, so an App can't put words of its own there.
    z.strictObject({
      appKey,
      /** The version to move to. */
      releaseId: written(parseReleaseId, "That isn't a Release ID"),
      /** Whose version it is, when it is not the App's own. */
      source: z
        .strictObject({
          /** The App that owns the version. */
          appId: written(parseAppId, "That isn't an App ID"),
          /** The page of it to open, or null for its first. */
          surfaceRoute: written(
            parseStableRoute,
            "That isn't a page of an App",
          ).nullable(),
        })
        .optional(),
    }),
  ),
  /** Put an App back on its default version. */
  resetVersion: settingsQuestion(
    "apps.reset-version",
    z.strictObject({ appKey }),
  ),
  /** Switch an App off and keep its data and permissions. */
  remove: settingsQuestion("apps.remove", z.strictObject({ appKey })),
  /** The Apps that were removed, newest first. */
  listRemoved: settingsRead(
    "apps.list-removed",
    noInput,
    z.object({
      /** The removed Apps. */
      apps: z.array(
        z.object({
          appKey,
          /** What people call it. */
          name: z.string(),
          /** Its own icon, or null. */
          icon: z.string().nullable(),
          /** Its monthly payment has not been stopped yet. */
          stoppingPayment: z.boolean(),
        }),
      ),
    }),
  ),
  /** Switch a removed App on again, with the permissions it had. */
  addBack: settingsQuestion("apps.add-back", z.strictObject({ appKey })),
  /** The Apps this person can copy: their maker shares the source. */
  forkable: settingsRead("apps.forkable", noInput, forkableAppsSchema),
  /** The copies the Team has made, each with where it is built and published. */
  copies: settingsRead(
    "apps.copies",
    noInput,
    z.object({
      /** One entry for each copy. */
      copies: z.array(
        z.object({
          /** The copy. */
          appId: z.string().min(1),
          /** The App it was copied from. */
          platformAppId: z.string().min(1),
          /** Its source repository in Team Git. */
          repository: z.string().min(1),
          /** Where the copy is built and published. */
          releasesUrl: z.url(),
        }),
      ),
    }),
  ),
  /** Copy an App into the Team, with a source repository of its own. */
  fork: settingsChange(
    "apps.fork",
    z.strictObject({ appKey }),
    z.object({
      /** The copy. */
      appId: z.string().min(1),
      /** Its source repository in Team Git. */
      repository: z.string().min(1),
      /** Where the copy is built and published, on a host that has a page for it. */
      releasesUrl: z.url().optional(),
    }),
  ),
};

/** Permissions only the host's own window may give or take, for any App. */
const hostApproved: ReadonlySet<AppCapabilityId> = new Set<AppCapabilityId>([
  ...ownerApprovedCapabilities,
  "approvals",
]);
const hostApprovedLabels: ReadonlySet<string> = new Set(
  [...hostApproved].map((capability) => permissionCatalog[capability].label),
);

/** Why a Settings App must leave a change of App access to its host. */
export type AppAccessRefusal = "own-access" | "host-approved";

/**
 * What a Settings App may never do to App access: change its own, or change
 * full access or approvals for any App. Every host applies this one rule.
 */
export function appAccessRefusal(
  asked: Readonly<{
    /** The App that asks is the App that would change. */
    self: boolean;
    changes?: readonly Pick<GrantChange, "capability">[];
    /** What an accepted update would give, as the person was shown it. */
    asks?: readonly Readonly<{ label: string }>[];
  }>,
): AppAccessRefusal | null {
  if (asked.self) return "own-access";
  return asked.changes?.some(({ capability }) =>
    hostApproved.has(capability),
  ) === true ||
    asked.asks?.some(({ label }) => hostApprovedLabels.has(label)) === true
    ? "host-approved"
    : null;
}
