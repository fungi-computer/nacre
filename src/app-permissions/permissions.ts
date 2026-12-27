import type { InstallationPhase } from "./installation-progress.js";
import * as z from "zod";
import type { AppPermissionRequest } from "@fungi.computer/agar";
import {
  appRoleOfCallTarget,
  appCallRoleJobs,
  type AppDeclaration,
  type AppCapabilityId,
} from "@fungi.computer/puffball/app";
import { permissionCatalog, type PermissionCatalogEntry } from "./catalog.js";
import { sha256DigestSchema } from "@fungi.computer/puffball/effect";
import type { SigilName } from "@fungi.computer/sigils";
import { heldUpdateViewSchema } from "../app-directory.js";
import { updateDecisionSchema, type UpdateDecision } from "./held-updates.js";
import {
  appAuthoritySchema,
  declaredOperationsSchema,
  isApprovalDetail,
  ownerCodec,
  type AppAuthority,
  type ApprovedGrant,
  type DeclaredOperations,
  grantCommandSchema,
  type GrantChange,
  type ResourceRef,
} from "./installation.js";

/** A host-provided resource identity and its display label. */
export type ResourceOption = {
  /** The kind of resource. */
  kind: string;
  /** The resource, as the host names it. */
  id: string;
  /** The name people see. */
  label: string;
  /** Put away, but not gone: it keeps what it has and is offered nothing new. */
  archived?: boolean | undefined;
};

/**
 * The Agents a permission can be limited to, archived ones included. An
 * archived Agent can come back, so a host must list it: what no list names
 * counts as deleted and loses its access with the next change.
 */
export function agentOptions(
  active: readonly Readonly<{ agentId: string; name: string }>[],
  archived: readonly Readonly<{ agentId: string; name: string }>[],
): readonly ResourceOption[] {
  const here = new Set(active.map(({ agentId }) => agentId));
  return [
    ...active.map(({ agentId, name }) => ({
      kind: "agent",
      id: agentId,
      label: name,
    })),
    ...archived
      .filter(({ agentId }) => !here.has(agentId))
      .map(({ agentId, name }) => ({
        kind: "agent",
        id: agentId,
        label: `${name} (archived)`,
        archived: true,
      })),
  ];
}

/**
 * The approval facts the permission page edits; fingerprints are the host's concern.
 * @inline
 */
export type ApprovalRows = Readonly<{
  /** What is approved now. */
  approvedGrants: readonly Pick<
    ApprovedGrant,
    "capability" | "operations" | "resources"
  >[];
}>;

/**
 * Includes newly declared or changed operations and capabilities the owner has
 * narrowed. The host sends grants already reduced by carryGrant, so a changed
 * operation is absent from them exactly as a new one is.
 */
export function pendingCapabilities(
  authority: ApprovalRows,
  declaration: Pick<AppDeclaration, "capabilities">,
  declaredOperations: DeclaredOperations,
): AppDeclaration["capabilities"] {
  return declaration.capabilities.filter((capability) => {
    if (permissionCatalog[capability].consent === "affordance") return false;
    const grant = authority.approvedGrants.find(
      (row) => row.capability === capability,
    );
    return (
      grant === undefined ||
      (grant.resources !== "tenant-scope" && grant.resources.length === 0) ||
      declaredOperations.capabilities
        .find((row) => row.capability === capability)
        ?.operations.some(
          (operation) =>
            !isApprovalDetail(operation) &&
            !grant.operations.includes(operation),
        ) === true
    );
  });
}

/**
 * The pending capabilities nobody has answered yet. An approver answers an
 * install by changing any of its permissions, and an update's new asks wait on
 * the update itself; what is off after that was switched off on purpose.
 */
export function unansweredCapabilities(
  authority: Pick<AppAuthority, "approval">,
  pending: AppDeclaration["capabilities"],
): AppDeclaration["capabilities"] {
  const answered =
    authority.approval !== null && authority.approval.authorityVersion > 1;
  return answered ? [] : pending;
}

/** How an App's runtime permission request relates to the owner's stored grants. */
export type GrantRequestDecision =
  | Readonly<{
      /** The App already has it. */
      kind: "covered";
    }>
  | Readonly<{
      /**
       * Only the editor may give it: an owner limited it, or it needs a
       * Computer and the window has none.
       */
      kind: "customize";
    }>
  | Readonly<{
      /** The App may not ask for this. */
      kind: "refused";
      /** The reason. */
      code: "not_declared";
    }>
  | Readonly<{
      /** A person has to answer. */
      kind: "ask";
      /** What a yes would give. */
      adds: readonly GrantChange[];
      /** The change a yes makes. */
      command: Readonly<{
        /** An owner's edit. */
        kind: "change-grants";
        /** The edits; unnamed approvals stay. */
        changes: GrantChange[];
      }>;
    }>;

/** Bound the real SDK request; an Allow never silently widens selected resources. */
export function grantRequestFor(
  authority: AppAuthority,
  facts: Readonly<{
    declaration: Pick<AppDeclaration, "capabilities">;
    declaredOperations: DeclaredOperations;
  }>,
  request: AppPermissionRequest,
  window: Readonly<{ computerId: string | null }>,
): GrantRequestDecision {
  const requested = [
    ...new Set([
      ...(request.agents ?? []),
      ...(request.computers ?? []),
      ...(request.git ?? []),
      ...(request.workflows ?? []),
      ...(request.events ?? []),
      ...(request.generation ?? []),
    ]),
  ];
  if (
    requested.some(
      (capability) => !facts.declaration.capabilities.includes(capability),
    )
  )
    return { kind: "refused", code: "not_declared" };
  const adds: GrantChange[] = [];
  for (const capability of requested) {
    const existing = authority.approvedGrants.find(
      (row) => row.capability === capability,
    );
    const operations =
      facts.declaredOperations.capabilities.find(
        (row) => row.capability === capability,
      )?.operations ?? [];
    if (
      existing !== undefined &&
      existing.resources !== "tenant-scope" &&
      existing.resources.length > 0
    ) {
      // approvedGrantSchema admits only capabilityApproved: true.
      // A replay can use that approval, but cannot extend its finite scope.
      if (
        permissionCatalog[capability].scope === "computer" &&
        window.computerId !== null &&
        existing.resources.some(
          (resource) =>
            resource.kind === "computer" && resource.id === window.computerId,
        ) &&
        operations.every((operation) => existing.operations.includes(operation))
      )
        continue;
      return { kind: "customize" };
    }
    if (
      existing?.resources === "tenant-scope" &&
      operations.every((operation) => existing.operations.includes(operation))
    )
      continue;
    let resources: "tenant-scope" | ResourceRef[] = "tenant-scope";
    if (permissionCatalog[capability].scope === "computer") {
      // Only the embedding host supplies this fact, never the App's request.
      const computerId = window.computerId;
      if (computerId == null) return { kind: "customize" };
      resources = [{ kind: "computer", id: computerId }];
    }
    adds.push({ capability, grant: { operations, resources } });
  }
  if (adds.length === 0) return { kind: "covered" };
  return {
    kind: "ask",
    adds,
    command: { kind: "change-grants", changes: adds },
  };
}

/**
 * A draft contains approvals, never the broader declared-operation projection.
 * @inline
 */
export type PermissionGrant = Readonly<{
  /** The operations it allows. */
  operations: readonly string[];
  /** What it reaches: the whole Team, or the named resources. */
  resources: "tenant-scope" | readonly ResourceRef[];
}>;
/**
 * Capability approvals being edited; null removes the capability's grant.
 * @inlineType PermissionGrant
 */
export type PermissionDraft = ReadonlyMap<
  AppCapabilityId,
  PermissionGrant | null
>;
/** One switch, scope, resource or operation change applied to a draft. */
export type PermissionEdit =
  | Readonly<{
      /** The whole permission, or all resources at once. */
      kind: "switch" | "all";
      /** The capability. */
      capability: AppCapabilityId;
      /** Whether to allow it. */
      on: boolean;
    }>
  | Readonly<{
      /** One resource of a permission. */
      kind: "resource";
      /** The capability. */
      capability: AppCapabilityId;
      /** The resource. */
      resource: ResourceRef;
      /** Whether to allow it. */
      on: boolean;
    }>
  | Readonly<{
      /** One operation of a permission. */
      kind: "operation";
      /** The capability. */
      capability: AppCapabilityId;
      /** The operation. */
      operation: string;
      /** Whether to allow it. */
      on: boolean;
    }>;

/** The saved operation ceiling is the starting point, including empty operation rows. */
export function draftOf(authority: ApprovalRows): PermissionDraft {
  return new Map(
    authority.approvedGrants.map(({ capability, operations, resources }) => [
      capability,
      { operations, resources },
    ]),
  );
}

function sameGrant(
  a: PermissionGrant | null | undefined,
  b: PermissionGrant | null | undefined,
): boolean {
  if (a == null || b == null) return a == null && b == null;
  const sameValues = (left: readonly string[], right: readonly string[]) =>
    left.length === right.length &&
    left.every((value) => right.includes(value));
  if (!sameValues(a.operations, b.operations)) return false;
  if (a.resources === "tenant-scope" || b.resources === "tenant-scope")
    return a.resources === b.resources;
  return (
    a.resources.length === b.resources.length &&
    a.resources.every(
      (resource) =>
        b.resources !== "tenant-scope" &&
        b.resources.some(
          (other) => resource.kind === other.kind && resource.id === other.id,
        ),
    )
  );
}

/** An edit changes one capability; unrelated saved operations and scopes are retained. */
export function editPermissions(
  draft: PermissionDraft,
  edit: PermissionEdit,
  declared: DeclaredOperations,
): PermissionDraft {
  const row = declared.capabilities.find(
    ({ capability }) => capability === edit.capability,
  );
  const policy = permissionCatalog[edit.capability];
  if (row === undefined || policy.consent === "affordance") return draft;
  const next = new Map(draft);
  const existing = draft.get(edit.capability);
  const enabled: PermissionGrant = existing ?? {
    operations: row.operations,
    resources: "tenant-scope",
  };
  switch (edit.kind) {
    case "switch":
      next.set(edit.capability, edit.on ? enabled : null);
      break;
    case "all":
      if (policy.scope === null) return draft;
      next.set(
        edit.capability,
        edit.on ? { ...enabled, resources: "tenant-scope" } : null,
      );
      break;
    case "resource": {
      if (
        policy.scope !== edit.resource.kind ||
        existing?.resources === "tenant-scope"
      )
        return draft;
      const resources = existing?.resources ?? [];
      const kept = resources.filter(
        (resource) =>
          resource.kind !== edit.resource.kind ||
          resource.id !== edit.resource.id,
      );
      const changed = edit.on ? [...kept, edit.resource] : kept;
      next.set(
        edit.capability,
        changed.length === 0 ? null : { ...enabled, resources: changed },
      );
      break;
    }
    case "operation": {
      if (
        edit.capability !== "apps.call" ||
        !row.operations.includes(edit.operation)
      )
        return draft;
      const kept = (existing?.operations ?? []).filter(
        (operation) => operation !== edit.operation,
      );
      const operations = edit.on ? [...kept, edit.operation] : kept;
      next.set(
        edit.capability,
        operations.length === 0 ? null : { ...enabled, operations },
      );
      break;
    }
  }
  return next;
}

/** The capability rows a draft changes, exactly as the draft has them. */
function touchedRows(
  baseline: ApprovalRows,
  draft: PermissionDraft,
): readonly Readonly<{
  capability: AppCapabilityId;
  grant: PermissionGrant | null;
}>[] {
  const saved = draftOf(baseline);
  const capabilities = new Set([...saved.keys(), ...draft.keys()]);
  return [...capabilities].flatMap((capability) =>
    sameGrant(saved.get(capability), draft.get(capability))
      ? []
      : [{ capability, grant: draft.get(capability) ?? null }],
  );
}

/**
 * Only touched capability rows cross the save boundary. A touched row loses the
 * Computers and Agents that were deleted since: the host allows only what is
 * `known`, so one deleted name would block every other change to that row.
 */
export function planGrantChange(
  baseline: ApprovalRows,
  draft: PermissionDraft,
  known: readonly ResourceOption[],
): readonly GrantChange[] {
  return touchedRows(baseline, draft).map(({ capability, grant }) => {
    if (grant === null || grant.resources === "tenant-scope")
      return { capability, grant };
    const resources = grant.resources.filter((item) => isKnown(item, known));
    return {
      capability,
      grant: resources.length === 0 ? null : { ...grant, resources },
    };
  });
}

const isKnown = (
  resource: ResourceRef,
  known: readonly ResourceOption[],
): boolean =>
  known.some(
    (option) => option.kind === resource.kind && option.id === resource.id,
  );

const deletedLabel = (kind: string) =>
  kind === "computer" ? "A deleted Computer" : "A deleted Agent";

/**
 * Say which saved Computers and Agents a change drops because they were
 * deleted; null when it drops none. Their names are gone with them, and an id
 * tells a person nothing.
 */
export function deletedReachNote(
  changes: readonly GrantChange[],
  saved: ApprovalRows,
  known: readonly ResourceOption[],
): string | null {
  const gone = new Map<string, Set<string>>();
  for (const { capability, resources } of saved.approvedGrants) {
    if (
      resources === "tenant-scope" ||
      !changes.some((change) => change.capability === capability)
    )
      continue;
    for (const resource of resources)
      if (!isKnown(resource, known))
        gone.set(
          resource.kind,
          (gone.get(resource.kind) ?? new Set()).add(resource.id),
        );
  }
  if (gone.size === 0) return null;
  return [...gone]
    .map(([kind, ids]) =>
      ids.size === 1
        ? `${deletedLabel(kind)} no longer exists and is removed from this list.`
        : `${String(ids.size)} deleted ${kind === "computer" ? "Computers" : "Agents"} no longer exist and are removed from this list.`,
    )
    .join(" ");
}

/** A conflict preserves the person's edits while taking fresh untouched capabilities. */
export function rebaseDraft(
  draft: PermissionDraft,
  baseline: ApprovalRows,
  current: ApprovalRows,
): PermissionDraft {
  const rebased = new Map(draftOf(current));
  for (const change of touchedRows(baseline, draft))
    rebased.set(change.capability, change.grant);
  return rebased;
}

/** Serializable host facts; the browser derives presentation, never authority. */
export const appPermissionsWireSchema = z.strictObject({
  /** What the App may do now. */
  authority: appAuthoritySchema,
  /** What the running version asks for. */
  declaredOperations: declaredOperationsSchema,
});
/** Host-supplied authority and declared operations used to derive permission UI. */
export type AppPermissionsWire = z.output<typeof appPermissionsWireSchema>;
/** Whether a resource has a permission: itself, not, or because all have it. */
export type PermissionCellState = "on" | "off" | "via-all";
/**
 * Catalog copy and pending status shared by a group's scoped and switch columns.
 * @inline
 */
export type PermissionColumn = Readonly<{
  /** The capability. */
  capability: AppCapabilityId;
  /** Its name. */
  label: string;
  /** Its short name. */
  caption: string;
  /** What it lets the App do. */
  description: string;
  /** The sign shown with it. */
  sigil: SigilName;
  /** What to say before it is given, or null. */
  warning: string | null;
  /** Whether it still waits for an answer. */
  pending: boolean;
}>;
/**
 * Catalog-derived permission groups, resource cells and operation switches.
 * @inlineType PermissionColumn
 */
export type PermissionScreen = Readonly<{
  /** Whether the person who looks may change it. */
  canEdit: boolean;
  /** The capabilities that wait for an answer. */
  pending: readonly AppCapabilityId[];
  /** The permissions, by heading. */
  groups: readonly Readonly<{
    /** The heading. */
    id: PermissionCatalogEntry["group"];
    /** What its columns are limited to, or null. */
    scope: "computer" | "agent" | null;
    /** The permissions a resource can have. */
    columns: readonly PermissionColumn[];
    /** One row per resource. */
    rows: readonly Readonly<{
      /** The resource, or all of them. */
      resource: ResourceRef | "all";
      /** The name people see. */
      label: string;
      /** One cell per column. */
      cells: readonly Readonly<{
        /** The column. */
        capability: AppCapabilityId;
        /** Whether the resource has it. */
        state: PermissionCellState;
      }>[];
    }>[];
    /** Permissions that are on or off for the whole Team. */
    switches: readonly (PermissionColumn &
      Readonly<{
        /** Whether it is on. */
        on: boolean;
      }>)[];
    /** Methods of other Apps, each with its own switch. */
    operations: readonly Readonly<{
      /** Calls to other Apps. */
      capability: "apps.call";
      /** The method. */
      operation: string;
      /** Whether it is allowed. */
      on: boolean;
    }>[];
  }>[];
}>;

/**
 * Every declared permission is visible, including removable saved resources no
 * longer listed by the host. An archived one shows only where it has something.
 */
export function permissionScreen(
  input: Omit<AppPermissionsWire, "authority"> &
    Readonly<{
      authority: ApprovalRows;
      resources: readonly ResourceOption[];
      canEdit: boolean;
    }>,
): PermissionScreen {
  const pending = pendingCapabilities(
    input.authority,
    {
      capabilities: input.declaredOperations.capabilities.map(
        (row) => row.capability,
      ),
    },
    input.declaredOperations,
  );
  const draft = draftOf(input.authority);
  const grouped = new Map<PermissionCatalogEntry["group"], AppCapabilityId[]>();
  for (const { capability } of input.declaredOperations.capabilities) {
    const group = permissionCatalog[capability].group;
    grouped.set(group, [...(grouped.get(group) ?? []), capability]);
  }
  const column = (capability: AppCapabilityId): PermissionColumn => {
    const { label, caption, description, sigil, warning } =
      permissionCatalog[capability];
    return {
      capability,
      label,
      caption,
      description,
      sigil,
      warning,
      pending: pending.includes(capability),
    };
  };
  return {
    canEdit: input.canEdit,
    pending,
    groups: [...grouped].map(([id, capabilities]) => {
      const scoped = capabilities.filter(
        (capability) => permissionCatalog[capability].scope !== null,
      );
      const scope =
        scoped.length === 0
          ? null
          : permissionCatalog[scoped[0] ?? "apps.open"].scope;
      const resources = new Map(
        input.resources
          .filter(
            (resource) => resource.kind === scope && resource.archived !== true,
          )
          .map((resource) => [resource.id, resource]),
      );
      for (const capability of scoped) {
        const grant = draft.get(capability);
        if (grant == null || grant.resources === "tenant-scope") continue;
        for (const resource of grant.resources) {
          if (resource.kind === scope && !resources.has(resource.id))
            resources.set(resource.id, {
              ...resource,
              label:
                input.resources.find(
                  ({ kind, id }) => kind === scope && id === resource.id,
                )?.label ?? deletedLabel(resource.kind),
            });
        }
      }
      const row = (resource: ResourceRef | "all", label: string) => ({
        resource,
        label,
        cells: scoped.map((capability) => {
          const grant = draft.get(capability);
          const state =
            grant == null
              ? "off"
              : grant.resources === "tenant-scope"
                ? resource === "all"
                  ? "on"
                  : "via-all"
                : resource !== "all" &&
                    grant.resources.some(
                      (ref) =>
                        ref.kind === resource.kind && ref.id === resource.id,
                    )
                  ? "on"
                  : "off";
          return { capability, state } satisfies Readonly<{
            capability: AppCapabilityId;
            state: PermissionCellState;
          }>;
        }),
      });
      return {
        id,
        scope,
        columns: scoped.map(column),
        rows:
          scope === null
            ? []
            : [
                row(
                  "all",
                  scope === "computer" ? "All Computers" : "All Agents",
                ),
                ...[...resources.values()].map((resource) =>
                  row({ kind: resource.kind, id: resource.id }, resource.label),
                ),
              ],
        switches: capabilities
          .filter((capability) => permissionCatalog[capability].scope === null)
          .map((capability) => ({
            ...column(capability),
            on:
              permissionCatalog[capability].consent === "affordance" ||
              draft.get(capability) != null,
          })),
        operations: capabilities.includes("apps.call")
          ? (
              input.declaredOperations.capabilities.find(
                (capability) => capability.capability === "apps.call",
              )?.operations ?? []
            ).map((operation) => ({
              capability: "apps.call",
              operation,
              on:
                draft.get("apps.call")?.operations.includes(operation) === true,
            }))
          : [],
      };
    }),
  };
}

/** Owner-direct permission page and JSON projection. Copy stays in the catalog. */
export const permissionPinsSchema = z.strictObject({
  /** The host store that was read. */
  storeGeneration: z.string().min(1),
  /** The authority version that was read. */
  authorityVersion: z.number().int().positive(),
  /** The build that was read. */
  artifactDigest: ownerCodec(sha256DigestSchema),
  /** The declared-operations digest the owner saw; a save against a changed host snapshot is refused. */
  declaredOperationsDigest: ownerCodec(sha256DigestSchema),
});
/** Generation, authority version and artifact digest fencing a permission edit. */
export type PermissionPins = z.output<typeof permissionPinsSchema>;
/** Permission edit command coupled to the version pins read by the owner. */
export const permissionSaveSchema = permissionPinsSchema.extend({
  /** The change to save. */
  command: grantCommandSchema,
});
/** A person's answer to a held update, fenced to what they read. */
export const updateDecisionRequestSchema = updateDecisionSchema.extend({
  /** The host store that was read. */
  storeGeneration: permissionPinsSchema.shape.storeGeneration,
  /** The authority version that was read. */
  authorityVersion: permissionPinsSchema.shape.authorityVersion,
});
/** `GET /api/app-updates`: each update an Oyster keeps back for its owner. */
export const oysterAppUpdatesSchema = z.strictObject({
  /** Every update that waits for its owner. */
  updates: z.array(
    z.strictObject({
      /** The installation it is for. */
      installationId: z.string().min(1),
      /** The name people see. */
      appName: z.string().min(1),
      /** The exact source a waiting update was built from. */
      sourceRevision: z.string().min(1),
      /** The update itself. */
      update: heldUpdateViewSchema,
    }),
  ),
});
/**
 * What a permission row calls an App-call target the workbench directory cannot
 * name yet (still installing, or not installed). Never an App or route id.
 */
export const unresolvedAppCallTarget = "App not installed";

/** The directory's display name for an App-call target, else the shared plain copy. */
export function appCallTargetName(
  directory: Readonly<{
    apps: readonly Readonly<{
      appId: string;
      displayName?: string | undefined;
    }>[];
    installing?:
      | readonly Readonly<{
          appId?: string | undefined;
          displayName: string;
        }>[]
      | undefined;
  }> | null,
  appId: string,
): string {
  const role = appRoleOfCallTarget(appId);
  if (role !== null)
    return `whichever App handles ${appCallRoleJobs[role]} for this Team`;
  return (
    directory?.apps.find((app) => app.appId === appId)?.displayName ??
    directory?.installing?.find((app) => app.appId === appId)?.displayName ??
    unresolvedAppCallTarget
  );
}

/** Owner permission-page identity, artifact and current permission facts. */
export const appPermissionPageSchema = z.strictObject({
  /** The host store this was read from. */
  storeGeneration: permissionPinsSchema.shape.storeGeneration,
  /** The installation the permissions belong to. */
  installationId: z.string(),
  /** The App. */
  appId: z.string(),
  /** The name people see. */
  appName: z.string(),
  /** The methods of other Apps this App may call. */
  appCalls: z.array(
    z.strictObject({
      /** The permission the call needs. */
      operation: z.string(),
      /** The method it calls. */
      method: z.string(),
      /** The name of the App it calls. */
      targetName: z.string(),
    }),
  ),
  /** The build that is running. */
  artifactDigest: ownerCodec(sha256DigestSchema),
  /** What the App may do, and what it asks for. */
  permissions: appPermissionsWireSchema,
  /** An update that asks for more and waits for a person, or null. */
  update: heldUpdateViewSchema.nullable(),
  /** A failed held read is distinct from no update; permission edits remain available. */
  updateError: z.string().min(1).optional(),
  /** The selected held version still needs a confirmed activation. */
  updateNeedsActivation: z.boolean().optional(),
  /** Whether the person who asks may change this. */
  canEdit: z.boolean(),
  /** What a permission can be limited to, such as one Computer. */
  resources: z.array(
    z.strictObject({
      /** The kind of resource. */
      kind: z.string(),
      /** The resource. */
      id: z.string(),
      /** The name people see. */
      label: z.string(),
      /** Put away, but not gone: it keeps what it has. */
      archived: z.boolean().optional(),
    }),
  ),
});

/** A host's live authority and resource directory, never browser-minted grants. */
export type AppPermissionsViewData = z.output<typeof appPermissionPageSchema>;

/** How a host answered one permission save or update decision. */
export type PermissionSubmission =
  | "accepted"
  | "stale"
  | "refused"
  | "owner_required"
  | "unavailable"
  | "unconfirmed"
  /** The person said no in the host's own window; nothing was stored. */
  | "cancelled";
/** How a host answered an update decision, and its own reason when it has one. */
export type UpdateAnswer = Readonly<{
  /** How the host answered. */
  result: PermissionSubmission;
  /** Why it was not done, or null. */
  reason: string | null;
}>;

/**
 * Hosts authenticate, fence and commit; the shared view owns the permission draft.
 * @interface
 */
export type AppPermissionsPort = Readonly<{
  /**
   * The host asks for full access in its own window. The view then hands a
   * full-access change over at once instead of asking for it a second time.
   */
  confirmsFullAccess?: boolean;
  /** Read the installation's current permissions, whether the caller can edit them, and the available resources. */
  read(appKey: string): Promise<AppPermissionsViewData | "unavailable">;
  /** Submit edited grants with the store generation, authority version and artifact digest. The host checks authorization and freshness before saving. */
  submit(
    appKey: string,
    pins: PermissionPins,
    changes: readonly GrantChange[],
  ): Promise<PermissionSubmission>;
  /**
   * Accept or decline the update `read` returned, fenced to what it showed.
   * `reason` is the host's own words for why an accepted update did not apply.
   */
  decide(
    appKey: string,
    pins: PermissionPins,
    decision: UpdateDecision,
    onProgress?: (phase: InstallationPhase) => void,
  ): Promise<UpdateAnswer>;
}>;
