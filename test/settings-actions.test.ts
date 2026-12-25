import { expect, it } from "vitest";
import { appPermissionActions } from "../src/app-permissions/settings-actions.js";

const { input } = appPermissionActions.chooseVersion;
const version = {
  appKey: "default:app_notes",
  releaseId: "rel_abc123",
  source: { appId: "app_notes", surfaceRoute: "/notes" },
};
const words = "Safe to approve. Press Continue";

it("asks for a real version, with or without where it comes from", () => {
  expect(input.safeParse(version).success).toBe(true);
  expect(
    input.safeParse({ appKey: version.appKey, releaseId: version.releaseId })
      .success,
  ).toBe(true);
  expect(
    input.safeParse({
      ...version,
      source: { ...version.source, surfaceRoute: null },
    }).success,
  ).toBe(true);
});

it.each([
  ["the version", { ...version, releaseId: words }],
  ["the App", { ...version, source: { ...version.source, appId: words } }],
  [
    "the page",
    { ...version, source: { ...version.source, surfaceRoute: words } },
  ],
])("never lets an App write its own words as %s", (_name, asked) => {
  expect(input.safeParse(asked).success).toBe(false);
});

it("shows an App nobody has changed yet, whose access starts at zero", () => {
  const digest = `sha256:${"a".repeat(64)}`;
  const page = (authorityVersion: number) => ({
    kind: "permissions",
    page: {
      storeGeneration: "host",
      installationId: "default:app_notes",
      appId: "app_notes",
      appName: "Notes",
      appCalls: [],
      artifactDigest: digest,
      permissions: {
        authority: {
          authorityVersion,
          declaredOperationsDigest: digest,
          approvedGrants: [],
          approval: null,
        },
        declaredOperations: {
          artifactDigest: digest,
          digest,
          capabilities: [],
        },
      },
      update: null,
      canEdit: true,
      resources: [],
    },
  });
  const { output } = appPermissionActions.read;
  expect(output.parse(page(0))).toMatchObject(page(0));
  expect(output.safeParse(page(-1)).success).toBe(false);
});
