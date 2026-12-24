import { appDirectoryResponseSchema } from "../src/app-directory.js";
import { expect, it } from "vitest";
import { workbenchDirectorySchema } from "../src/workbench-directory.js";

const base = { apps: [], roles: {} };

it("accepts bounded installing entries with a typed reason", () => {
  const parsed = workbenchDirectorySchema.parse({
    ...base,
    installing: [
      { installationId: "prints", displayName: "Prints", state: "installing" },
      {
        installationId: "shed",
        displayName: "Shed",
        state: "needs-runtime",
      },
      {
        installationId: "grove",
        displayName: "Grove",
        state: "failed",
        reason: { code: "network", message: "The download stopped." },
      },
    ],
  });
  expect(parsed.installing).toHaveLength(3);
});

it("keeps the App id of an installing entry so other screens can name it", () => {
  const parsed = workbenchDirectorySchema.parse({
    ...base,
    installing: [
      {
        installationId: "bonsai",
        displayName: "Bonsai",
        appId: "app_bonsai",
        state: "installing",
      },
    ],
  });
  expect(parsed.installing?.[0]?.appId).toBe("app_bonsai");
});

it.each([
  [{ installationId: "x", displayName: "X", state: "done" }],
  [
    {
      installationId: "x",
      displayName: "X",
      state: "failed",
      reason: { code: "nope", message: "no" },
    },
  ],
  [{ installationId: "x", displayName: "X", state: "installing", extra: 1 }],
])("rejects an entry outside the contract", (entry) => {
  expect(() =>
    workbenchDirectorySchema.parse({ ...base, installing: [entry] }),
  ).toThrow();
});

it("bounds the list", () => {
  const entries = Array.from({ length: 17 }, (_, index) => ({
    installationId: `app-${String(index)}`,
    displayName: "App",
    state: "installing" as const,
  }));
  expect(() =>
    workbenchDirectorySchema.parse({ ...base, installing: entries }),
  ).toThrow();
});

it("hosted and workbench directories preserve the same seven preparing Apps", () => {
  const installing = [
    "Inkcap",
    "Prints",
    "Grove",
    "Shed",
    "Bazaar",
    "Trellis",
    "Bonsai",
  ].map((displayName) => ({
    installationId: `default:${displayName.toLowerCase()}`,
    displayName,
    state: "installing" as const,
  }));
  const hosted = appDirectoryResponseSchema.parse({
    actorIsTeamOwner: true,
    apps: [],
    roles: {},
    installing,
  });
  expect(workbenchDirectorySchema.parse(hosted).installing).toEqual(installing);
});
