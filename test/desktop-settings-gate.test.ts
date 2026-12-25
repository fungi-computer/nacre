import { afterEach, expect, it, vi } from "vitest";
import { createDesktopSettingsGate } from "../src/index.js";

afterEach(() => {
  vi.useRealTimers();
});

/** A page whose press and focus the test controls. */
function page() {
  const frame = { contentWindow: null };
  const userActivation = { isActive: true };
  const focus = new Map([["element", frame]]);
  const document = {
    get activeElement() {
      return focus.get("element") ?? null;
    },
  };
  return {
    admit: createDesktopSettingsGate(frame, {
      navigator: { userActivation },
      document,
    }),
    userActivation,
    focus,
  };
}

it("opens desktop settings only for a press in the App's own frame", () => {
  const unpressed = page();
  unpressed.userActivation.isActive = false;
  expect(unpressed.admit).toThrow("needs a user gesture");
  const elsewhere = page();
  elsewhere.focus.clear();
  expect(elsewhere.admit).toThrow("needs a user gesture");
  expect(page().admit).not.toThrow();
});

it("does not reopen on the same press for five seconds", () => {
  vi.useFakeTimers();
  const { admit } = page();
  admit();
  vi.advanceTimersByTime(4_999);
  expect(admit).toThrow("needs a user gesture");
  vi.advanceTimersByTime(1);
  expect(admit).not.toThrow();
});
