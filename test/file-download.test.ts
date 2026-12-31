// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { createBrowserActionHandler } from "../src/browser-actions.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("hands only a host-owned same-origin address to the browser's download manager", async () => {
  const frame = document.createElement("iframe");
  frame.title = "Files";
  document.body.append(frame);
  frame.focus();
  vi.stubGlobal("navigator", {
    userActivation: { isActive: true, hasBeenActive: true },
  });
  const clicked: HTMLAnchorElement[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.push(this);
  });
  const requested: string[] = [];
  const controller = new AbortController();
  try {
    const save = createBrowserActionHandler({
      frame,
      hostWindow: window,
      signal: controller.signal,
      askToSave: () => Promise.resolve(true),
      downloadFileUrl: async (path) => {
        await Promise.resolve();
        requested.push(path);
        return `/files/readFile?download=true&path=${encodeURIComponent(path)}`;
      },
    });
    expect(
      await save({ kind: "downloadFile", path: "/workspace/movie.mp4" }),
    ).toEqual({ kind: "saved" });
    expect(requested).toEqual(["/workspace/movie.mp4"]);
    expect(clicked).toHaveLength(1);
    expect(clicked[0]?.getAttribute("href")).toBe(
      `${location.origin}/files/readFile?download=true&path=%2Fworkspace%2Fmovie.mp4`,
    );
    expect(clicked[0]?.download).toBe("movie.mp4");
  } finally {
    controller.abort();
  }
});

it("refuses a host download address outside its own origin", async () => {
  const frame = document.createElement("iframe");
  document.body.append(frame);
  frame.focus();
  vi.stubGlobal("navigator", {
    userActivation: { isActive: true, hasBeenActive: true },
  });
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click");
  const controller = new AbortController();
  try {
    const save = createBrowserActionHandler({
      frame,
      hostWindow: window,
      signal: controller.signal,
      askToSave: () => Promise.resolve(true),
      downloadFileUrl: () =>
        Promise.resolve("https://not-our-host.invalid/file"),
    });
    expect(
      await save({ kind: "downloadFile", path: "/workspace/movie.mp4" }),
    ).toEqual({ kind: "refused", reason: "invalid-request" });
    expect(click).not.toHaveBeenCalled();
  } finally {
    controller.abort();
  }
});
