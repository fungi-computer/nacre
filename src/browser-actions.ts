import { APP_BROWSER_SAVE_MAX_BYTES, AppError } from "@fungi.computer/agar";
import type {
  AppBrowserActionOutcome,
  AppBrowserActionRefusal,
  AppFileSave,
  AppFileDownload,
} from "@fungi.computer/agar";
import { parseAppActivation } from "@fungi.computer/agar/host-contract";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { plainLine } from "@fungi.computer/puffball/app";

/**
 * How long a click or key press may keep authorizing a browser action: five
 * seconds in current browsers, plus a margin for a busy page.
 */
const activationMs = 5_250;
/** How long a save waits for its activation message, which travels separately. */
const proofWaitMs = 250;
/** How long an activation message may wait for its save. */
const proofLifeMs = 1_000;
/** Activation messages kept while their saves are on the way. */
const proofLimit = 8;

/** The host's question when it cannot tell whose press asked for a save. */
export type AskToSave = (
  question: Readonly<{
    /** The App, as the host names it. */
    appName: string;
    /** The file name, on one line and without hidden characters. */
    fileName: string;
    /** Aborted when the App's window closes; the question must go with it. */
    signal: AbortSignal;
  }>,
) => Promise<boolean>;

const decodeEvidence = Schema.decodeUnknownOption(
  Schema.Struct({
    userActivation: Schema.Struct({ isActive: Schema.Boolean }),
  }),
);

/**
 * What the browser says about the sender's own press. Only Chromium fills this
 * in, and only when the sender asked for it; an App cannot forge it.
 */
function pressedInSender(event: MessageEvent<unknown>): boolean | undefined {
  return Option.getOrUndefined(decodeEvidence(event))?.userActivation.isActive;
}

/** An App's frame element; only ever compared with what has focus. */
export type DesktopSettingsFrame = Readonly<{
  /** The frame's window; unused beyond naming what an App frame is. */
  contentWindow: unknown;
}>;

/** What a host page knows about the current press; older browsers say nothing. */
export type DesktopPressWindow = Readonly<{
  /** The page's navigator. */
  navigator: Readonly<{
    /** Whether a press is still active; absent in older browsers. */
    userActivation?: Readonly<{
      /** True while the press may still authorize a browser action. */
      isActive: boolean;
    }>;
  }>;
  /** The page's document. */
  document: Readonly<{
    /** The element that has focus. */
    activeElement: unknown;
  }>;
}>;

/**
 * Whether the page has a press that may still authorize a browser action. A
 * browser without the API (Safari before 16.4, jsdom) has none to offer.
 */
function pageActive(hostWindow: DesktopPressWindow): boolean {
  return hostWindow.navigator.userActivation?.isActive === true;
}

/** Match each save with the one activation message its own frame sent for it. */
function createActivationProofs(
  frame: HTMLIFrameElement,
  hostWindow: Window,
  signal: AbortSignal,
) {
  const received = new Map<number, { pressed: boolean; at: number }>();
  const waiting = new Map<number, (pressed: boolean) => void>();
  hostWindow.addEventListener(
    "message",
    (event: MessageEvent<unknown>) => {
      if (event.source === null || event.source !== frame.contentWindow) return;
      const activation = parseAppActivation(event.data);
      const pressed = pressedInSender(event);
      if (activation === undefined || pressed === undefined) return;
      const waiter = waiting.get(activation.request);
      if (waiter !== undefined) {
        waiter(pressed);
        return;
      }
      received.set(activation.request, {
        pressed,
        at: hostWindow.performance.now(),
      });
      for (const oldest of received.keys()) {
        if (received.size <= proofLimit) break;
        received.delete(oldest);
      }
    },
    { signal },
  );
  return {
    /** Undefined when the browser gave no answer for this save. */
    take: async (request: number | undefined): Promise<boolean | undefined> => {
      if (request === undefined) return undefined;
      const proof = received.get(request);
      received.delete(request);
      if (proof !== undefined)
        return hostWindow.performance.now() - proof.at <= proofLifeMs
          ? proof.pressed
          : undefined;
      return new Promise((resolve) => {
        const settle = (pressed: boolean | undefined) => {
          hostWindow.clearTimeout(timer);
          waiting.delete(request);
          resolve(pressed);
        };
        const timer = hostWindow.setTimeout(() => {
          settle(undefined);
        }, proofWaitMs);
        waiting.set(request, settle);
      });
    },
  };
}

/** Whether the person has just used the host's own document. */
function createHostInput(hostWindow: Window, signal: AbortSignal) {
  const { performance } = hostWindow;
  // The click that opened this App was made before its frame was mounted.
  let last = pageActive(hostWindow)
    ? performance.now()
    : Number.NEGATIVE_INFINITY;
  for (const type of ["pointerdown", "pointerup", "keydown"])
    hostWindow.addEventListener(
      type,
      (event) => {
        if (event.isTrusted) last = performance.now();
      },
      { capture: true, passive: true, signal },
    );
  return { recent: () => performance.now() - last < activationMs };
}

type SaveGate = { asking: boolean; quietUntil: number };
/** One question at a time on a page, whichever App asks. */
const saveGates = new WeakMap<Window, SaveGate>();

/** The App frames mounted on each page, to tell whether another App's press could be the one. */
const mountedFrames = new WeakMap<Window, Set<HTMLIFrameElement>>();

function mountFrame(
  hostWindow: Window,
  frame: HTMLIFrameElement,
  signal: AbortSignal,
): Set<HTMLIFrameElement> {
  const frames = mountedFrames.get(hostWindow) ?? new Set();
  mountedFrames.set(hostWindow, frames);
  if (signal.aborted) return frames;
  frames.add(frame);
  signal.addEventListener(
    "abort",
    () => {
      frames.delete(frame);
    },
    { once: true },
  );
  return frames;
}

function saveGate(hostWindow: Window): SaveGate {
  const known = saveGates.get(hostWindow);
  if (known !== undefined) return known;
  const gate = { asking: false, quietUntil: Number.NEGATIVE_INFINITY };
  saveGates.set(hostWindow, gate);
  return gate;
}

function refused(
  reason: AppBrowserActionRefusal["reason"],
): AppBrowserActionRefusal {
  return { kind: "refused", reason };
}

function download(hostWindow: Window, file: AppFileSave, name: string): void {
  const blob = new Blob([new Uint8Array(file.bytes)], { type: file.mime });
  const url = URL.createObjectURL(blob);
  try {
    const link = hostWindow.document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
  } finally {
    // Keep the bytes alive until the browser handles the navigation task.
    hostWindow.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 0);
  }
}

/**
 * Save files for one mounted App frame. The press must be the App's own: the
 * browser's evidence decides where it exists. Without it, a press that may have
 * been the host's or another App's is settled by asking the person.
 */
export function createBrowserActionHandler(options: {
  frame: HTMLIFrameElement;
  hostWindow: Window;
  signal: AbortSignal;
  askToSave: AskToSave;
  /** The trusted host constructs the admitted single-file URL, never the App. */
  downloadFileUrl?: (path: string) => Promise<string | null>;
}): (
  file: AppFileSave | AppFileDownload,
  request?: number,
) => Promise<AppBrowserActionOutcome> {
  const { frame, hostWindow, signal, askToSave } = options;
  const proofs = createActivationProofs(frame, hostWindow, signal);
  const hostInput = createHostInput(hostWindow, signal);
  const frames = mountFrame(hostWindow, frame, signal);
  /** A press in another App's window also counts as the page's, so it can't vouch. */
  const othersMounted = () =>
    [...frames].some((other) => other !== frame && other.isConnected);
  const mounted = () => !signal.aborted && frame.isConnected;
  /** The browser gave no evidence: undefined means the save may go ahead. */
  const unproven = async (
    fileName: string,
  ): Promise<AppBrowserActionRefusal | undefined> => {
    if (!pageActive(hostWindow) || hostWindow.document.activeElement !== frame)
      return refused("no-user-gesture");
    if (!hostInput.recent() && !othersMounted()) return undefined;
    const gate = saveGate(hostWindow);
    if (gate.asking) return refused("busy");
    // The press on Cancel must not buy the App another question.
    if (hostWindow.performance.now() < gate.quietUntil)
      return refused("no-user-gesture");
    gate.asking = true;
    try {
      if (await askToSave({ appName: frame.title, fileName, signal }))
        return undefined;
      gate.quietUntil = hostWindow.performance.now() + activationMs;
      return refused("denied");
    } finally {
      gate.asking = false;
    }
  };
  let pending = false;
  return async (file, request) => {
    if (!mounted()) return refused("unavailable");
    if (
      file.kind === "saveFile" &&
      file.bytes.byteLength > APP_BROWSER_SAVE_MAX_BYTES
    )
      return refused("too-large");
    if (pending) return refused("busy");
    pending = true;
    try {
      const name =
        plainLine(
          file.kind === "saveFile"
            ? file.name
            : (file.path.split("/").at(-1) ?? ""),
        ) ?? "download";
      const pressed = await proofs.take(request);
      if (!mounted()) return refused("unavailable");
      if (pressed === false) return refused("no-user-gesture");
      const refusal = pressed === true ? undefined : await unproven(name);
      if (refusal !== undefined) return refusal;
      if (!mounted()) return refused("unavailable");
      if (file.kind === "downloadFile") {
        const address = await options.downloadFileUrl?.(file.path);
        if (!mounted()) return refused("unavailable");
        if (address === undefined || address === null)
          return refused("unavailable");
        const url = new URL(address, hostWindow.location.href);
        if (url.origin !== hostWindow.location.origin)
          return refused("invalid-request");
        const link = hostWindow.document.createElement("a");
        link.href = url.href;
        link.download = name;
        link.rel = "noreferrer";
        link.click();
      } else download(hostWindow, file, name);
      // The browser accepted a download; this does not attest a disk write.
      return { kind: "saved" };
    } catch (cause) {
      return refused(
        cause instanceof DOMException && cause.name === "NotAllowedError"
          ? "denied"
          : "unavailable",
      );
    } finally {
      pending = false;
    }
  };
}

/**
 * Admits one App's request to open desktop settings: only from a press in its
 * own focused frame, and not again for five seconds. Browser activation has no
 * consume API, so without the gap one press could open consent UI repeatedly.
 */
export function createDesktopSettingsGate(
  frame: DesktopSettingsFrame,
  hostWindow: DesktopPressWindow,
): () => void {
  let allowedAt = 0;
  return () => {
    if (
      Date.now() < allowedAt ||
      !pageActive(hostWindow) ||
      hostWindow.document.activeElement !== frame
    )
      throw new AppError(
        "Opening desktop settings needs a user gesture in this App",
        { code: "CAPABILITY_DENIED", retryable: false },
      );
    allowedAt = Date.now() + 5_000;
  };
}
