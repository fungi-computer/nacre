// @vitest-environment jsdom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ChannelOutsideAccessForm } from "../src/settings-forms/channel-access.js";

it.each([false, true])(
  "discloses ordinary memory-file access with connectionsAvailable=%s",
  (connectionsAvailable) => {
    const element = document.createElement("div");
    element.innerHTML = renderToStaticMarkup(
      createElement(ChannelOutsideAccessForm, {
        current: "everything",
        connectionsAvailable,
        onSave: () => Promise.resolve(),
      }),
    );
    expect(element.textContent).toContain(
      "With Everything, strangers can read and change the Agent's memory notes on Home.",
    );
    expect(element.textContent).toContain(
      "The two dedicated notes choices are not available yet",
    );
  },
);
