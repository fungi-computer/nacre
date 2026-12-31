// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import {
  ChannelOutsideAccessForm,
  type ChannelOutsideChoice,
} from "../src/settings-forms/index.js";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
const mounted = new Set<Root>();
afterEach(() => {
  act(() => {
    for (const root of mounted) root.unmount();
  });
  mounted.clear();
  document.body.replaceChildren();
});

function draw(
  current: ChannelOutsideChoice | undefined,
  options: Partial<ComponentProps<typeof ChannelOutsideAccessForm>> = {},
) {
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  mounted.add(root);
  act(() => {
    root.render(
      createElement(ChannelOutsideAccessForm, {
        current,
        guestRoomsAvailable: true,
        connectionsAvailable: false,
        onSave: () => Promise.resolve(),
        ...options,
      }),
    );
  });
  return element;
}

it.each(["chat", "everything", "guest-room"] as const)(
  "shows the rolling-day token usage beside the allowance for %s",
  (current) => {
    const element = draw(current, {
      spend: { seats: 2, tokensPerDay: 100_000 },
      guestRoom: { state: "none", webSearchesToday: 0, tokensToday: 1234 },
    });
    expect(element.textContent).toContain(
      "Tokens used in the last 24 hours: 1,234",
    );
    expect(element.querySelector('input[name="tokensPerDay"]')).not.toBeNull();
    expect(element.textContent).not.toContain("Tokens today:");
  },
);

it("shows a measured zero, but never invents zero when the meter is unavailable", () => {
  const unavailable = draw("chat", { spend: null });
  expect(unavailable.textContent).toContain("Token usage unavailable.");
  expect(unavailable.textContent).not.toContain("Tokens used in the last");
  const empty = draw("chat", {
    spend: null,
    guestRoom: { state: "none", webSearchesToday: 0, tokensToday: 0 },
  });
  expect(empty.textContent).toContain("Tokens used in the last 24 hours: 0");
});

it("keeps measured tokens visible when runtime and search observations are unavailable", () => {
  const element = draw("guest-room", {
    spend: null,
    guestRoom: { tokensToday: 1234 },
  });
  expect(element.textContent).toContain(
    "Tokens used in the last 24 hours: 1,234",
  );
  expect(element.textContent).toContain("Guest room: status unavailable");
  expect(element.textContent).toContain("Usage unavailable");
  expect(element.textContent).not.toContain("NaN");
});

it("keeps runtime facts visible without inventing tokens when Billing is unavailable", () => {
  const element = draw("guest-room", {
    spend: null,
    guestRoom: { state: "ready", webSearchesToday: 2 },
  });
  expect(element.textContent).toContain("Guest room: ready");
  expect(element.textContent).toContain("Web searches today: 2");
  expect(element.textContent).toContain("Token usage unavailable.");
  expect(element.textContent).not.toContain("NaN");
});

it("offers a guest room without changing an existing channel's selected access", () => {
  const element = draw("chat");
  const choice = element.querySelector('select[name="outsideAccess"]');
  expect(choice?.querySelector('option[value="guest-room"]')?.textContent).toBe(
    "Give it a guest room",
  );
  expect(choice).toHaveProperty("value", "chat");
});

it("explains the guest boundary and instruction disclosure when the owner chooses it", () => {
  const element = draw("chat");
  const choice = element.querySelector('select[name="outsideAccess"]');
  if (!(choice instanceof HTMLSelectElement))
    throw new Error("Missing access choice");
  act(() => {
    choice.value = "guest-room";
    choice.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(element.textContent).toContain(
    "They can ask it to look things up and work in a small room of its own. They cannot reach its Home, your other Agents, Apps, conversations or computers.",
  );
  expect(element.textContent).toContain(
    "People outside can get your Agent to repeat anything in AGENTS.md.",
  );
  expect(element.textContent).not.toContain(
    "People outside can also change this Agent's lasting instructions.",
  );
});

it.each([true, false])(
  "saves the existing guest-room owner's lowered limits with offer enabled: %s",
  async (guestRoomsAvailable) => {
    const saved: unknown[] = [];
    const options = {
      guestRoomsAvailable,
      spend: { seats: 3, tokensPerDay: 450_000 },
      onSave: (...change: unknown[]) => {
        saved.push(change);
        return Promise.resolve();
      },
    };
    const element = draw("guest-room", options);
    const seats = element.querySelector('input[name="seats"]');
    const tokens = element.querySelector('input[name="tokensPerDay"]');
    expect(seats).toBeInstanceOf(HTMLInputElement);
    expect(tokens).toBeInstanceOf(HTMLInputElement);
    if (
      !(seats instanceof HTMLInputElement) ||
      !(tokens instanceof HTMLInputElement)
    )
      throw new Error("Missing channel allowance fields");
    expect(seats.value).toBe("3");
    expect(tokens.value).toBe("450000");
    const valueProperty = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    );
    if (valueProperty?.set === undefined)
      throw new Error("Missing native input setter");
    await act(() => {
      valueProperty.set?.call(seats, "2");
      seats.dispatchEvent(new Event("input", { bubbles: true }));
      return Promise.resolve();
    });
    await act(() => {
      seats.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      return Promise.resolve();
    });
    await act(() => {
      valueProperty.set?.call(tokens, "250000");
      tokens.dispatchEvent(new Event("input", { bubbles: true }));
      return Promise.resolve();
    });
    await act(() => {
      tokens.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      return Promise.resolve();
    });
    await act(() => {
      element
        .querySelector("form")
        ?.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
      return Promise.resolve();
    });
    await vi.waitFor(() => {
      expect(saved).toEqual([
        ["guest-room", { seats: 2, tokensPerDay: 250_000 }],
      ]);
    });
  },
);

it.each([
  [undefined, "Guest room: status unavailable"],
  [
    { state: "none", webSearchesToday: 7, tokensToday: 1234 },
    "Guest room: not running",
  ],
  [
    { state: "preparing", webSearchesToday: 7, tokensToday: 1234 },
    "Guest room: being prepared",
  ],
  [
    { state: "needs_update", webSearchesToday: 7, tokensToday: 1234 },
    "Guest room: this Computer needs an update",
  ],
  [
    { state: "ready", webSearchesToday: 7, tokensToday: 1234 },
    "Guest room: ready",
  ],
] as const)(
  "shows measured guest facts without inventing readiness (%s)",
  (guestRoom, label) => {
    const options = { guestRoom, spend: null };
    const element = draw("guest-room", options);
    expect(element.textContent).toContain(label);
    expect(element.textContent).toContain("200 per channel per day");
    if (guestRoom === undefined) {
      expect(element.textContent).toContain("Usage unavailable");
    } else {
      expect(element.textContent).toContain("Web searches today: 7");
      expect(element.textContent).toContain(
        "Tokens used in the last 24 hours: 1,234",
      );
    }
    if (guestRoom?.state !== "ready")
      expect(element.textContent).not.toContain("Guest room: ready");
  },
);

it("keeps new guest rooms off offer while Chat only remains savable", async () => {
  const onSave = vi.fn(() => Promise.resolve());
  const element = draw("chat", { guestRoomsAvailable: false, onSave });
  expect(element.querySelector('option[value="guest-room"]')).toBeNull();
  expect(element.textContent).toContain(
    "Guest rooms are not available right now",
  );
  expect(element.textContent).not.toContain("Guest room: ready");
  await act(() => {
    element
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    return Promise.resolve();
  });
  expect(onSave).toHaveBeenCalledWith("chat", undefined);
});

it("does not offer guest-room by default", () => {
  const element = draw("chat", { guestRoomsAvailable: undefined });
  expect(element.querySelector('option[value="guest-room"]')).toBeNull();
});

it("starts a guest room at four editable seats and 100,000 daily tokens", () => {
  const element = draw("guest-room", { spend: null });
  expect(element.querySelector('input[name="seats"]')).toHaveProperty(
    "value",
    "4",
  );
  expect(element.querySelector('input[name="tokensPerDay"]')).toHaveProperty(
    "value",
    "100000",
  );
});

it("keeps the saved guest-room choice and measured counters while new rooms are off offer", () => {
  const element = draw("guest-room", {
    guestRoomsAvailable: false,
    spend: null,
    guestRoom: { state: "preparing", webSearchesToday: 199, tokensToday: 3141 },
  });
  expect(element.querySelector('select[name="outsideAccess"]')).toHaveProperty(
    "value",
    "guest-room",
  );
  expect(element.textContent).toContain("Web searches today: 199");
  expect(element.textContent).toContain(
    "Tokens used in the last 24 hours: 3,141",
  );
  expect(element.textContent).toContain("200 per channel per day");
});

function allowance(element: HTMLElement) {
  const seats = element.querySelector('input[name="seats"]');
  const tokens = element.querySelector('input[name="tokensPerDay"]');
  if (
    !(seats instanceof HTMLInputElement) ||
    !(tokens instanceof HTMLInputElement)
  )
    throw new Error("Missing channel allowance fields");
  return { seats: seats.value, tokensPerDay: tokens.value };
}

function chooseAccess(element: HTMLElement, value: ChannelOutsideChoice) {
  const choice = element.querySelector('select[name="outsideAccess"]');
  if (!(choice instanceof HTMLSelectElement))
    throw new Error("Missing access choice");
  act(() => {
    choice.value = value;
    choice.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

it.each([
  undefined,
  "chat",
  "everything",
  "read-notes",
  "write-notes",
] as const)(
  "keeps the previous non-guest allowance default for %s",
  (current) => {
    expect(allowance(draw(current, { spend: null }))).toEqual({
      seats: "1",
      tokensPerDay: "100000",
    });
  },
);

it("changes only unchosen suggestions when entering and leaving guest-room", () => {
  const element = draw("chat", { spend: null });
  for (const [choice, seats] of [
    ["everything", "1"],
    ["guest-room", "4"],
    ["read-notes", "1"],
    ["guest-room", "4"],
    ["write-notes", "1"],
    ["chat", "1"],
  ] as const) {
    chooseAccess(element, choice);
    expect(allowance(element)).toEqual({ seats, tokensPerDay: "100000" });
  }
});

it.each([1, 3])(
  "keeps an owner's saved %s seats across access transitions",
  (seats) => {
    const element = draw("chat", { spend: { seats, tokensPerDay: 250_000 } });
    for (const choice of [
      "guest-room",
      "everything",
      "read-notes",
      "write-notes",
      "chat",
    ] as const) {
      chooseAccess(element, choice);
      expect(allowance(element)).toEqual({
        seats: String(seats),
        tokensPerDay: "250000",
      });
    }
  },
);

it("keeps the owner's edited numbers across transitions and saves them", async () => {
  const onSave = vi.fn(() => Promise.resolve());
  const element = draw("chat", { spend: null, onSave });
  const valueProperty = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  );
  if (valueProperty?.set === undefined)
    throw new Error("Missing native input setter");
  for (const [name, value] of [
    ["seats", "3"],
    ["tokensPerDay", "450000"],
  ] as const) {
    const input = element.querySelector('input[name="' + name + '"]');
    if (!(input instanceof HTMLInputElement))
      throw new Error("Missing allowance input");
    await act(() => {
      valueProperty.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      return Promise.resolve();
    });
  }
  for (const choice of [
    "guest-room",
    "everything",
    "chat",
    "guest-room",
  ] as const) {
    chooseAccess(element, choice);
    expect(allowance(element)).toEqual({ seats: "3", tokensPerDay: "450000" });
  }
  await act(() => {
    element
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    return Promise.resolve();
  });
  await vi.waitFor(() => {
    expect(onSave).toHaveBeenCalledWith("guest-room", {
      seats: 3,
      tokensPerDay: 450_000,
    });
  });
  chooseAccess(element, "everything");
  expect(allowance(element)).toEqual({ seats: "3", tokensPerDay: "450000" });
});
