import { emptyAppDeclaration } from "@fungi.computer/puffball/app";
import { releaseSchema } from "@fungi.computer/puffball/effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { expect, it } from "vitest";
import {
  applyGrantCommand,
  applyInstallationCommand,
  declaredOperationsSchema,
  defaultAppUpdate,
  handDecisions,
  updateAsks,
  type AppAuthority,
  type GrantCommand,
  type GrantContext,
  type Installation,
  type InstallationCommand,
  type InstallationContext,
} from "../src/app-permissions/index.js";
import { instanceIds } from "../src/app-permissions/instance-id.js";

const declaration: GrantContext["declaration"] = {
  capabilities: [
    "app.storage",
    "approvals",
    "computer.create",
    "workflow.publish",
    "workflow.arm",
    "git.repository",
    "billing.read",
  ],
  handlers: [],
  roles: ["sessions"],
};
const digest = `sha256:${"a".repeat(64)}`;
const declaredOperations = declaredOperationsSchema.parse({
  artifactDigest: digest,
  digest,
  capabilities: declaration.capabilities.map((capability) => ({
    capability,
    operations: [],
    fingerprints: {},
  })),
});
const everyDefault = [
  "app.storage",
  "approvals",
  "computer.create",
  "git.repository",
  "workflow.arm",
  "workflow.publish",
];

function decide(
  current: AppAuthority | null,
  command: GrantCommand,
  defaultApp: boolean,
): AppAuthority {
  const result = applyGrantCommand(current, command, {
    principal: {
      actor: { kind: "member", memberId: "owner" },
      role: "owner",
    },
    expectedVersion: current?.authorityVersion ?? null,
    declaration,
    declaredOperations,
    now: 1,
    defaultApp,
  });
  if (Result.isFailure(result)) throw new Error(result.failure.code);
  return result.success;
}
const approved = (authority: AppAuthority) =>
  authority.approvedGrants.map((grant) => grant.capability).toSorted();
const revoke = (capability: "approvals" | "computer.create"): GrantCommand => ({
  kind: "change-grants",
  changes: [{ capability, grant: null }],
});

it("grants a default App setup installs everything but billing", () => {
  expect(approved(decide(null, { kind: "install" }, true))).toEqual(
    everyDefault,
  );
});

it("leaves every other App asking", () => {
  expect(approved(decide(null, { kind: "install" }, false))).toEqual([
    "app.storage",
  ]);
});

it("gives an earlier install what nobody decided, once", () => {
  const earlier = decide(null, { kind: "install" }, false);
  const upgraded = decide(earlier, { kind: "select-release" }, true);
  expect(approved(upgraded)).toEqual(everyDefault);
  // Setup's grant is nobody's approval, so the App stays undecided.
  expect(upgraded.approval).toEqual(earlier.approval);
});

it("keeps what the owner denied off through later setups", () => {
  const installed = decide(null, { kind: "install" }, true);
  const denied = decide(installed, revoke("computer.create"), false);
  const upgraded = decide(denied, { kind: "select-release" }, true);
  expect(approved(upgraded)).toEqual(
    everyDefault.filter((capability) => capability !== "computer.create"),
  );
});

it("adds nothing when the owner revoked everything", () => {
  let authority = decide(null, { kind: "install" }, false);
  authority = decide(
    authority,
    {
      kind: "change-grants",
      changes: [{ capability: "app.storage", grant: null }],
    },
    false,
  );
  expect(approved(decide(authority, { kind: "select-release" }, true))).toEqual(
    [],
  );
});

/** The same Release on a host that has since added calls to two permissions. */
function declaring(calls: Record<string, readonly string[]>) {
  return declaredOperationsSchema.parse({
    artifactDigest: digest,
    digest,
    capabilities: Object.entries(calls).map(([capability, operations]) => ({
      capability,
      operations,
      fingerprints: Object.fromEntries(
        operations.map((name) => [name, digest]),
      ),
    })),
  });
}
const create = "route:agent.manage:create";
const archive = "route:agent.manage:archive";
const restore = "route:agent.manage:restore";
const before = declaring({ "agent.manage": [create] });
const after = declaring({ "agent.manage": [create, archive, restore] });
const manage = {
  capability: "agent.manage" as const,
  resources: "tenant-scope",
};
const agentManager = {
  capabilities: [manage.capability],
  handlers: [],
  roles: [],
} satisfies GrantContext["declaration"];

/** What an owner saved before the host added calls. */
function savedBefore(operations: readonly string[], declared = before) {
  const context = {
    principal: {
      actor: { kind: "member" as const, memberId: "owner" },
      role: "owner" as const,
    },
    declaration: agentManager,
    declaredOperations: declared,
    now: 1,
  };
  const installed = applyGrantCommand(
    null,
    { kind: "install" },
    { ...context, expectedVersion: null },
  );
  if (Result.isFailure(installed)) throw new Error(installed.failure.code);
  const saved = applyGrantCommand(
    installed.success,
    {
      kind: "change-grants",
      changes: [
        {
          capability: manage.capability,
          grant: { operations, resources: "tenant-scope" },
        },
      ],
    },
    {
      ...context,
      expectedVersion: installed.success.authorityVersion,
      byHand: true,
    },
  );
  if (Result.isFailure(saved)) throw new Error(saved.failure.code);
  return saved.success;
}

it("asks for exactly the calls the host added to a permission", () => {
  // The host now reads the running Release with the new calls too.
  expect(
    updateAsks(savedBefore([create]).approvedGrants, after, after),
  ).toEqual([
    {
      capability: "agent.manage",
      operations: [archive, restore],
      added: false,
    },
  ]);
});

it("never asks again for a call the owner left off", () => {
  const narrowed = savedBefore([create, restore], after);
  expect(
    updateAsks(narrowed.approvedGrants, after, after, narrowed.byHand),
  ).toEqual([]);
});

function setupUpdate(current: AppAuthority) {
  const decided = handDecisions(current, agentManager);
  const updated = applyGrantCommand(
    current,
    { kind: "select-release" },
    {
      principal: {
        actor: { kind: "member", memberId: "owner" },
        role: "owner",
      },
      expectedVersion: current.authorityVersion,
      declaration: agentManager,
      declaredOperations: after,
      now: 2,
      defaultApp: true,
      accepts: defaultAppUpdate(after, agentManager, (capability) =>
        decided.some((item) => item.capability === capability),
      ),
    },
  );
  if (Result.isFailure(updated)) throw new Error(updated.failure.code);
  return updated.success;
}

it("gives an undecided default App the calls added to what it holds", () => {
  const installed = applyGrantCommand(
    null,
    { kind: "install" },
    {
      principal: {
        actor: { kind: "member", memberId: "owner" },
        role: "owner",
      },
      expectedVersion: null,
      declaration: agentManager,
      declaredOperations: before,
      now: 1,
      defaultApp: true,
    },
  );
  if (Result.isFailure(installed)) throw new Error(installed.failure.code);
  const updated = setupUpdate(installed.success);
  expect(updated.approvedGrants[0]?.operations).toEqual([
    create,
    archive,
    restore,
  ]);
  // Setup's update is nobody's new approval, so the App stays undecided.
  expect(updated.approval).toEqual(installed.success.approval);
});

it("adds nothing by itself to what a person decided, recorded or not", () => {
  const saved = savedBefore([create]);
  // As an Oyster saved it before decisions were recorded.
  const { byHand, ...older } = saved;
  expect(byHand).toBeDefined();
  for (const current of [saved, older]) {
    const updated = setupUpdate(current);
    expect(updated.approvedGrants[0]?.operations).toEqual([create]);
    expect(
      updateAsks(updated.approvedGrants, after, after, updated.byHand),
    ).toEqual([
      {
        capability: "agent.manage",
        operations: [archive, restore],
        added: false,
      },
    ]);
  }
});

it("keeps what the owner decided when an App is turned off and on", () => {
  const release = Schema.decodeUnknownSync(releaseSchema)({
    releaseId: "rel_a",
    appId: "app_grove",
    artifact: {
      artifactRef: `artifact:sha256-${"a".repeat(64)}`,
      artifactDigest: digest,
      provenance: {
        sourceRevision: `git:${"a".repeat(40)}`,
        sourceTreeDigest: digest,
        buildRecipeDigest: digest,
      },
    },
  });
  const context: Omit<InstallationContext, "expectedVersion"> = {
    by: { kind: "member", memberId: "owner" },
    role: "owner",
    now: 1,
    declaration: { ...emptyAppDeclaration, ...declaration },
    declaredOperations,
    identity: {
      installationId: "grove",
      instanceId: instanceIds.instance.generate(),
    },
  };
  let row: Installation | null = null;
  const run = (command: InstallationCommand, extra = {}) => {
    const result = applyInstallationCommand(row, command, {
      ...context,
      ...extra,
      expectedVersion: row?.authority.authorityVersion ?? null,
    });
    if (Result.isFailure(result)) throw new Error(result.failure.code);
    row = result.success.next;
    return row;
  };
  run(
    { kind: "install", release, releasePin: "floating" },
    { defaultApp: true },
  );
  const decided = run(
    {
      kind: "change-grants",
      changes: [{ capability: "computer.create", grant: null }],
    },
    { byHand: true },
  ).authority.byHand;
  run({ kind: "set-status", status: "disabled" });
  const enabled = run({ kind: "set-status", status: "enabled" });
  expect(enabled.authority.byHand).toEqual(decided);
  expect(decided).toBeDefined();
});
