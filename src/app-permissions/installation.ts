import {
  teamRoleAtLeast,
  type TeamRole,
} from "@fungi.computer/cairn/team-role";
import * as z from "zod";
import * as Schema from "effect/Schema";
import * as Result from "effect/Result";
import {
  appCapabilityIdSchema,
  isOwnerApprovedCapability,
  type AppDeclaration,
  type HostActor,
  type OwnerApprovedCapability,
} from "@fungi.computer/puffball/app";
import { hostActorSchema } from "@fungi.computer/puffball/app-method-runtime";
import {
  appIdSchema,
  releaseSchema,
  sha256DigestSchema,
} from "@fungi.computer/puffball/effect";
import { instanceIdSchema } from "./instance-id.js";
import type { CapabilityDescriptor } from "./capability-descriptor.js";
import { defaultAppAdds, handDecisions } from "./default-grants.js";
import { permissionCatalog } from "./catalog.js";

/** Reuse the owning Effect codec at a JSON/storage boundary. */
export function ownerCodec<A, I>(schema: Schema.Codec<A, I>) {
  const decode = Schema.decodeUnknownResult(schema, {
    onExcessProperty: "error",
  });
  return z.unknown().transform((value, ctx) => {
    const result = decode(value);
    if (Result.isFailure(result)) {
      ctx.addIssue({ code: "custom", message: "Invalid owner-defined value" });
      return z.NEVER;
    }
    return result.success;
  });
}

/** Installation names cannot contain the tenant separator. */
export const installationIdSchema = z.lazy(() =>
  z.string().regex(/^[a-z](?:[a-z0-9]|-(?!-)){0,62}$/u),
);
/** A resource identity minted and resolved by the host, never by this module. */
export const resourceRefSchema = z.lazy(() =>
  z
    .strictObject({
      /** The kind of resource. */
      kind: z.string().min(1),
      /** The resource, as the host names it. */
      id: z.string().min(1),
    })
    .readonly(),
);
/** One resource a permission is limited to. */
export type ResourceRef = Exclude<
  ApprovedGrant["resources"],
  "tenant-scope"
>[number];
const operationsSchema = z.lazy(() =>
  z
    .array(z.string().min(1))
    .refine(
      (values) => new Set(values).size === values.length,
      "Operations must be unique",
    )
    .readonly(),
);
/**
 * Stands in for the fingerprint of an operation approved before fingerprints
 * existed. The storage migration writes it; the first snapshot that carries the
 * operation by name replaces it with the declared fingerprint (`carryGrant`).
 */
export const unstampedFingerprint = "unstamped";
/** Operation name to the fingerprint of the data defining what it does. */
const fingerprintsSchema = z.lazy(() =>
  z.record(z.string().min(1), z.string().min(1)).readonly(),
);
/**
 * Consent approves capabilities, with explicit operation and resource ceilings.
 * A Release adding a method that requires an already-approved capability needs
 * no new consent; a new capability does. Release selection intersects stored
 * operations; only the asks a person or the platform accepted (`accepts`) add
 * to them. An operation carries only when its
 * name and its fingerprint (the host descriptor method entry, or the binding
 * operation, that defines what it does) both match the approval, so a
 * same-named operation whose behavior changed needs approval again, as a new
 * operation does. Each Worker call is still restricted
 * to that method's declared requires, never the App's complete capability set.
 * Only an approved install or change-grants command mints capabilityApproved.
 * Empty operation rows retain that consent; removing the capability revokes it.
 * route:app.methods rows record approval detail, not a method allowlist: narrowing
 * them in change-grants does not restrict methods using an approved capability.
 * Exact operation rows are enforced for capability routes and backend bindings.
 */
export const approvedGrantSchema = z
  .strictObject({
    /** The approved capability. */
    capability: ownerCodec(appCapabilityIdSchema),
    /** Always true: a capability nobody approved has no entry. */
    capabilityApproved: z.literal(true),
    /** The approved operations, by name. */
    operations: operationsSchema,
    /** Fingerprint of each approved operation as declared when the owner approved it. */
    fingerprints: fingerprintsSchema,
    /** What the approval reaches: the whole Team, or the named resources. */
    resources: z.union([
      z.literal("tenant-scope"),
      z.array(resourceRefSchema).readonly(),
    ]),
  })
  .readonly();
/** One approved capability, with its operation and resource ceilings. */
export type ApprovedGrant = Readonly<z.output<typeof approvedGrantSchema>>;
/** One grant per capability keeps operation/resource pairs unambiguous. */
const approvedGrantsSchema = z.lazy(() =>
  z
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
);
/** A bounded owner edit. Unnamed approvals are not part of the command. */
export const grantChangeSchema = z
  .strictObject({
    /** The capability that changes. */
    capability: ownerCodec(appCapabilityIdSchema),
    /** What it may do from now on; null takes the capability away. */
    grant: approvedGrantSchema
      .unwrap()
      .omit({
        capabilityApproved: true,
        capability: true,
        fingerprints: true,
      })
      .readonly()
      .nullable(),
  })
  .readonly();
/** One owner edit of one capability. */
export type GrantChange = z.output<typeof grantChangeSchema>;
const grantChangesSchema = z
  .array(grantChangeSchema)
  .min(1)
  .refine(
    (changes) =>
      new Set(changes.map((change) => change.capability)).size ===
      changes.length,
    "Capabilities must be unique",
  )
  .readonly();
const versionSchema = z.lazy(() => z.number().int().positive());
/** An owner's approval of a fixed operation snapshot. */
const approvalSchema = z.lazy(() =>
  z
    .strictObject({
      /** Who approved it. */
      by: hostActorSchema,
      /** When, in milliseconds since 1970. */
      at: z.number().int().nonnegative(),
      /** The authority version it made. */
      authorityVersion: versionSchema,
    })
    .readonly(),
);
/** The owner and version that approved a fixed operation snapshot. */
export type Approval = Readonly<{
  /** Who approved it. */
  by: HostActor;
  /** When, in milliseconds since 1970. */
  at: number;
  /** The authority version it made. */
  authorityVersion: number;
}>;
const handDecisionsSchema = z.lazy(() =>
  z
    .array(
      z
        .strictObject({
          /** The capability they approved or denied. */
          capability: ownerCodec(appCapabilityIdSchema),
          /** Calls they left off; an update never asks for these again. */
          withheld: operationsSchema,
        })
        .readonly(),
    )
    .readonly(),
);
/** The capabilities a person decided for one App. */
export type DecidedByHand = readonly Readonly<{
  /** The capability they approved or denied. */
  capability: ApprovedGrant["capability"];
  /** Calls they left off; an update never asks for these again. */
  withheld: readonly string[];
}>[];
/** The complete grant state. Hosts own storage and compare-and-set commits. */
export const appAuthoritySchema = z.strictObject({
  /** Goes up with every change, so a save against an older one is refused. */
  authorityVersion: versionSchema,
  /** The declared operations these approvals were given for. */
  declaredOperationsDigest: ownerCodec(sha256DigestSchema),
  /** What the App may do, one entry per capability. */
  approvedGrants: approvedGrantsSchema,
  /** Who approved it last, or null when nobody has. */
  approval: approvalSchema.nullable(),
  /**
   * What a person decided, where the host records it. Absent on an App nobody
   * changed by hand, and on one saved before this was recorded.
   */
  byHand: handDecisionsSchema.optional(),
});
/** What an App may do, and who approved it. */
export type AppAuthority = z.output<typeof appAuthoritySchema>;
/** What may happen to an App's approvals. */
export const grantCommandSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    /** Approve what an install approves. */
    kind: z.literal("install"),
  }),
  z.strictObject({
    /** Apply an owner's edits. */
    kind: z.literal("change-grants"),
    /** The edits; unnamed approvals stay. */
    changes: grantChangesSchema,
  }),
  z.strictObject({
    /** Carry the approvals over to another version. */
    kind: z.literal("select-release"),
  }),
  z.strictObject({
    /** Take every approval away. */
    kind: z.literal("delete"),
  }),
]);
/** A change to an App's approvals. */
export type GrantCommand = z.output<typeof grantCommandSchema>;
/** Attested by the host, never authenticated by decoding request JSON. */
export type HostPrincipal = Readonly<{
  /** Who asks. */
  actor: HostActor;
  /** Their role in the Team, or null when they are not in it. */
  role: TeamRole | null;
}>;
/** What the host knows when it applies a {@link GrantCommand}. */
export type GrantContext = Readonly<{
  /** Who asks. */
  principal: HostPrincipal;
  /** The authority version the caller read, or null for a first install. */
  expectedVersion: number | null;
  /** What the App says about itself. */
  declaration: AppDeclaration;
  /** What the target build asks for. */
  declaredOperations: DeclaredOperations;
  /** The time of the change, in milliseconds since 1970. */
  now: number;
  /** Host-attested configured built-in Shell; never a manifest or command field. */
  /** Full access this host gives the App, if any. */
  builtInAccess?: OwnerApprovedCapability | null;
  /** Host-attested: its setup installs one of its own default Apps. */
  defaultApp?: boolean;
  /** Host-attested: a person made this change, so record what they decided. */
  byHand?: boolean;
  /** Who accepted what the selected Release newly asks for; absent accepts nothing. */
  accepts?: UpdateAcceptance;
}>;
/**
 * The only way a Release selection adds access. A person accepts every ask they
 * were shown; the platform accepts for a Default App it configures and updates
 * itself. Host-supplied; never a manifest, App or command field.
 */
export type UpdateAcceptance = Readonly<{
  /** What the running Release declares; null when it cannot be read. */
  running: DeclaredOperations | null;
  /** Whether this one ask is accepted. */
  accepts: (ask: UpdateAsk) => boolean;
}>;
/** Why a {@link GrantCommand} changed nothing. */
export type GrantRefusal = Readonly<{
  /** Marks a refusal. */
  kind: "refused";
  /** The reason. */
  code:
    | "stale_authority"
    | "not_approver"
    | "owner_required"
    | "not_declared"
    | "invalid_command";
}>;

/** Owners and admins approve App permissions; members manage installs only. */
const approves = (role: TeamRole | null): boolean =>
  role !== null && teamRoleAtLeast(role, "admin");

/**
 * What an install approves, for the reducer and for the confirmation shown
 * before it. An approver's install approves the install-class set; a member's
 * approves only the App's own storage, so every other capability waits.
 */
export function installApprovedCapabilities<
  Capability extends ApprovedGrant["capability"],
>(
  role: TeamRole | null,
  capabilities: readonly Capability[],
  builtInAccess: OwnerApprovedCapability | null = null,
): Capability[] {
  return capabilities.filter(
    (capability) =>
      capability === "app.storage" ||
      (approves(role) &&
        (permissionCatalog[capability].consent === "install" ||
          capability === builtInAccess)),
  );
}

const declaredRow = (
  declared: DeclaredOperations,
  capability: ApprovedGrant["capability"],
) => declared.capabilities.find((row) => row.capability === capability);

/** Fingerprints the declaration currently assigns to these operations. */
function fingerprintsOf(
  declared: DeclaredOperations,
  capability: ApprovedGrant["capability"],
  operations: readonly string[],
): Readonly<Record<string, string>> {
  const row = declaredRow(declared, capability);
  return Object.fromEntries(
    operations.flatMap((operation) => {
      const fingerprint = row?.operations.includes(operation)
        ? row.fingerprints[operation]
        : undefined;
      return fingerprint === undefined ? [] : [[operation, fingerprint]];
    }),
  );
}

/**
 * The part of a stored approval the current declaration still covers: an
 * operation carries only when it is declared and its stored fingerprint equals
 * the declared one (or it was approved before fingerprints existed and is
 * stamped now). Everything else needs the owner's approval again.
 */
export function carryGrant(
  grant: ApprovedGrant,
  declared: DeclaredOperations,
): ApprovedGrant {
  const current = fingerprintsOf(declared, grant.capability, grant.operations);
  const operations = grant.operations.filter(
    (operation) =>
      current[operation] !== undefined &&
      (grant.fingerprints[operation] === unstampedFingerprint ||
        current[operation] === grant.fingerprints[operation]),
  );
  return {
    ...grant,
    operations,
    fingerprints: fingerprintsOf(declared, grant.capability, operations),
  };
}

/** API method rows record approval detail; an approved capability already covers them. */
export const isApprovalDetail = (operation: string): boolean =>
  operation.startsWith("route:app.methods:");

/** Access one capability of a new Release asks for beyond what the owner was already asked. */
export type UpdateAsk = Readonly<{
  /** The capability it asks for. */
  capability: ApprovedGrant["capability"];
  /** The new or changed operations in it. */
  operations: readonly string[];
  /** The running Release did not declare this capability at all. */
  added: boolean;
}>;

/**
 * What a Release asks for that nobody was asked: a capability the running one
 * did not declare, or an operation an approved capability does not cover and no
 * person left off. That includes operations the host added to a capability
 * since it was approved.
 *
 * `apps.call` names the running Release's own calls, so one it declared and the
 * approval lacks was left off and is not asked again.
 */
export function updateAsks(
  approvedGrants: readonly ApprovedGrant[],
  running: DeclaredOperations | null,
  next: DeclaredOperations,
  byHand?: DecidedByHand,
): readonly UpdateAsk[] {
  return next.capabilities.flatMap((row): UpdateAsk[] => {
    const { capability } = row;
    if (permissionCatalog[capability].consent === "affordance") return [];
    const before =
      running === null ? undefined : declaredRow(running, capability);
    const grant = approvedGrants.find((item) => item.capability === capability);
    if (grant === undefined)
      return before === undefined
        ? [{ capability, operations: row.operations, added: true }]
        : [];
    const carried = carryGrant(grant, next).operations;
    const withheld = byHand?.find(
      (item) => item.capability === capability,
    )?.withheld;
    const operations = row.operations.filter(
      (operation) =>
        !isApprovalDetail(operation) &&
        !carried.includes(operation) &&
        withheld?.includes(operation) !== true &&
        (capability !== "apps.call" ||
          before?.fingerprints[operation] !== row.fingerprints[operation]),
    );
    return operations.length === 0
      ? []
      : [{ capability, operations, added: false }];
  });
}

/** The decisions with these capabilities' entries replaced. */
const decide = (
  previous: DecidedByHand,
  next: DecidedByHand,
): DecidedByHand => [
  ...previous.filter((item) =>
    next.every((other) => other.capability !== item.capability),
  ),
  ...next,
];

/** One host-independent approval policy; selection adds only accepted asks. */
export function applyGrantCommand(
  current: AppAuthority | null,
  rawCommand: GrantCommand,
  context: GrantContext,
): Result.Result<AppAuthority, GrantRefusal> {
  const refuse = (code: GrantRefusal["code"]) =>
    Result.fail<GrantRefusal>({ kind: "refused", code });
  const parsed = grantCommandSchema.safeParse(rawCommand);
  if (!parsed.success) return refuse("invalid_command");
  const command = parsed.data;
  if (
    (current === null && command.kind !== "install") ||
    (current !== null && command.kind === "install")
  )
    return refuse("invalid_command");
  if ((context.expectedVersion ?? 0) !== (current?.authorityVersion ?? 0))
    return refuse("stale_authority");
  if (
    context.principal.role === null ||
    (command.kind === "change-grants" && !approves(context.principal.role))
  )
    return refuse("not_approver");
  if (
    command.kind === "change-grants" &&
    context.principal.role !== "owner" &&
    command.changes.some((change) =>
      isOwnerApprovedCapability(change.capability),
    )
  )
    return refuse("owner_required");
  const declared = (capability: ApprovedGrant["capability"]) =>
    context.declaredOperations.capabilities.find(
      (row) => row.capability === capability,
    )?.operations ?? [];
  const version = (current?.authorityVersion ?? 0) + 1;
  let grants = current?.approvedGrants ?? [];
  let approval = current?.approval ?? null;
  let accepted = false;
  let byHand = current?.byHand;
  const defaults =
    context.defaultApp === true && approves(context.principal.role)
      ? defaultAppAdds(current, context.declaration)
      : [];
  const approvedByHost = (
    capability: ApprovedGrant["capability"],
  ): ApprovedGrant => ({
    capability,
    capabilityApproved: true,
    operations: declared(capability),
    fingerprints: fingerprintsOf(
      context.declaredOperations,
      capability,
      declared(capability),
    ),
    resources: "tenant-scope",
  });
  switch (command.kind) {
    case "install":
      // An approver's install approves the install-class set. A member's
      // install approves only the App's own storage, which touches nothing
      // beyond the App's own data; every other capability waits for an approver.
      grants = [
        ...new Set([
          ...installApprovedCapabilities(
            context.principal.role,
            context.declaration.capabilities,
            context.builtInAccess ?? null,
          ),
          ...defaults,
        ]),
      ].map(approvedByHost);
      break;
    case "change-grants": {
      for (const { capability, grant } of command.changes) {
        if (
          !context.declaration.capabilities.includes(capability) ||
          grant?.operations.some(
            (operation) => !declared(capability).includes(operation),
          )
        )
          return refuse("not_declared");
        const scope = permissionCatalog[capability].scope;
        if (
          grant !== null &&
          grant.resources !== "tenant-scope" &&
          (scope === null ||
            grant.resources.some((resource) => resource.kind !== scope))
        )
          return refuse("invalid_command");
      }
      const changed = new Map(
        command.changes.map((change) => [change.capability, change.grant]),
      );
      if (context.byHand === true)
        byHand = decide(
          handDecisions(current, context.declaration),
          command.changes.map(({ capability, grant }) => ({
            capability,
            withheld:
              grant === null
                ? []
                : declared(capability).filter(
                    (operation) =>
                      !isApprovalDetail(operation) &&
                      !grant.operations.includes(operation),
                  ),
          })),
        );
      grants = [
        ...grants
          .filter((grant) => !changed.has(grant.capability))
          .map((grant) => carryGrant(grant, context.declaredOperations)),
        ...command.changes.flatMap(({ capability, grant }): ApprovedGrant[] =>
          grant === null ||
          (grant.resources !== "tenant-scope" && grant.resources.length === 0)
            ? []
            : [
                {
                  capability,
                  ...grant,
                  fingerprints: fingerprintsOf(
                    context.declaredOperations,
                    capability,
                    grant.operations,
                  ),
                  capabilityApproved: true,
                },
              ],
        ),
      ];
      break;
    }
    case "select-release": {
      const next = context.declaredOperations;
      const { accepts } = context;
      const asks =
        accepts === undefined
          ? []
          : updateAsks(grants, accepts.running, next, current?.byHand).filter(
              accepts.accepts,
            );
      if (asks.length > 0 && !approves(context.principal.role))
        return refuse("not_approver");
      if (
        asks.some(({ capability }) => isOwnerApprovedCapability(capability)) &&
        context.principal.role !== "owner"
      )
        return refuse("owner_required");
      accepted = asks.length > 0;
      if (context.byHand === true && accepted) {
        const before = handDecisions(current, context.declaration);
        byHand = decide(
          before,
          asks.map(({ capability }) => ({
            capability,
            withheld:
              before.find((item) => item.capability === capability)?.withheld ??
              [],
          })),
        );
      }
      const withOperations = (
        grant: ApprovedGrant,
        operations: readonly string[],
      ): ApprovedGrant => ({
        ...grant,
        operations,
        fingerprints: fingerprintsOf(next, grant.capability, operations),
      });
      grants = [
        ...grants
          .filter((grant) =>
            context.declaration.capabilities.includes(grant.capability),
          )
          .map((grant) => {
            const carried = carryGrant(grant, next).operations;
            const asked =
              asks.find((ask) => ask.capability === grant.capability)
                ?.operations ?? [];
            // Whoever accepts the update takes its unenforced detail with it.
            const details = declared(grant.capability).filter(isApprovalDetail);
            const detailed =
              accepts?.accepts({
                capability: grant.capability,
                operations: details,
                added: false,
              }) === true;
            return withOperations(
              grant,
              declared(grant.capability).filter(
                (operation) =>
                  carried.includes(operation) ||
                  asked.includes(operation) ||
                  (detailed && isApprovalDetail(operation)),
              ),
            );
          }),
        ...asks
          .filter(({ added }) => added)
          .map(({ capability, operations }) =>
            withOperations(
              {
                capability,
                capabilityApproved: true,
                operations,
                fingerprints: {},
                resources: "tenant-scope",
              },
              operations,
            ),
          ),
      ];
      // A default App its host installed before it granted them: the ones
      // nobody decided are given now.
      const owed = defaults.filter((capability) =>
        grants.every((grant) => grant.capability !== capability),
      );
      accepted ||= owed.length > 0;
      grants = [...grants, ...owed.map(approvedByHost)];
      break;
    }
    case "delete":
      grants = [];
      break;
  }
  if (grants.length === 0) approval = null;
  else if (
    (command.kind === "install" && approves(context.principal.role)) ||
    command.kind === "change-grants" ||
    // What a host's setup accepts by itself is nobody's new approval.
    (accepted &&
      !(
        context.defaultApp === true &&
        context.byHand !== true &&
        approval !== null
      ))
  ) {
    // A member's install records no approval: nobody approved its storage.
    approval = {
      by: context.principal.actor,
      at: context.now,
      authorityVersion: version,
    };
  }
  return Result.succeed({
    authorityVersion: version,
    declaredOperationsDigest: context.declaredOperations.digest,
    approvedGrants: grants,
    approval,
    ...(byHand !== undefined && { byHand }),
  });
}
/** Immutable operation facts derived from descriptor methods and the binding registry. */
export const declaredOperationsSchema = z.lazy(() =>
  z.strictObject({
    /** The build that declares them. */
    artifactDigest: ownerCodec(sha256DigestSchema),
    /** Identifies this exact set of operations. */
    digest: ownerCodec(sha256DigestSchema),
    /** Each capability the App asks for, with its operations. */
    capabilities: z
      .array(
        z
          .strictObject({
            /** The capability it asks for. */
            capability: ownerCodec(appCapabilityIdSchema),
            /** The operations in it, by name. */
            operations: operationsSchema,
            /** What each operation does, from its host descriptor method or binding operation. */
            fingerprints: fingerprintsSchema,
          })
          .readonly(),
      )
      .readonly(),
  }),
);
/** What one build of an App asks for. */
export type DeclaredOperations = Readonly<
  z.output<typeof declaredOperationsSchema>
>;
/** Use the existing adapter's permission and methods; hosts author no operation lists. */
export type CapabilityOperationDescriptor = Pick<
  CapabilityDescriptor,
  "id" | "base" | "methods"
> &
  Readonly<{
    /** The permission its methods need. */
    permission: ApprovedGrant["capability"];
  }>;
/** Resolved immutable Release plus host-owned installation and approval state. */
export const installationSchema = z
  .strictObject({
    /** The installation. */
    installationId: installationIdSchema,
    /** Its running copy, or null before it has one. */
    instanceId: ownerCodec(instanceIdSchema).nullable(),
    /** The App. */
    appId: ownerCodec(appIdSchema),
    /** The version that runs. */
    release: ownerCodec(releaseSchema),
    /** Whether it stays on that version or follows new ones. */
    releasePin: z.literal(["pinned", "floating"]),
    /** What it may do. */
    authority: appAuthoritySchema,
    /** Whether it is on, off or removed. */
    status: z.literal(["enabled", "disabled", "deleted"]),
  })
  .refine(
    (installation) => installation.appId === installation.release.appId,
    "Release must belong to the installation's App",
  );
/** An installed App: its version, status and approvals. */
export type Installation = Readonly<z.output<typeof installationSchema>>;
const releaseFields = {
  /** The version to run. */
  release: ownerCodec(releaseSchema),
  /** Whether to stay on it or follow new ones. */
  releasePin: installationSchema.shape.releasePin,
};
/** Host commands; floating targets have already been resolved to immutable Releases. */
export const installationCommandSchema = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.strictObject({
      /** Install the App. */
      kind: z.literal("install"),
      ...releaseFields,
    }),
    z.strictObject({
      /** Run another version. */
      kind: z.literal("select-release"),
      ...releaseFields,
      /** The owner installs an App they removed: switch it on again. */
      addBack: z.literal(true).optional(),
    }),
    z.strictObject({
      /** Turn it on or off, or remove it. */
      kind: z.literal("set-status"),
      /** The new status. */
      status: installationSchema.shape.status,
    }),
    z.strictObject({
      /** Apply an owner's edits. */
      kind: z.literal("change-grants"),
      /** The edits; unnamed approvals stay. */
      changes: grantChangesSchema,
    }),
  ]),
);
/** A change to an installed App. */
export type InstallationCommand = z.output<typeof installationCommandSchema>;
/** Values captured by the host; identities and time are never generated by the reducer. */
export type InstallationContext = Readonly<{
  /** Who asks. */
  by: HostActor;
  /** Their role in the Team, or null when they are not in it. */
  role: TeamRole | null;
  /** The authority version the caller read, or null for a first install. */
  expectedVersion: number | null;
  /** What the App says about itself. */
  declaration: AppDeclaration;
  /** What the target build asks for. */
  declaredOperations: DeclaredOperations;
  /** The time of the change, in milliseconds since 1970. */
  now: number;
  /** The IDs the host made for a new installation. */
  identity: Pick<Installation, "installationId" | "instanceId">;
  /** Full access a built-in App (the home shell, Settings) comes with, attested by the executing host, not the App. */
  builtInAccess?: OwnerApprovedCapability | null;
  /** Setup installs one of the host's own default Apps; attested by the host. */
  defaultApp?: boolean;
  /** A person made this change; attested by the host. */
  byHand?: boolean;
  /** Who accepted what the selected Release newly asks for; absent accepts nothing. */
  accepts?: UpdateAcceptance;
}>;
/** Closed refusals: failed commands produce no installation update. */
export const installationRefusalSchema = z.lazy(() =>
  z.strictObject({
    /** Marks a refusal. */
    kind: z.literal("refused"),
    /** The reason. */
    code: z.literal([
      "unavailable",
      "stale_authority",
      "not_approver",
      "owner_required",
      "not_declared",
      "release_app_mismatch",
      "invalid_command",
    ]),
  }),
);
/** Why an {@link InstallationCommand} changed nothing. */
export type InstallationRefusal = z.output<typeof installationRefusalSchema>;
/** What an accepted {@link InstallationCommand} leaves behind. */
export type InstallationUpdate = Readonly<{
  /** The installation from now on. */
  next: Installation;
  /** Whether what the App may do has changed. */
  authorityChanged: boolean;
}>;
/** Read port for one host tenant; commits, receipts and revocation stay with that host. */
export type InstallationReader = Readonly<{
  /** Read every installation in the selected tenant. */
  list(): Promise<readonly Installation[]>;
  /** Read one installation in the same selected tenant. */
  get(id: string): Promise<Installation | null>;
}>;

/** Pure transition; hosts retain transactions, receipts, epochs and delivery. */
export function applyInstallationCommand(
  current: Installation | null,
  rawCommand: InstallationCommand,
  context: InstallationContext,
): Result.Result<InstallationUpdate, InstallationRefusal> {
  const refuse = (code: InstallationRefusal["code"]) =>
    Result.fail<InstallationRefusal>({ kind: "refused", code });
  const parsed = installationCommandSchema.safeParse(rawCommand);
  if (!parsed.success) return refuse("invalid_command");
  const command = parsed.data;
  if (context.role === null || current?.status === "deleted")
    return refuse("unavailable");
  if (current === null) {
    if (command.kind !== "install") return refuse("unavailable");
    if (context.expectedVersion !== null && context.expectedVersion !== 0)
      return refuse("stale_authority");
  } else if (
    command.kind === "install" ||
    context.expectedVersion !== current.authority.authorityVersion
  ) {
    return refuse("stale_authority");
  }
  if (command.kind === "change-grants" && !approves(context.role))
    return refuse("not_approver");
  const release =
    command.kind === "install" || command.kind === "select-release"
      ? command.release
      : current?.release;
  if (release === undefined) return refuse("unavailable");
  if (current !== null && release.appId !== current.appId)
    return refuse("release_app_mismatch");
  if (
    context.declaredOperations.artifactDigest !==
    release.artifact.artifactDigest
  )
    return refuse("stale_authority");
  const version = (current?.authority.authorityVersion ?? 0) + 1;
  const grantCommand: GrantCommand | null =
    command.kind === "install" || command.kind === "select-release"
      ? { kind: command.kind }
      : command.kind === "change-grants"
        ? command
        : command.status === "deleted"
          ? { kind: "delete" }
          : null;
  const authority =
    grantCommand === null
      ? current === null
        ? Result.fail<GrantRefusal>({
            kind: "refused",
            code: "invalid_command",
          })
        : // Off and on again keeps everything, what a person decided included.
          Result.succeed<AppAuthority>({
            ...current.authority,
            authorityVersion: version,
          })
      : applyGrantCommand(current?.authority ?? null, grantCommand, {
          principal: { actor: context.by, role: context.role },
          expectedVersion: context.expectedVersion,
          declaration: context.declaration,
          declaredOperations: context.declaredOperations,
          now: context.now,
          builtInAccess: context.builtInAccess ?? null,
          defaultApp: context.defaultApp === true,
          byHand: context.byHand === true,
          ...(context.accepts !== undefined && { accepts: context.accepts }),
        });
  if (Result.isFailure(authority)) return refuse(authority.failure.code);
  const next = installationSchema.safeParse({
    installationId: current?.installationId ?? context.identity.installationId,
    instanceId:
      current === null ? context.identity.instanceId : current.instanceId,
    appId: release.appId,
    release,
    releasePin:
      command.kind === "install" || command.kind === "select-release"
        ? command.releasePin
        : current?.releasePin,
    status:
      command.kind === "set-status"
        ? command.status
        : command.kind === "select-release" && command.addBack === true
          ? "enabled"
          : (current?.status ?? "enabled"),
    authority: authority.success,
  });
  return next.success
    ? Result.succeed({ next: next.data, authorityChanged: true })
    : refuse("invalid_command");
}
