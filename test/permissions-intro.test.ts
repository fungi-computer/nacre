import { expect, it } from "vitest";
import { permissionsIntro } from "../src/app-permissions/catalog.js";

const waiting = { state: "waiting" } as const;
const declined = { state: "declined" } as const;

it("says an update is waiting only while the owner has not answered", () => {
  expect(permissionsIntro({ update: waiting })).toBe(
    "An update is waiting. Review what it asks for, then choose. Nothing changes until you do.",
  );
  expect(permissionsIntro({ update: declined })).toBe(
    "You kept the current version. The update is still available below.",
  );
  expect(permissionsIntro({ update: null })).toBe(
    "Review the requested access. To decline, return to Apps.",
  );
});

it("promises nothing stays put when the App gets updates or has moved on", () => {
  expect(
    permissionsIntro({ update: { ...waiting, followsDefault: true } }),
  ).not.toContain("Nothing changes");
  expect(
    permissionsIntro({ update: { ...declined, followsDefault: true } }),
  ).toBe("You declined this update. It is still available below.");
  expect(
    permissionsIntro({ update: waiting, updateNeedsActivation: true }),
  ).toBe(
    "The new version needs to finish starting. Retry below to finish switching over.",
  );
});
