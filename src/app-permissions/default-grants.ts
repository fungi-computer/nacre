import {
  appCapabilityIds,
  type AppCapabilityId,
  type AppDeclaration,
} from "@fungi.computer/puffball/app";
import type {
  AppAuthority,
  DeclaredOperations,
  GrantChange,
  DecidedByHand,
  UpdateAcceptance,
} from "./installation.js";

/*
 * What a host grants one of its own default Apps when its setup installs it:
 * the Hub at Team creation, Oyster when `oyster try` or `install-apps` installs
 * a starter. Every other App still asks. Every grant is ordinary, owner-visible
 * and revocable.
 */

/** How a host's setup treats one capability of its own default Apps. */
export type CapabilityProvisioning =
  | "installation-agent"
  | "computer"
  | "llm-generation"
  | "media-generation"
  | "marketplace-browse"
  | "marketplace-purchase"
  | "capability"
  | "workflow"
  | "declaration-only"
  | "platform-default"
  | "member-consent";

/** Every published capability has an explicit disposition for a default App. */
const capabilityProvisioning = {
  // Approval controls require current member consent, never default provisioning.
  approvals: "member-consent",
  "agent.list": "installation-agent",
  "agent.manage": "installation-agent",
  // A request only, like avatars: the App's own Agent manage grant authorizes
  // the rename, so declaring it never grants a Team resource.
  "agent.rename": "declaration-only",
  // A request only: the App's own Agent manage grant authorizes the change.
  "agent.avatar": "declaration-only",
  // A request only, like avatars: the App's own Agent manage grant authorizes it.
  "agent.instructions": "declaration-only",
  "agent.toolPolicy": "declaration-only",
  // A request only: Hub offers no extension attachment capability yet, so
  // declaring it grants no Team resource.
  "agent.extensions": "declaration-only",
  // A request only: the App's own Agent manage grant authorizes the stop.
  "agent.stop": "declaration-only",
  "agent.read": "installation-agent",
  "agent.send": "installation-agent",
  "computer.list": "computer",
  "computer.readFile": "computer",
  "computer.writeFile": "computer",
  "computer.execute": "computer",
  // Installation-level: which member may create is still decided by the Team
  // role at request time, so the grant lends no Computer resource.
  "computer.create": "capability",
  // Installation-level too: the member's own right to manage Computers is
  // checked on every change.
  "computer.manage": "capability",
  "llm.generation": "llm-generation",
  "media.generation": "media-generation",
  // Public links stay off per output until a member turns one on, so the
  // capability itself is granted like any installation capability.
  "media.share": "capability",
  "games:servers": "capability",
  // Granted as the plain installation capability; the App's own surface or
  // the owner's per-Agent steps decide what that capability then reaches.
  world: "capability",
  // Opening another App is a declared host affordance, not a Team resource grant.
  "apps.open": "declaration-only",
  "apps.fork": "capability",
  // Provisioning grants no Team resource for these two; the owner's install
  // approves both through the AppAuthority reducer (install consent). Each
  // call stays subject to the target App's own gate.
  "apps.call": "declaration-only",
  // Member storage is partitioned by its existing owner; the install approves it.
  "app.storage": "declaration-only",
  // The Team's shell hosts child Apps; each child keeps its own approvals, so
  // hosting lends nothing. Hub no longer admits it implicitly: a platform
  // default that declares it is approved like any other granted capability.
  "team.shell": "capability",
  // Settings itself: only a configured platform default is granted it.
  "team.settings": "platform-default",
  "marketplace.browse": "marketplace-browse",
  "marketplace.purchase": "marketplace-purchase",
  "workflow.run": "workflow",
  // Levi, 2026-12-11: "I'm opening all the apps like Trellis and everything and
  // Bonsai and stuff and I have to click a button to approve stuff. That's a
  // horrible first-time user experience. Why do the default apps not just have
  // all the permissions already approved?" A configured platform default is
  // granted these at Team creation; every other App still asks the owner, so
  // each is "platform-default", never ordinary provisioning.
  "workflow.publish": "platform-default",
  "workflow.arm": "platform-default",
  "git.repository": "platform-default",
  "team.issue-index.read": "platform-default",
  "app.events.emit": "platform-default",
  "channels.read": "platform-default",
  "channels.personal.manage": "platform-default",
  // Nothing grants an App a look at the Team's money but an owner or admin who
  // turns it on in the App's permissions.
  "billing.read": "declaration-only",
  // The Team's own pages App opens without a permission question, like the other
  // defaults; any other App asks the owner.
  "pages.read": "platform-default",
  "pages.manage": "platform-default",
} as const satisfies Record<AppCapabilityId, CapabilityProvisioning>;

/** How a default App's setup treats one capability. */
export function defaultDisposition(
  capability: AppCapabilityId,
): CapabilityProvisioning {
  return capabilityProvisioning[capability];
}

/** What default provisioning reads of one Release. */
export type DefaultGrantRelease = Readonly<{
  /** What the App says about itself. */
  declaration: Pick<AppDeclaration, "capabilities" | "roles">;
  /** What the build asks for. */
  declaredOperations: DeclaredOperations;
}>;

/** Dispositions that approve a Team resource or service for a platform default. */
const granted: ReadonlySet<CapabilityProvisioning> = new Set([
  "installation-agent",
  "computer",
  "llm-generation",
  "media-generation",
  "marketplace-browse",
  "marketplace-purchase",
  "capability",
  "workflow",
]);

/** Whether a platform default receives this capability at Team creation. */
function isPlatformDefaultOnly(capability: AppCapabilityId): boolean {
  return capabilityProvisioning[capability] === "platform-default";
}

/** Where a Release is being provisioned. */
export type ProvisioningContext = Readonly<{
  /** The Release is one of this deployment's configured platform defaults. */
  platformDefault: boolean;
}>;

/**
 * `approvals` stays `member-consent` for every App, because an App that holds
 * it can answer the member's approvals: the member's own browser session is
 * the only thing the Hub checks, so a third-party App with the grant could
 * approve its own Agent's writes. The one exception is the conversation
 * surface the platform ships: showing an Agent's pending approvals is its core
 * job, and a person whose Agent waits on an approval they can never see is
 * stuck. The grant is made only to a configured platform default (this
 * deployment's own publication, never an installed or third-party App) whose
 * declaration has the `sessions` role, and the `set-grants` that carries it is
 * pinned to that Release's artifact digest, so another build never inherits it.
 */
function grantsApprovals(
  declaration: DefaultGrantRelease["declaration"],
  context: ProvisioningContext,
): boolean {
  return (
    context.platformDefault &&
    declaration.capabilities.includes("approvals") &&
    declaration.roles.includes("sessions")
  );
}

/** One capability's grant over the whole Team, with the operations the Release declares. */
export function defaultGrantChange(
  release: DefaultGrantRelease,
  capability: AppCapabilityId,
): GrantChange {
  return {
    capability,
    grant: {
      operations:
        release.declaredOperations.capabilities.find(
          (row) => row.capability === capability,
        )?.operations ?? [],
      resources: "tenant-scope",
    },
  };
}

/**
 * The capabilities a declaration is granted by default: every one with a
 * granting disposition. A "platform-default" capability counts only when the
 * Release is one of the host's configured default Apps.
 */
export function defaultGrantCapabilities(
  declaration: DefaultGrantRelease["declaration"],
  context: ProvisioningContext = { platformDefault: false },
): readonly AppCapabilityId[] {
  const declared = declaration.capabilities;
  for (const capability of declared)
    if (!Object.hasOwn(capabilityProvisioning, capability))
      throw new Error(
        `App capability has no Team provisioning policy: ${capability}`,
      );
  return appCapabilityIds.filter(
    (capability) =>
      declared.includes(capability) &&
      (capability !== "team.shell" || context.platformDefault) &&
      (granted.has(capabilityProvisioning[capability]) ||
        (isPlatformDefaultOnly(capability) && context.platformDefault) ||
        (capability === "approvals" && grantsApprovals(declaration, context))),
  );
}

/**
 * The grant changes that approve a declaration, as the owner's own save from
 * Settings would: each default capability over the whole Team (every Computer,
 * every Agent), with all the operations the Release declares for it.
 */
export function declarationGrantChanges(
  release: DefaultGrantRelease,
  context: ProvisioningContext = { platformDefault: false },
): readonly GrantChange[] {
  return defaultGrantCapabilities(release.declaration, context).map(
    (capability) => defaultGrantChange(release, capability),
  );
}

/**
 * What a person has decided for an App. One saved before decisions were
 * recorded, whose approval changed after its install, counts as decided whole.
 */
export function handDecisions(
  current: AppAuthority | null,
  declaration: Pick<AppDeclaration, "capabilities">,
): DecidedByHand {
  if (current === null) return [];
  if (current.byHand !== undefined) return current.byHand;
  const changed =
    current.authorityVersion > 1 &&
    (current.approval === null || current.approval.authorityVersion > 1);
  return changed
    ? declaration.capabilities.map((capability) => ({
        capability,
        withheld: [],
      }))
    : [];
}

/**
 * What a host's setup adds when it installs one of its default Apps: every
 * default capability on a fresh install, and on an App it installed before,
 * those still off that no person has decided.
 */
export function defaultAppAdds(
  current: AppAuthority | null,
  declaration: DefaultGrantRelease["declaration"],
): readonly AppCapabilityId[] {
  const decided = new Set(
    handDecisions(current, declaration).map(({ capability }) => capability),
  );
  return defaultGrantCapabilities(declaration, {
    platformDefault: true,
  }).filter(
    (capability) =>
      !decided.has(capability) &&
      (current?.approvedGrants.every(
        (grant) => grant.capability !== capability,
      ) ??
        true),
  );
}

/**
 * What a host accepts by itself when it updates one of its default Apps, where
 * no person decided the capability: the operations added to what the App already
 * holds, and newly declared default capabilities. With no readable running
 * declaration nothing counts as newly declared, since it may be one a person
 * turned off. Whatever this leaves waits for the person to answer.
 */
export function defaultAppUpdate(
  running: DeclaredOperations | null,
  declaration: DefaultGrantRelease["declaration"],
  decided: (capability: AppCapabilityId) => boolean,
): UpdateAcceptance {
  const defaults = new Set(
    defaultGrantCapabilities(declaration, { platformDefault: true }),
  );
  return {
    running,
    accepts: ({ capability, added }) =>
      !decided(capability) &&
      (!added || (running !== null && defaults.has(capability))),
  };
}
