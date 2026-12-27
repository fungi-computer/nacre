import { installingAppSchema } from "./installing-app.js";
import * as Schema from "effect/Schema";
import {
  appCapabilityIdSchema,
  appDeclaredCommandSchema,
  type AppCapabilityId,
  appCallsSchema,
} from "@fungi.computer/puffball/app";
import { hostActorSchema } from "@fungi.computer/puffball/app-method-runtime";
import {
  releaseIdSchema,
  stableRouteSchema,
  sha256DigestSchema as effectSha256DigestSchema,
} from "@fungi.computer/puffball/effect";
import {
  appDeclaredGillSchema,
  appGillParamsSchema,
  type AppDeclaredGill,
} from "@fungi.computer/gills";
import * as z from "zod";

export { installingAppSchema } from "./installing-app.js";

/** An App address selects a host default or a specific installation. */
export const appAddressSchema = z.lazy(() =>
  z.union([
    z.strictObject({
      /** Marks an address that selects a host default App. */
      kind: z.literal("default"),
      /** The App whose host default is selected. */
      appId: z.string().min(1),
    }),
    z.strictObject({
      /** Marks an address that selects one installation. */
      kind: z.literal("installation"),
      /** The installation that is selected. */
      installationId: z.string().min(1),
    }),
  ]),
);

/** Host-reported progress of applying a revised App authority version. */
export const appAuthorityEnforcementSchema = z.lazy(() =>
  z.strictObject({
    /** The host's id for the authority change being applied. */
    requestId: z.string().min(1),
    /** The App address whose authority changed. */
    address: appAddressSchema,
    /** The authority version being applied. */
    authorityVersion: z.number().int().positive(),
    /** How far the change has progressed. */
    state: z.enum({
      /** The change needs no delivery. */
      unaffected: "unaffected",
      /** Some deliveries are still unconfirmed. */
      pending: "pending",
      /** Every delivery was confirmed. */
      applied: "applied",
      /** Nothing is outstanding, but not every delivery was confirmed. */
      expired: "expired",
    }),
    /** How many deliveries of the change are still unconfirmed. */
    outstanding: z.number().int().nonnegative(),
  }),
);

/** Decoded address of a default App or an installation. */
export type AppAddress = z.output<typeof appAddressSchema>;
/** Stable identity of one App address across directory and settings views. */
export const addressKey = (address: AppAddress) =>
  address.kind === "default"
    ? `default:${address.appId}`
    : `installation:${address.installationId}`;
/** A host-reported authority change and its remaining work. */
export type AppAuthorityEnforcement = z.output<
  typeof appAuthorityEnforcementSchema
>;

/** A Release-declared Gill, preserving its rows/surface discrimination. */
export type AppDirectoryGill = AppDeclaredGill;

/** The version a Team chose for one App instead of the platform's. */
export const appOverrideSchema = z.strictObject({
  /** The App the override names. */
  appId: z.string().min(1).optional(),
  /** The Release the override pins. */
  releaseId: z.string().min(1),
  /**
   * The surface route the override pins, or null when it pins none.
   */
  surfaceRoute: z.string().min(1).nullable(),
});

/** Reusable App metadata supplied by an embedding host; it conveys no permissions. */
export const appDirectoryEntrySchema = z.strictObject({
  /** The address that selects this App. */
  address: appAddressSchema,
  /** The installation this row describes, or null when it describes none. */
  installationId: z.string().min(1).nullable(),
  /** The id of the App surface this row opens. */
  surfaceId: z.string().min(1),
  /** The App's id. */
  appId: z.string().min(1),
  /** The name shown for the App. */
  displayName: z.string().trim().min(1).optional(),
  /** The App's icon, or null when it has none. */
  icon: z.string().min(1).nullable().optional(),
  /** The Release the row runs, or null when none is recorded. */
  releaseId: z.string().min(1).nullable(),
  /** The version of the App's authority. */
  authorityVersion: z.number().int().nonnegative(),
  /**
   * Progress of applying a revised authority version, or null when none is in
   * progress.
   */
  enforcement: appAuthorityEnforcementSchema.nullable(),
  /** The kinds of handler the App offers, such as file.open. */
  handlers: z.array(z.literal("file.open")),
  /** The roles the App can fill. */
  roles: z.array(z.string().min(1)),
  /** Set when the Release enforces a scoped key's repositories itself. */
  repositoryScopedKeys: z.literal(true).optional(),
  /** Capabilities the Release declares: the ceiling for host consent, never a grant. */
  declaredCapabilities: z.array(z.string().min(1)),
  /** The calls the App's Release declares. */
  calls: z
    .unknown()
    .transform((value) => Schema.decodeUnknownSync(appCallsSchema)(value))
    .optional(),
  /** The commands the App's Release declares. */
  commands: z
    .array(z.unknown())
    .transform((values) =>
      values.map((value) =>
        Schema.decodeUnknownSync(appDeclaredCommandSchema)(value),
      ),
    ),
  /** The Gills the App's Release declares. */
  gills: z.array(z.unknown()).transform((values): AppDirectoryGill[] =>
    values.map((value) =>
      Schema.decodeUnknownSync(appDeclaredGillSchema, {
        onExcessProperty: "error",
      })(value),
    ),
  ),
  /** Whether the App can be opened now. */
  availability: z.enum({
    /** The App can be opened. */
    available: "available",
    /** The App cannot be opened now. */
    unavailable: "unavailable",
  }),
  /** The App's surface, or null when it has none. */
  surface: z
    .strictObject({
      /** The public Surface route, or null for a Team-owned private UI. */
      stableRoute: z.string().min(1).nullable(),
    })
    .nullable(),
  /** The path, starting with a slash, where the surface is served. */
  surfacePath: z.string().startsWith("/"),
});
/** An App directory row before host-specific permissions are attached. */
export type AppDirectoryEntry = z.output<typeof appDirectoryEntrySchema>;
/** A host-resolved role selection; a surface address is not launch authority. */
export const appRoleSelectionSchema = z.strictObject({
  /** The surface selected for the role, or null when none is. */
  surfaceId: z.string().min(1).nullable(),
  /** Whether an App is selected for the role. */
  chosen: z.boolean(),
});
const sha256DigestSchema = z.custom<typeof effectSha256DigestSchema.Type>(
  Schema.is(effectSha256DigestSchema),
);
const capabilityIdSchema = z.custom<AppCapabilityId>(
  Schema.is(appCapabilityIdSchema),
);
const approvalVersionSchema = z.number().int().positive();
const operationNamesSchema = z
  .array(z.string().min(1))
  .refine(
    (values) => new Set(values).size === values.length,
    "Operations must be unique",
  )
  .readonly();
const operationFingerprintsSchema = z
  .record(z.string().min(1), z.string().min(1))
  .readonly();

/** One resource, such as a Computer or an Agent, that an approval is limited to. */
const approvedResourceSchema = z
  .strictObject({
    /** What kind of resource this is, such as a Computer or an Agent. */
    kind: z.string().min(1),
    /** The host's id for the resource. */
    id: z.string().min(1),
  })
  .readonly();

/**
 * One capability the Team approved, with the operations and resources it
 * covers.
 */
const approvedGrantSchema = z
  .strictObject({
    /** The capability the Team approved. */
    capability: capabilityIdSchema,
    /** Always true: only an approval is ever stored. */
    capabilityApproved: z.literal(true),
    /** The operations the approval covers. */
    operations: operationNamesSchema,
    /** What each approved operation did when the Team approved it. */
    fingerprints: operationFingerprintsSchema,
    /** Every resource of the Team ("tenant-scope"), or only the named ones. */
    resources: z.union([
      z.literal("tenant-scope"),
      z.array(approvedResourceSchema).readonly(),
    ]),
  })
  .readonly();

/** What the Team has approved for one App, as the host stores it. */
const appAuthoritySchema = z.strictObject({
  /** Counts each change to the approvals; a save names the version it read. */
  authorityVersion: z.number().int().positive(),
  /** Digest of the declared operations the approvals were made against. */
  declaredOperationsDigest: sha256DigestSchema,
  /** The approvals, one per capability. */
  approvedGrants: z
    .array(approvedGrantSchema)
    .refine(
      (grants) =>
        new Set(grants.map((grant) => grant.capability)).size === grants.length,
      "Capabilities must be unique",
    )
    .refine(
      (grants) =>
        grants.every((grant) => {
          const names = Object.keys(grant.fingerprints);
          return (
            names.length === grant.operations.length &&
            grant.operations.every((operation) => names.includes(operation))
          );
        }),
      "Every approved operation needs exactly one fingerprint",
    )
    .readonly(),
  /** Who approved and when, or null when nothing was approved yet. */
  approval: z
    .strictObject({
      /** The member, Agent or Team key that approved. */
      by: hostActorSchema,
      /** When the approval was made, in epoch milliseconds. */
      at: z.number().int().nonnegative(),
      /** The authority version the approval produced. */
      authorityVersion: approvalVersionSchema,
    })
    .readonly()
    .nullable(),
});

/** What the selected Release can do, derived from the host's descriptors. */
const declaredOperationsSchema = z.strictObject({
  /** Digest of the artifact these operations were derived from. */
  artifactDigest: sha256DigestSchema,
  /** Digest of the whole declared set; a save names the digest it read. */
  digest: sha256DigestSchema,
  /** The capabilities the Release declares and the operations each offers. */
  capabilities: z
    .array(
      z
        .strictObject({
          /** The capability the Release declares. */
          capability: capabilityIdSchema,
          /** The operations the capability offers this Release. */
          operations: operationNamesSchema,
          /** What each operation does. */
          fingerprints: operationFingerprintsSchema,
        })
        .readonly(),
    )
    .readonly(),
});

/**
 * An App update that asks for more access than the running version and waits
 * for a person. An answer names the Release and the declared operations read
 * here, so it can never approve something that was not shown.
 */
export const heldUpdateViewSchema = z.strictObject({
  /** The Release that waits. */
  releaseId: z.string().min(1),
  /** Digest of what that Release can do, as shown here. */
  declaredOperationsDigest: sha256DigestSchema,
  /** Digest of exactly what `asks` lists; an answer to anything else is refused. */
  asksDigest: sha256DigestSchema,
  /** Waiting for an answer, or declined and still available. */
  state: z.enum({
    /** Nobody has answered yet. */
    waiting: "waiting",
    /** A person kept the running version; the update can still be taken. */
    declined: "declined",
  }),
  /**
   * The App follows its platform's default, so it still gets that default's
   * later versions after a decline; absent when it stays on one version.
   */
  followsDefault: z.literal(true).optional(),
  /** Everything the update adds, in the permission catalog's words. */
  asks: z
    .array(
      z
        .strictObject({
          /** The permission's name. */
          label: z.string().min(1),
          /** What the permission allows. */
          description: z.string().min(1),
          /** What to consider before allowing it, or null. */
          warning: z.string().nullable(),
          /** The exact new operations, when the label alone would not say. */
          details: z.array(z.string().min(1)).readonly(),
          /** Methods of other Apps it would call, as the App itself wrote them. */
          calls: z
            .array(
              z
                .strictObject({
                  /** The other App's id. */
                  appId: z.string().min(1),
                  /** The method's name in that App. */
                  method: z.string().min(1),
                })
                .readonly(),
            )
            .readonly(),
        })
        .readonly(),
    )
    .readonly(),
});
/** Decoded update that waits for a person. */
export type HeldUpdateView = z.output<typeof heldUpdateViewSchema>;

/**
 * What one App row says about permissions: the Team's stored approvals (null
 * when no installation exists yet), the Release's declared operations, the
 * artifact digest and whether the viewer may edit. A save pins the artifact
 * digest and the declared-operations digest from here.
 */
export const appPermissionFactsSchema = z.strictObject({
  /** The Team's stored approvals, or null when the App is not installed yet. */
  authority: appAuthoritySchema.nullable(),
  /** What the selected Release can do, and which Team facts it asks to read, such as billing. */
  declaredOperations: declaredOperationsSchema,
  /** Digest of the artifact the declared operations describe. */
  artifactDigest: sha256DigestSchema,
  /** Whether the person reading the row may change its permissions. */
  canEdit: z.boolean(),
  /** An update that asks for more and waits for a person; absent when none. */
  update: heldUpdateViewSchema.optional(),
  /** A newer public Release the person may select. Selection still checks access. */
  availableUpdate: z
    .strictObject({
      /** Exact Release to select, even if the surface moves again. */
      releaseId: z.string().max(67).refine(Schema.is(releaseIdSchema)),
      /** The installed App's public surface. */
      surfaceRoute: z.string().max(64).refine(Schema.is(stableRouteSchema)),
      /** Public Surface revision for the installed Release. */
      currentSequence: z.int().nonnegative(),
      /** Public Surface revision for the offered Release. */
      nextSequence: z.int().nonnegative(),
    })
    .optional(),
});
/** Decoded permission facts attached to an App directory row. */
export type AppPermissionFacts = z.output<typeof appPermissionFactsSchema>;

/** A rejected directory identity; no executable metadata or launch authority. */
export const rejectedAppSchema = z.strictObject({
  /** The rejected record's installation, or null when it has none. */
  installationId: z.string().min(1).nullable(),
  /** The rejected record's App, or null when unknown. */
  appId: z.string().min(1).nullable(),
  /** The name shown for the rejected record. */
  displayName: z.string().min(1),
  /** Verified declared icon, or null when the root could not be read. */
  icon: z.string().min(1).nullable().optional(),
  /** The host's existing reinstall command for this exact installation. */
  reinstallCommand: z.string().min(1).optional(),
  /** Preparation the owner needs before running the host's reinstall command. */
  reinstallHint: z.string().min(1).optional(),
  /** Typed saved-Release failure, when the host verifies Oyster Releases. */
  cause: z
    .enum({
      /** The saved Release cannot be decoded by this Oyster. */
      invalid_release: "invalid_release",
      /** A saved Release object is missing. */
      artifact_missing: "artifact_missing",
      /** Saved Release bytes do not match their recorded contents. */
      digest_mismatch: "digest_mismatch",
      /** A file belonging to the App's saved Release is missing. */
      asset_missing: "asset_missing",
    })
    .optional(),
});

/** An App that works on its earlier version because its update failed. */
export const notUpdatedAppSchema = z.strictObject({
  /** The installation this entry describes. */
  installationId: z.string().min(1),
  /** The name shown for the App. */
  displayName: z.string().min(1),
  /** One plain sentence: why the update failed. */
  reason: z.string().min(1),
});

/**
 * What the Team's shell App has saved, for the person asking. A shell that has
 * nothing saved under a key can draw its own default for it at once, without
 * asking its backend first.
 */
export const shellStorageSchema = z.strictObject({
  /** The storage keys something is saved under, for the Team or this person. */
  savedKeys: z.array(z.string().min(1)),
  /** Whether this person may save for the whole Team. */
  canWriteTeam: z.boolean(),
});

/**
 * A host's Team App directory with its permission projection, parsed strictly
 * by every consumer: an unknown field is a contract change both sides make.
 */
export const appDirectoryResponseSchema = z.lazy(() =>
  z.strictObject({
    /** Whether the person asking owns the Team. */
    actorIsTeamOwner: z.boolean(),
    /** Directory records the host rejected. Each carries identity only, never launch authority. */
    needsUpdate: z.array(rejectedAppSchema).optional(),
    /** Configured Apps whose default permissions are still being prepared. */
    installing: z.array(installingAppSchema).max(16).optional(),
    /** Apps still on their earlier version because their update failed. */
    notUpdated: z.array(notUpdatedAppSchema).optional(),
    /** What the shell App has saved; absent when the host does not say. */
    shellStorage: shellStorageSchema.optional(),
    /** The Team's App rows with their permissions. */
    apps: z.array(
      appDirectoryEntrySchema.extend({
        /**
         * The Release and surface route the Team has set for this App, or null when none.
         */
        override: appOverrideSchema.nullable(),
        /**
         * The App's permission facts, or null when its Release cannot be
         * resolved now: nothing is shown and nothing is edited from a guess.
         */
        permission: appPermissionFactsSchema.nullable(),
      }),
    ),
    /** The Team's effective App per role, owned and resolved by the host. */
    roles: z.record(z.string().min(1), appRoleSelectionSchema),
  }),
);

/**
 * The same directory as an installed program reads it. The host is often newer
 * than the program, so a field the program does not know is left out instead of
 * refusing the whole list. Permission facts are left out too: they name
 * capabilities a later release may add, and no installed program edits them.
 */
export const installedAppDirectorySchema = z.lazy(() => {
  const [hostDefault, installation] = appAddressSchema.unwrap().options;
  const address = z.union([hostDefault.strip(), installation.strip()]);
  const row = appDirectoryResponseSchema.unwrap().shape.apps.element;
  return z.object({
    /** Whether the person asking owns the Team. */
    actorIsTeamOwner: z.boolean(),
    /** Directory records the host rejected. */
    needsUpdate: z.array(rejectedAppSchema.strip()).optional(),
    /** The Team's App rows, without permission facts. */
    apps: z.array(
      row
        .extend({
          /** The address that selects this App. */
          address,
          /** Progress of applying a revised authority version, or null. */
          enforcement: appAuthorityEnforcementSchema
            .unwrap()
            .extend({
              /** The App address whose authority changed. */
              address,
            })
            .strip()
            .nullable(),
          /** The Gills the App declares. */
          gills: z
            .array(z.unknown())
            .transform((values): AppDirectoryGill[] =>
              values.map((value) =>
                Schema.decodeUnknownSync(appDeclaredGillSchema)(value),
              ),
            ),
          /** The App's surface, or null when it has none. */
          surface: row.shape.surface.unwrap().strip().nullable(),
          /** The Release and surface route the Team has set, or null. */
          override: row.shape.override.unwrap().strip().nullable(),
          /** Always null: an installed program reads no permission facts. */
          permission: z
            .unknown()
            .optional()
            .transform(() => null),
        })
        .strip(),
    ),
    /** The Team's effective App per role. */
    roles: z.record(z.string().min(1), appRoleSelectionSchema.strip()),
  });
});

/** The host-resolved Team App directory and its permission projections. */
export type AppDirectory = z.output<typeof appDirectoryResponseSchema>;

/** Desktop metadata is a method result, distinct from the full Release Gill declaration. */
const catalogGillParamsSchema = z.lazy(() =>
  z
    .array(
      z.strictObject({
        /** The parameter's key. */
        key: z.string().max(64),
        /** The label shown for the parameter. */
        label: z.string().max(256),
        /** What the parameter picks: a Computer, a repository or a branch. */
        kind: z.enum(["computer", "repository", "branch"]),
        /** Whether the Gill cannot be placed without it. */
        required: z.boolean(),
        /** Extra options for the parameter. */
        options: z.string().max(256).optional(),
      }),
    )
    .max(4)
    // The wire shape is representable; Gill owns its domain refinements.
    .refine(
      Schema.is(appGillParamsSchema),
      "Invalid Gill placement parameters",
    ),
);
const catalogRowGillSchema = z.strictObject({
  /** Rows are read and rendered by the shell. */
  view: z.literal("rows"),
  /** The Gill's id. */
  id: z.string().trim().min(1).max(256),
  /** The name shown for the Gill. */
  title: z.string().trim().min(1).max(256),
  /** Placement parameters the Gill asks for. */
  params: catalogGillParamsSchema.optional(),
  /** How the Gill may appear on the dashboard. */
  desktop: z
    .strictObject({
      /** Layout sizes the Gill supports. */
      sizes: z
        .array(
          z.enum({
            /** Small: one dashboard cell. */
            S: "S",
            /** Medium: two cells wide, one tall. */
            M: "M",
            /** Large: two cells wide, two tall. */
            L: "L",
          }),
        )
        .min(1)
        .max(3)
        .refine(
          (sizes) => new Set(sizes).size === sizes.length,
          "Repeated Gill size",
        ),
    })
    .optional(),
});
const catalogGillSchema = z.discriminatedUnion("view", [
  catalogRowGillSchema,
  catalogRowGillSchema.omit({ params: true }).extend({
    /** A surface renders through the App's own frame. */
    view: z.literal("surface"),
    /** Every surface declares its supported desktop sizes. */
    desktop: catalogRowGillSchema.shape.desktop.unwrap(),
  }),
]);
/** Read-only catalog metadata for one App, without host-specific role policy. */
export const appCatalogEntrySchema = appDirectoryEntrySchema
  .pick({
    surfaceId: true,
    appId: true,
    displayName: true,
  })
  .extend({
    /** The Gills the App declares for the desktop. */
    gills: z.array(catalogGillSchema).max(16),
  });

/** Read-only desktop metadata; identities are surface addresses, never launch authority. */
export const appCatalogResponseSchema = z.lazy(() =>
  z.strictObject({
    /** The Apps in the catalog. */
    apps: z.array(appCatalogEntrySchema).max(50),
    /** The role selections the catalog reports. */
    roles: z.strictObject({
      /** The selection for the inbox role, when there is one. */
      inbox: appRoleSelectionSchema.optional(),
    }),
  }),
);
/** Parsed metadata returned by the read-only APPS.catalog binding. */
export type AppCatalog = z.output<typeof appCatalogResponseSchema>;

/**
 * The APPS.catalog every host answers with, drawn from its Team App directory:
 * each available Release with a window, its desktop Gills and the inbox role.
 * A shell is never listed, because the shell draws the catalog and is not an
 * App to open, pin or hide within it.
 */
export function projectAppCatalog(directory: {
  readonly apps: readonly AppDirectoryEntry[];
  readonly roles: Readonly<AppDirectory["roles"]>;
}): AppCatalog {
  const roles: AppCatalog["roles"] = {};
  if (directory.roles.inbox !== undefined) roles.inbox = directory.roles.inbox;
  return appCatalogResponseSchema.parse({
    apps: directory.apps
      .filter(
        (app) =>
          app.availability === "available" &&
          app.surface !== null &&
          app.releaseId !== null &&
          !app.roles.includes("shell"),
      )
      .map((app) => {
        const entry: AppCatalog["apps"][number] = {
          surfaceId: app.surfaceId,
          appId: app.appId,
          gills: app.gills.map((gill) => {
            if (gill.view === "surface")
              return {
                id: gill.id,
                title: gill.title,
                view: gill.view,
                desktop: { sizes: [...gill.desktop.sizes] },
              };
            const metadata: AppCatalog["apps"][number]["gills"][number] = {
              view: "rows",
              id: gill.id,
              title: gill.title,
            };
            if (gill.desktop !== undefined)
              metadata.desktop = { sizes: [...gill.desktop.sizes] };
            if (gill.params !== undefined) metadata.params = [...gill.params];
            return metadata;
          }),
        };
        if (app.displayName !== undefined) entry.displayName = app.displayName;
        return entry;
      }),
    roles,
  });
}

/** Complete APPS.catalog reply, including broker admission failures. */
export const appCatalogBrokerResultSchema = z.lazy(() =>
  z.union([
    appCatalogResponseSchema,
    z.strictObject({
      /** Why the broker refused the catalog request. */
      error: z.string(),
    }),
  ]),
);

const methodLabels = new Map([
  ["files.tree", "browse files"],
  ["files.list", "list files"],
  ["files.read", "read files"],
  ["commits.list", "read commits"],
  ["rebuildCopies", "refresh file views"],
  ["files.save", "save files"],
  ["files.sync", "sync files"],
  ["files.discard", "discard edits"],
  ["files.unsaved", "read refused saves"],
  ["files.settleUnsaved", "decide about refused saves"],
]);

/** Shared readable copy for a declared method; authority keeps its exact key. */
export function appCallMethodLabel(method: string): string {
  const known = methodLabels.get(method);
  if (known !== undefined) return known;
  return method
    .replace(/([a-z0-9])([A-Z])/gu, "$1 $2")
    .replace(/[._-]+/gu, " ")
    .trim()
    .toLowerCase();
}
