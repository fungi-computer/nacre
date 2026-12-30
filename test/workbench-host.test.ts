// @vitest-environment jsdom
import { setImmediate } from "node:timers/promises";
import { expect, it, vi } from "vitest";
import { WhistleAgentAuthority } from "@fungi.computer/whistle";
import { WorkbenchHost } from "../src/workbench-host.js";
import type {
  WorkbenchHostOptions,
  WorkbenchPreparedChild,
} from "../src/workbench-host-types.js";

/** Real child handle over an independently controlled host-resource lifetime. */
function childWorkbench(
  dispose: WorkbenchPreparedChild["dispose"],
  retryInstall?: (installationId: string) => Promise<void>,
  prepareChild?: WorkbenchHostOptions["prepareChild"],
  automaticReplacement?: true,
) {
  const unavailable = (): never => {
    throw new Error("This fixture does not offer account or platform services");
  };
  const report = vi.fn<WorkbenchHostOptions["reportAgentSessionSelection"]>();
  const workbench = new WorkbenchHost({
    hostWindow: window,
    resolveLaunch: (input) => ({ launch: input }),
    prepareChild:
      prepareChild ??
      (() =>
        Promise.resolve({
          commands: [],
          dispose,
          mount: () =>
            Promise.resolve({
              setVisibility: () => Promise.resolve(),
              reconfigure: () => Promise.resolve(),
              requestClose: () => Promise.resolve(true),
              requestBack: () => Promise.resolve(false),
              requestForward: () => Promise.resolve(false),
              activateNavigation: () => Promise.resolve(false),
              activateStatus: () => Promise.resolve(false),
              dispose: () => undefined,
            }),
        })),
    services: {
      automaticReplacement,
      team: unavailable,
      computers: unavailable,
      directory: unavailable,
      requestGill: unavailable,
      watchGillChanges: unavailable,
      memberAvatar: unavailable,
      suggestDesktopSettings: unavailable,
      dispose: unavailable,
    },
    platform: {
      destinations: unavailable,
      open: unavailable,
      takeAppOpenRequest: unavailable,
      controls: {
        retryInstall,
        parseSettings: unavailable,
        openSettings: unavailable,
        subscribeSettingsClosed: unavailable,
        subscribeChanges: unavailable,
        attachDesktopSettings: unavailable,
        requestAppAccess: unavailable,
      },
    },
    reportAgentSessionSelection: report,
    log: unavailable,
  });
  const mount = (
    events: Parameters<WorkbenchHost["mount"]>[2] = {
      onAgentSessionSelection: () => Promise.resolve(),
    },
    windowId = "one",
    signal = new AbortController().signal,
  ) =>
    workbench.mount(
      document.createElement("div"),
      {
        windowId,
        appId: "app",
        surfaceId: "surface",
        releaseId: "release",
        href: "/surface",
        openRequest: null,
      },
      events,
      signal,
    );
  return Object.assign(mount, { workbench, report });
}

it.each([undefined, true] as const)(
  "advertises automatic replacement only when the host services do (%s)",
  (support) => {
    const mount = childWorkbench(vi.fn(), undefined, undefined, support);
    expect(mount.workbench.automaticReplacement).toBe(support);
  },
);

it("keeps overlapping child disposal pending until the window identity is released", async () => {
  const cleanup = Promise.withResolvers<undefined>();
  const dispose = vi.fn(() => cleanup.promise);
  const mount = childWorkbench(dispose);
  const child = await mount();
  const first = child.dispose();
  let secondFinished = false;
  const second = child.dispose().then(() => {
    secondFinished = true;
  });
  await setImmediate();
  const finishedBeforeCleanup = secondFinished;
  cleanup.resolve(undefined);
  await Promise.all([first, second]);
  expect(finishedBeforeCleanup).toBe(false);
  expect(dispose).toHaveBeenCalledTimes(1);
  const replacement = await mount();
  await replacement.dispose();
});

it("keeps a failed child disposal observable to overlapping and later callers", async () => {
  const cleanup = Promise.withResolvers<undefined>();
  const cause = new Error("host cleanup failed");
  const dispose = vi.fn(() => cleanup.promise);
  const child = await childWorkbench(dispose)();
  const first = expect(child.dispose()).rejects.toBe(cause);
  const second = expect(child.dispose()).rejects.toBe(cause);
  cleanup.reject(cause);
  await Promise.all([first, second]);
  await expect(child.dispose()).rejects.toBe(cause);
  expect(dispose).toHaveBeenCalledTimes(1);
});

it("retries only through the host's offered installation control", async () => {
  const retry = vi
    .fn<(id: string) => Promise<void>>()
    .mockResolvedValue(undefined);
  const { workbench } = childWorkbench(() => Promise.resolve(), retry);
  await workbench.retryInstall("starter");
  expect(retry).toHaveBeenCalledExactlyOnceWith("starter");
  await expect(workbench.retryInstall("")).rejects.toThrow();
  expect(retry).toHaveBeenCalledTimes(1);
  await expect(
    childWorkbench(() => Promise.resolve()).workbench.retryInstall("starter"),
  ).rejects.toThrow("This host cannot retry App installations");
});

it("offers no Agent read: the host contract has no agent member", () => {
  const { workbench } = childWorkbench(() => Promise.resolve());
  expect("agent" in workbench).toBe(false);
  // @ts-expect-error The contract no longer names an Agent read.
  void workbench.agent;
});

it("withdraws Agent App opening as soon as window disposal begins, even while cleanup is pending", async () => {
  const cleanup = Promise.withResolvers<undefined>();
  const mount = childWorkbench(() => cleanup.promise);
  const open = vi.fn(() => Promise.resolve());
  const child = await mount({
    onAgentSessionSelection: () => Promise.resolve(),
    onAppOpen: open,
    onAppRole: () => Promise.resolve(null),
  });
  await mount.workbench.reportAgentSessionSelection("one", {
    agentId: "agent",
    sessionId: "session",
  });
  const commands = mount.report.mock.lastCall?.[2];
  if (commands === undefined)
    throw new Error("Mounted command graph was not reported");
  expect(
    await commands.execute(
      { namespace: "host-apps", id: "open" },
      { origin: "agent", arguments: { appId: "inkcap" } },
    ),
  ).toMatchObject({ status: "handled" });
  expect(open).toHaveBeenCalledOnce();
  open.mockClear();
  const closing = child.dispose();
  try {
    const result = await commands.execute(
      { namespace: "host-apps", id: "open" },
      { origin: "agent", arguments: { appId: "inkcap" } },
    );
    expect(result.status).not.toBe("handled");
    expect(open).not.toHaveBeenCalled();
  } finally {
    cleanup.resolve(undefined);
    await closing;
  }
});

it("Hub Agent sees only opening and its selected window, and cannot retain another selection", async () => {
  const invoked: string[] = [];
  const command = {
    id: "edit",
    title: "Edit",
    category: "App",
    projections: { agent: {} },
  };
  const mount = childWorkbench(
    () => Promise.resolve(),
    undefined,
    (launch) =>
      Promise.resolve({
        commands: [command],
        dispose: () => Promise.resolve(),
        mount: async (options) => {
          await options.commands.handlers.registerCommands({
            commands: [command],
            agentAuthority: new WhistleAgentAuthority(
              launch.windowId === "human" ? "human" : "automatic",
            ),
            invoke: () => {
              invoked.push(launch.windowId);
              return Promise.resolve(null);
            },
          });
          return {
            setVisibility: () => Promise.resolve(undefined),
            reconfigure: () => Promise.resolve(undefined),
            requestClose: () => Promise.resolve(true),
            requestBack: () => Promise.resolve(false),
            requestForward: () => Promise.resolve(false),
            activateNavigation: () => Promise.resolve(false),
            activateStatus: () => Promise.resolve(false),
            dispose: () => undefined,
          };
        },
      }),
  );
  const events = {
    onAgentSessionSelection: () => Promise.resolve(undefined),
    onAppOpen: () => Promise.resolve(undefined),
    onAppRole: () => Promise.resolve(null),
  };
  const children = await Promise.all([
    mount(events),
    mount(events, "other"),
    mount(events, "human"),
  ]);
  const select = async (id: string) => {
    await mount.workbench.reportAgentSessionSelection(id, {
      agentId: "agent",
      sessionId: "session",
    });
    const view = mount.report.mock.lastCall?.[2];
    if (view === undefined) throw new Error("Missing Hub Agent command view");
    return view;
  };
  try {
    const selected = await select("one");
    expect(selected.snapshot().agent.map((row) => row.command)).toEqual([
      { namespace: "host-apps", id: "open" },
      { namespace: "host-apps", id: "open-file" },
      { namespace: "one", id: "edit" },
    ]);
    expect(
      await selected.execute(
        { namespace: "other", id: "edit" },
        { origin: "agent" },
      ),
    ).toEqual({ status: "missing" });
    expect(
      await selected.execute(
        { namespace: "one", id: "edit" },
        { origin: "agent" },
      ),
    ).toMatchObject({ status: "handled" });
    const other = await select("other");
    expect(selected.snapshot().agent).toEqual([]);
    expect(
      await selected.execute(
        { namespace: "one", id: "edit" },
        { origin: "agent" },
      ),
    ).toEqual({ status: "missing" });
    expect(
      await other.execute(
        { namespace: "other", id: "edit" },
        { origin: "agent" },
      ),
    ).toMatchObject({ status: "handled" });
    const human = await select("human");
    expect(
      await human.execute(
        { namespace: "human", id: "edit" },
        { origin: "agent" },
      ),
    ).toMatchObject({
      status: "failed",
      error: { code: "human_confirmation_required" },
    });
    expect(invoked).toEqual(["one", "other"]);
  } finally {
    await Promise.all(children.map((child) => child.dispose()));
  }
});

it("says an Agent asked for what an App opens while its command runs", async () => {
  const command = {
    id: "show",
    title: "Show",
    category: "App",
    projections: { agent: {} },
  };
  const opened: string[] = [];
  let openAsApp = (): Promise<void> => Promise.reject(new Error("not mounted"));
  const mount = childWorkbench(
    () => Promise.resolve(),
    undefined,
    () =>
      Promise.resolve({
        commands: [command],
        dispose: () => Promise.resolve(),
        mount: async (options) => {
          // What the App's own code reaches, and its host marks as a person's.
          openAsApp = async () => {
            await options.events.onNavigation?.({
              computerId: "workspace",
              path: "/workspace/plan.md",
            });
            await options.events.onAppOpen?.({
              appId: "inkcap",
              intent: { kind: "navigate", params: [] },
              askedBy: "person",
            });
          };
          await options.commands.handlers.registerCommands({
            commands: [command],
            agentAuthority: new WhistleAgentAuthority("automatic"),
            invoke: async () => {
              await openAsApp();
              return null;
            },
          });
          return {
            setVisibility: () => Promise.resolve(undefined),
            reconfigure: () => Promise.resolve(undefined),
            requestClose: () => Promise.resolve(true),
            requestBack: () => Promise.resolve(false),
            requestForward: () => Promise.resolve(false),
            activateNavigation: () => Promise.resolve(false),
            activateStatus: () => Promise.resolve(false),
            dispose: () => undefined,
          };
        },
      }),
  );
  const child = await mount({
    onAgentSessionSelection: () => Promise.resolve(),
    onNavigation: (_, askedBy) => {
      opened.push(askedBy ?? "nobody");
      return Promise.resolve();
    },
    onAppOpen: (input) => {
      opened.push(input.askedBy);
      return Promise.resolve();
    },
    onAppRole: () => Promise.resolve(null),
  });
  try {
    await mount.workbench.reportAgentSessionSelection("one", {
      agentId: "agent",
      sessionId: "session",
    });
    await mount.report.mock.lastCall?.[2]?.execute(
      { namespace: "one", id: "show" },
      { origin: "agent" },
    );
    await openAsApp();
    expect(opened).toEqual(["agent", "agent", "person", "person"]);
  } finally {
    await child.dispose();
  }
});

it("releases a window identity when mounting is cancelled during the lazy opening import", async () => {
  const mount = childWorkbench(() => Promise.resolve());
  const events = {
    onAgentSessionSelection: () => Promise.resolve(),
    onAppOpen: () => Promise.resolve(),
    onAppRole: () => Promise.resolve(null),
  };
  const stop = new AbortController();
  const cancelled = mount(events, "cancelled", stop.signal);
  stop.abort(new Error("Window opening cancelled"));
  await expect(cancelled).rejects.toThrow("Window opening cancelled");
  const replacement = await mount(events, "cancelled");
  await replacement.dispose();
});

it("does not attach a selection waiting on imports to a replacement window", async () => {
  vi.resetModules();
  const mount = childWorkbench(() => Promise.resolve());
  const old = await mount();
  const pending = mount.workbench.reportAgentSessionSelection("one", {
    agentId: "agent",
    sessionId: "session",
  });
  await old.dispose();
  const replacement = await mount();
  try {
    await pending;
    expect(mount.report).not.toHaveBeenCalled();
  } finally {
    await replacement.dispose();
    vi.resetModules();
  }
});
