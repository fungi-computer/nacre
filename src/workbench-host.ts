import type { FileNavigationInput } from "@fungi.computer/agar";
import type { AttributedAppOpen } from "@fungi.computer/agar/apps";
import type { WorkbenchAgentCommands } from "./workbench-agent-commands.js";
import type { AppOpenController } from "@fungi.computer/agar/host";
import type {
  TeamWorkbenchHostHandle,
  TeamWorkbenchChildEvents,
} from "./workbench-contract.js";
import * as Schema from "effect/Schema";
import { AppError } from "@fungi.computer/agar/errors";
import { parseStatusAction as parseAppStatusAction } from "@fungi.computer/agar/status-data";
import type {
  AgentSessionSelection,
  AppNavigationActivation,
  AppStatusAction,
} from "@fungi.computer/agar";
import type { AppOpenInput } from "@fungi.computer/agar/apps";
import type { WhistleJsonValue } from "@fungi.computer/whistle";
import { parseJsonValue } from "@fungi.computer/whistle/wire";
import {
  desktopSettingsHandlerSchema,
  type WorkbenchDesktopSettings,
  type WorkbenchDesktopRegistration,
  type WorkbenchChildHandle,
  type WorkbenchChildLaunch,
  type WorkbenchCommandInvocation,
  type WorkbenchPlatformDestination,
} from "./workbench-model.js";
import type {
  AppSurfaceCommandHost,
  AppSurfaceCommandMount,
} from "./command-host.js";
import type {
  WorkbenchHostOptions,
  WorkbenchPreparedChild,
  WorkbenchChildSurface,
  WorkbenchWarningEvent,
  WorkbenchWarningFields,
  WorkbenchResolvedChild,
} from "./workbench-host-types.js";

/** A dashboard may keep this many child Apps mounted at once. */
const maxChildren = 32;
const nonBlank = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1)),
  Schema.check(Schema.isMaxLength(2_048)),
);
const visibilitySchema = Schema.Literals(["hidden", "visible"]);
// A dashboard presents a child's commands to people; it never acts as the
// child's Agent.
const commandInvocationSchema = Schema.Struct({
  commandId: nonBlank,
  origin: Schema.Literals([
    "keyboard",
    "palette",
    "menu",
    "browser",
    "programmatic",
    "slash",
    "terminal",
  ]),
});

/** The registered command invoker of one mounted child, once it registers. */
type ChildCommands = {
  invoke:
    | Parameters<
        AppSurfaceCommandMount["handlers"]["registerCommands"]
      >[0]["invoke"]
    | undefined;
};

/**
 * Forward a child's Release-validated commands and reserved chords to the
 * dashboard that presents them. Validation stays here, against the child's
 * own Release declaration, so the dashboard can never widen them.
 */
function forwardCommands(
  log: (event: WorkbenchWarningEvent, fields: WorkbenchWarningFields) => void,
  validated: AppSurfaceCommandMount,
  events: TeamWorkbenchChildEvents,
  current: ChildCommands,
): AppSurfaceCommandMount {
  const present = (
    commands: Parameters<
      AppSurfaceCommandMount["handlers"]["registerCommands"]
    >[0]["commands"],
  ): Promise<void> => events.onCommands?.(commands) ?? Promise.resolve();
  const handlers: AppSurfaceCommandMount["handlers"] = {
    registerCommands: async (input) => {
      const contribution = await validated.handlers.registerCommands(input);
      current.invoke = input.invoke;
      await present(input.commands);
      return {
        update: (commands) => {
          contribution.update(commands);
          void present(commands).catch((cause: unknown) => {
            log("team_workbench_commands_failed", {
              stage: "update",
              cause,
            });
          });
        },
        dispose: () => {
          contribution.dispose();
          if (current.invoke === input.invoke) current.invoke = undefined;
          void present([]).catch((cause: unknown) => {
            log("team_workbench_commands_failed", {
              stage: "dispose",
              cause,
            });
          });
        },
      };
    },
    invokeReservedChord: async (input) => {
      if (events.onReservedChord === undefined)
        throw new Error("App reserved chord is unavailable");
      await events.onReservedChord(input);
    },
  };
  return Object.freeze({
    agentCommands: validated.agentCommands,
    handlers: Object.freeze(handlers),
    dispose: validated.dispose,
  });
}

/**
 * An App window's Agent commands and what it asks its host to open, joined: an
 * App or file opened while an Agent runs one of its commands is the Agent's
 * doing, not the person's. A person's open during such a run counts as the
 * Agent's too, which only leaves it behind the floating windows.
 */
function attributeAgentRuns(
  mount: AppSurfaceCommandMount,
  events: TeamWorkbenchChildEvents,
) {
  let running = 0;
  const { onAppOpen, onNavigation } = events;
  const commands = Object.freeze({
    ...mount,
    agentCommands: Object.freeze({
      snapshot: () => mount.agentCommands.snapshot(),
      execute: async (
        ...request: Parameters<typeof mount.agentCommands.execute>
      ) => {
        running += 1;
        try {
          return await mount.agentCommands.execute(...request);
        } finally {
          running -= 1;
        }
      },
    }),
  });
  const attributed: TeamWorkbenchChildEvents = {
    ...events,
    ...(onAppOpen && {
      onAppOpen: (input: AttributedAppOpen) =>
        onAppOpen(running > 0 ? { ...input, askedBy: "agent" } : input),
    }),
    ...(onNavigation && {
      onNavigation: (input: FileNavigationInput) =>
        onNavigation(input, running > 0 ? "agent" : "person"),
    }),
  };
  return { commands, events: attributed };
}

/**
 * One mounted child App, proxying to its real host-owned mount. The shell
 * holds this bounded handle; the host's lease machinery stays behind it.
 */
class MountedChildHandle implements WorkbenchChildHandle {
  #disposed = false;
  #disposal: Promise<void> | undefined;

  constructor(
    private readonly surface: WorkbenchChildSurface,
    private readonly commands: ChildCommands,
    private readonly reconfigureCurrent: (
      launch: WorkbenchChildLaunch,
    ) => Promise<void>,
    private readonly release: () => Promise<void>,
    private readonly resolveLaunch: (
      launch: WorkbenchChildLaunch,
    ) => Pick<WorkbenchResolvedChild, "launch">,
  ) {}

  async setVisibility(visibility: "hidden" | "visible"): Promise<void> {
    if (this.#disposed) return;
    await this.surface.setVisibility(
      Schema.decodeUnknownSync(visibilitySchema)(visibility),
    );
  }

  async reconfigure(launch: WorkbenchChildLaunch): Promise<void> {
    if (this.#disposed) return;
    await this.reconfigureCurrent(launch);
  }

  async requestClose(
    replacement?: WorkbenchChildLaunch,
    mode?: "automatic",
  ): Promise<boolean> {
    if (this.#disposed) return true;
    return this.surface.requestClose(
      replacement === undefined
        ? undefined
        : this.resolveLaunch(replacement).launch,
      mode,
    );
  }

  async requestBack(): Promise<boolean> {
    if (this.#disposed) return false;
    return this.surface.requestBack();
  }

  async requestForward(): Promise<boolean> {
    if (this.#disposed) return false;
    return this.surface.requestForward();
  }

  async activateStatus(action: AppStatusAction): Promise<boolean> {
    if (this.#disposed) return false;
    // The shell relays the person's click; parse it at the host's edge.
    return this.surface.activateStatus(parseAppStatusAction(action));
  }

  async activateNavigation(
    activation: AppNavigationActivation,
  ): Promise<boolean> {
    if (this.#disposed) return false;
    return this.surface.activateNavigation(activation);
  }

  async invokeCommand(commandId: string, input: WorkbenchCommandInvocation) {
    const invoke = this.commands.invoke;
    if (this.#disposed || invoke === undefined)
      throw new AppError("That App command is unavailable", {
        code: "CAPABILITY_DENIED",
        retryable: false,
      });
    const parsed = Schema.decodeUnknownSync(commandInvocationSchema)({
      commandId,
      origin: input.origin,
    });
    return invoke(
      parsed.commandId,
      input.arguments === undefined
        ? { origin: parsed.origin }
        : { arguments: parseJsonValue(input.arguments), origin: parsed.origin },
    );
  }

  dispose(): Promise<void> {
    this.#disposed = true;
    // Share the barrier before release can call back into the handle.
    return (this.#disposal ??= Promise.resolve().then(() => this.release()));
  }

  [Symbol.dispose](): void {
    void this.dispose();
  }
}

class DesktopSettingsRegistration implements WorkbenchDesktopRegistration {
  constructor(private readonly detach: () => void) {}
  close(): Promise<void> {
    this.detach();
    return Promise.resolve();
  }
  [Symbol.dispose](): void {
    this.detach();
  }
}

/**
 * Child-window, command and callback lifetime for the trusted shell the host
 * composes into its own document. Each child mounts inside the window slot
 * the shell hands it, so the browser moves, clips and stacks it with that
 * window; the host never positions a child itself.
 */
export class WorkbenchHost implements TeamWorkbenchHostHandle {
  /** The host’s subscribed setup facts, shared with the shell and hosted Apps. */
  get setup() {
    return this.#options.platform.controls.setup;
  }
  readonly #hostWindow: Window;
  readonly #options: WorkbenchHostOptions;
  #commands: AppSurfaceCommandHost | undefined;
  readonly #agentCommands = new Map<
    string,
    AppSurfaceCommandMount["agentCommands"]
  >();
  #agentSelection: object | undefined;
  #agentHost: WorkbenchAgentCommands | undefined;
  #agentHostReady: Promise<WorkbenchAgentCommands> | undefined;
  #disposed = false;
  readonly #appOpens = new Map<
    string,
    Readonly<{ host: AppOpenController; lifetime: AbortController }>
  >();
  readonly #children = new Set<string>();
  readonly #releases: (() => void)[] = [];
  #desktopSettingsClose: (() => void) | undefined;
  #settingsClose: Promise<void> | undefined;
  #finishSettings: (() => void) | undefined;

  constructor(options: WorkbenchHostOptions) {
    this.#hostWindow = options.hostWindow;
    this.#options = options;
  }

  #prepareAgentCommands(): Promise<WorkbenchAgentCommands> {
    return (this.#agentHostReady ??=
      import("./workbench-agent-commands.js").then(
        ({ WorkbenchAgentCommands }) => {
          const host = new WorkbenchAgentCommands((id) => {
            const commands = this.#agentCommands.get(id);
            return commands === undefined
              ? undefined
              : { commands, apps: this.#appOpens.get(id)?.host };
          }, this.#options.reportAgentSessionSelection);
          if (this.#disposed) host.dispose();
          else this.#agentHost = host;
          return host;
        },
      ));
  }

  team(): ReturnType<TeamWorkbenchHostHandle["team"]> {
    return this.#options.services.team();
  }
  computers(
    input: Parameters<TeamWorkbenchHostHandle["computers"]>[0],
  ): ReturnType<TeamWorkbenchHostHandle["computers"]> {
    return this.#options.services.computers(input);
  }
  directory(): ReturnType<TeamWorkbenchHostHandle["directory"]> {
    return this.#options.services.directory();
  }
  get forkApp(): TeamWorkbenchHostHandle["forkApp"] {
    return this.#options.services.forkApp?.bind(this.#options.services);
  }
  get forkableApps(): TeamWorkbenchHostHandle["forkableApps"] {
    return this.#options.services.forkableApps?.bind(this.#options.services);
  }
  get agents(): TeamWorkbenchHostHandle["agents"] {
    return this.#options.services.agents?.bind(this.#options.services);
  }

  get reportWindowRecovery() {
    return this.#options.services.reportWindowRecovery;
  }

  get automaticReplacement() {
    return this.#options.services.automaticReplacement;
  }

  get prepareReplacement(): TeamWorkbenchHostHandle["prepareReplacement"] {
    const prepare = this.#options.services.prepareReplacement?.bind(
      this.#options.services,
    );
    if (!prepare) return undefined;
    return (launch) => prepare(this.#options.resolveLaunch(launch).launch);
  }

  get watchShellRefusals(): TeamWorkbenchHostHandle["watchShellRefusals"] {
    return this.#options.services.watchShellRefusals?.bind(
      this.#options.services,
    );
  }

  get watchAgentWork(): TeamWorkbenchHostHandle["watchAgentWork"] {
    const { services, log } = this.#options;
    if (!services.watchAgentWork) return undefined;
    return (onChange) => {
      const stop = services.watchAgentWork?.((sessions) => {
        void onChange(sessions).catch((cause: unknown) => {
          log("team_workbench_agent_work_notification_failed", { cause });
        });
      });
      if (stop) this.#releases.push(stop);
      return Promise.resolve({
        close: () => {
          const held = stop ? this.#releases.indexOf(stop) : -1;
          if (held !== -1) {
            this.#releases.splice(held, 1);
            stop?.();
          }
          return Promise.resolve();
        },
      });
    };
  }

  get readGillMedia(): TeamWorkbenchHostHandle["readGillMedia"] {
    return this.#options.services.readGillMedia?.bind(this.#options.services);
  }
  get teamCredit(): TeamWorkbenchHostHandle["teamCredit"] {
    return this.#options.services.teamCredit?.bind(this.#options.services);
  }
  get watchTeamCredit(): TeamWorkbenchHostHandle["watchTeamCredit"] {
    return this.#options.services.watchTeamCredit?.bind(this.#options.services);
  }
  requestGill(
    input: Parameters<TeamWorkbenchHostHandle["requestGill"]>[0],
  ): ReturnType<TeamWorkbenchHostHandle["requestGill"]> {
    return this.#options.services.requestGill(input);
  }
  watchGillChanges(
    ...input: Parameters<TeamWorkbenchHostHandle["watchGillChanges"]>
  ): ReturnType<TeamWorkbenchHostHandle["watchGillChanges"]> {
    return this.#options.services.watchGillChanges(...input);
  }

  async platformDestinations(): Promise<
    readonly WorkbenchPlatformDestination[]
  > {
    return (await this.#options.platform.destinations()).map(
      ({ id, label }) => ({ id, label }),
    );
  }

  get platformDestinationGroups(): TeamWorkbenchHostHandle["platformDestinationGroups"] {
    return this.#options.platform.destinationGroups;
  }

  async openPlatformDestination(id: string): Promise<void> {
    const parsed = Schema.decodeUnknownSync(nonBlank)(id);
    const { platform } = this.#options;
    const groups = (await platform.destinationGroups?.()) ?? [];
    const offered = [
      ...(await platform.destinations()),
      ...groups.flatMap(({ destinations }) => destinations),
    ];
    if (!offered.some((destination) => destination.id === parsed))
      throw new AppError("That destination is unavailable", {
        code: "INVALID_ARGUMENT",
        retryable: false,
      });
    platform.open(parsed);
  }

  /** Describe the actual controls without offering unsupported Settings. */
  settingsSections(): Promise<readonly string[] | null> {
    const controls = this.#options.platform.controls;
    return Promise.resolve(controls.sections?.slice() ?? null);
  }

  async retryInstall(installationId: string): Promise<void> {
    const retry = this.#options.platform.controls.retryInstall;
    if (retry === undefined)
      throw new AppError("This host cannot retry App installations", {
        code: "CAPABILITY_DENIED",
        retryable: false,
      });
    await retry(Schema.decodeUnknownSync(nonBlank)(installationId));
  }

  takeAppOpenRequest(): Promise<AppOpenInput | null> {
    return Promise.resolve(this.#options.platform.takeAppOpenRequest());
  }

  registerDesktopSettings(
    handler: unknown,
  ): Promise<WorkbenchDesktopRegistration> {
    return Promise.resolve().then(() => {
      let parsed: WorkbenchDesktopSettings;
      try {
        parsed = desktopSettingsHandlerSchema.parse(handler);
      } catch (cause) {
        throw new AppError("Desktop settings registration is invalid", {
          code: "INVALID_ARGUMENT",
          retryable: false,
          cause,
        });
      }
      this.#desktopSettingsClose?.();
      const detach =
        this.#options.platform.controls.attachDesktopSettings(parsed);
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        detach();
        if (this.#desktopSettingsClose === close)
          this.#desktopSettingsClose = undefined;
      };
      this.#desktopSettingsClose = close;
      return new DesktopSettingsRegistration(close);
    });
  }

  async openSettings(location: WhistleJsonValue): Promise<void> {
    const parsed = this.#options.platform.controls.parseSettings(location);
    const controls = this.#options.platform.controls;
    if (this.#settingsClose !== undefined) {
      const closed = this.#settingsClose;
      controls.openSettings(parsed, { restoreFocus: false });
      return closed;
    }
    const closed = new Promise<void>((resolve) => {
      const unsubscribe = controls.subscribeSettingsClosed(() =>
        this.#finishSettings?.(),
      );
      this.#finishSettings = () => {
        unsubscribe();
        this.#settingsClose = undefined;
        this.#finishSettings = undefined;
        resolve();
      };
    });
    this.#settingsClose = closed;
    // The shell restores its own invoker once Settings close; returning
    // focus here would race that restoration.
    controls.openSettings(parsed, { restoreFocus: false });
    return closed;
  }

  memberAvatar(): ReturnType<TeamWorkbenchHostHandle["memberAvatar"]> {
    return this.#options.services.memberAvatar();
  }

  watchSettingsChanges(onChanged: () => Promise<void>): Promise<void> {
    const unsubscribe = this.#options.platform.controls.subscribeChanges(() => {
      void onChanged().catch((cause: unknown) => {
        this.#options.log("team_workbench_settings_notification_failed", {
          cause,
        });
      });
    });
    this.#releases.push(unsubscribe);
    return Promise.resolve();
  }

  /** The shell unmounted: stop notifying its callbacks. */
  [Symbol.dispose](): void {
    this.#disposed = true;
    this.#commands?.dispose();
    this.#agentHost?.dispose();
    for (const { lifetime } of this.#appOpens.values())
      lifetime.abort(new DOMException("Workbench closed", "AbortError"));
    this.#appOpens.clear();
    this.#agentSelection = undefined;
    this.#agentCommands.clear();
    this.#finishSettings?.();
    this.#desktopSettingsClose?.();
    this.#options.services.dispose();
    for (const release of this.#releases.splice(0)) release();
  }

  async mount(
    container: HTMLElement,
    input: WorkbenchChildLaunch,
    events: TeamWorkbenchChildEvents,
    signal: AbortSignal,
  ): Promise<WorkbenchChildHandle> {
    const request = this.#options.resolveLaunch(input);
    const mountId = request.launch.windowId;
    if (this.#children.has(mountId))
      throw new AppError("That App window is already open", {
        code: "INVALID_ARGUMENT",
        retryable: false,
      });
    if (this.#children.size >= maxChildren)
      throw new AppError("Too many Apps are open", {
        code: "INVALID_ARGUMENT",
        retryable: false,
      });
    this.#children.add(mountId);
    let prepared: WorkbenchPreparedChild | undefined;
    let commandMount: AppSurfaceCommandMount | undefined;
    const childCommands: ChildCommands = { invoke: undefined };
    const release = async () => {
      this.#appOpens
        .get(mountId)
        ?.lifetime.abort(new DOMException("App window closed", "AbortError"));
      this.#appOpens.delete(mountId);
      this.#agentCommands.delete(mountId);
      this.#agentHost?.remove(mountId);
      try {
        commandMount?.dispose();
        if (prepared) await prepared.dispose();
      } finally {
        this.#children.delete(mountId);
      }
    };
    try {
      signal.throwIfAborted();
      if (events.onAppOpen !== undefined && events.onAppRole !== undefined) {
        const { AppOpenController } = await import("@fungi.computer/agar/host");
        signal.throwIfAborted();
        if (this.#disposed)
          throw new DOMException("Workbench closed", "AbortError");
        const lifetime = new AbortController();
        this.#appOpens.set(mountId, {
          lifetime,
          host: new AppOpenController(
            { open: events.onAppOpen, role: events.onAppRole },
            { signal: AbortSignal.any([signal, lifetime.signal]) },
          ),
        });
      }
      prepared = await this.#options.prepareChild(request.launch, signal, () =>
        events.onDeliveryPending?.(),
      );
      signal.throwIfAborted();
      const { createAppSurfaceCommandHost } = await import("./command-host.js");
      signal.throwIfAborted();
      if (this.#disposed)
        throw new DOMException("Workbench closed", "AbortError");
      const commands = (this.#commands ??= createAppSurfaceCommandHost());
      const attributed = attributeAgentRuns(
        forwardCommands(
          this.#options.log,
          commands.mount(mountId, prepared.commands),
          events,
          childCommands,
        ),
        events,
      );
      commandMount = attributed.commands;
      this.#agentCommands.set(mountId, commandMount.agentCommands);
      const surface = await prepared.mount({
        container,
        hostWindow: this.#hostWindow,
        ...(request.title === undefined ? undefined : { title: request.title }),
        commands: commandMount,
        events: attributed.events,
        onDesktopSettings: (surfaceId) =>
          this.#options.services.suggestDesktopSettings(surfaceId),
        setup: this.#options.platform.controls.setup,
        onPermissionRequest: (permission, context) =>
          this.#options.platform.controls.requestAppAccess(
            {
              surfaceId: request.launch.surfaceId,
              title: request.title ?? request.launch.appId,
              computerId: context.computerId,
            },
            permission,
          ),
      });
      const reconfigureCurrent = async (
        next: WorkbenchChildLaunch,
      ): Promise<void> => {
        const nextRequest = this.#options.resolveLaunch(next);
        if (
          nextRequest.launch.appId !== request.launch.appId ||
          nextRequest.launch.releaseId !== request.launch.releaseId ||
          nextRequest.launch.surfaceId !== request.launch.surfaceId
        )
          throw new Error("App identity cannot change during reconfiguration");
        await surface.reconfigure(nextRequest.launch);
      };
      return new MountedChildHandle(
        surface,
        childCommands,
        reconfigureCurrent,
        async () => {
          try {
            surface.dispose();
          } finally {
            await release();
          }
        },
        (next) => this.#options.resolveLaunch(next),
      );
    } catch (error) {
      await release();
      throw error;
    }
  }

  async reportAgentSessionSelection(
    windowId: string,
    selection: AgentSessionSelection | null,
  ): Promise<void> {
    const parsed = Schema.decodeUnknownSync(nonBlank)(windowId);
    if (!this.#children.has(parsed)) return Promise.resolve();
    if (this.#agentHost !== undefined) {
      this.#agentHost.select(parsed, selection);
      return;
    }
    const commands = this.#agentCommands.get(parsed);
    const token = {};
    this.#agentSelection = token;
    const host = await this.#prepareAgentCommands();
    if (
      this.#agentSelection !== token ||
      this.#disposed ||
      !this.#children.has(parsed) ||
      commands === undefined ||
      this.#agentCommands.get(parsed) !== commands
    )
      return;
    host.select(parsed, selection);
    return Promise.resolve();
  }
}
