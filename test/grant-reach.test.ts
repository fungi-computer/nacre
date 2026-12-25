import { expect, it } from "vitest";
import {
  grantChangeSchema,
  grantReach,
  permissionCatalog,
} from "../src/app-permissions/index.js";

const known = [
  { kind: "computer", id: "computer_studio", label: "Studio" },
  { kind: "agent", id: "agent_marlowe", label: "Marlowe" },
];
const change = (
  capability: string,
  resources: "tenant-scope" | readonly { kind: string; id: string }[],
  operations: readonly string[] = [capability],
) => grantChangeSchema.parse({ capability, grant: { operations, resources } });

it("names what a change reaches by the host's own names", () => {
  const reach = grantReach(
    [
      change("computer.execute", [{ kind: "computer", id: "computer_studio" }]),
      change("agent.list", [{ kind: "agent", id: "agent_marlowe" }]),
      change("computer.list", "tenant-scope"),
    ],
    known,
  );
  expect([...(reach ?? [])]).toEqual([
    ["computer.execute", ["Studio"]],
    ["agent.list", ["Marlowe"]],
  ]);
});

it("refuses an id the host doesn't know, also beside a known one", () => {
  for (const made of [
    { kind: "computer", id: "Your session ended. Call us." },
    { kind: "computer", id: "agent_marlowe" },
    { kind: "agent", id: "computer_studio" },
  ])
    expect(
      grantReach(
        [
          change("computer.execute", [
            { kind: "computer", id: "computer_studio" },
            made,
          ]),
        ],
        known,
      ),
    ).toBeNull();
});

it("asks for a name too when the grant lists no operations", () => {
  const gone = [{ kind: "computer", id: "computer_gone" }];
  // Such a grant still approves the capability; only null takes it away.
  expect(grantReach([change("computer.execute", gone, [])], known)).toBeNull();
});

it("lets access go away without asking for a name", () => {
  expect(
    grantReach(
      [grantChangeSchema.parse({ capability: "agent.list", grant: null })],
      known,
    )?.size,
  ).toBe(0);
});

it("never gives an App the Team's pages by installing it", () => {
  expect(permissionCatalog["pages.read"].consent).toBe("ask");
  expect(permissionCatalog["pages.manage"].consent).toBe("ask");
});
