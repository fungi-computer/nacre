import type {
  TeamWorkbenchChildEvents,
  TeamWorkbenchHostHandle,
} from "./workbench-contract.js";
import type {
  AgentSessionSelection,
  AppPermissionOutcome,
  AppPermissionRequest,
  AppSetup,
  SetupNeed,
  SetupOutcome,
} from "@fungi.computer/agar";
import type { WhistleJsonValue, WhistleRuntime } from "@fungi.computer/whistle";
import type {
  AppCommandDeclaration,
  AppSurfaceCommandMount,
} from "./command-host.js";
import type {
  WorkbenchChildHandle,
  WorkbenchChildLaunch,
  WorkbenchDesktopSettings,
  WorkbenchPlatformDestination,
  WorkbenchPlatformDestinationGroup,
} from "./workbench-model.js";

/** A launch checked against the embedding host's own installation authority. */
export type WorkbenchResolvedChild = Readonly<{
  /** The launch, without its title. */
  launch: Omit<WorkbenchChildLaunch, "title">;
  /** The title the host chose for the window. */
  title?: string;
}>;

/** The host's real mounted App; selection and lease replacement stay with it. */
export type WorkbenchChildSurface = Pick<
  WorkbenchChildHandle,
  | "setVisibility"
  | "requestBack"
  | "requestForward"
  | "activateStatus"
  | "activateNavigation"
> & {
  /** Ask whether the child permits its window to close or to be replaced. */
  requestClose(
    replacement?: WorkbenchResolvedChild["launch"],
    mode?: "automatic",
  ): Promise<boolean>;
  /** Release the mounted child or host-owned observations. */
  dispose(): void;
  /** Replace the host-admitted selection while retaining the child document. */
  reconfigure(launch: WorkbenchResolvedChild["launch"]): Promise<void>;
};

/**
 * What the embedding host knows about its own setup (models, media, git,
 * terminal), published to every App and kept live. A host with no such
 * knowledge offers no port, and Apps treat that as `unknown`.
 */
export type WorkbenchSetupPort = Readonly<{
  /** The current facts. */
  read(): Promise<AppSetup>;
  /** Hear when the facts may have changed; returns the unsubscribe action. */
  subscribe(listener: () => void): () => void;
  /** Take the person to the host's setup surface for one need. */
  open(need: SetupNeed): Promise<SetupOutcome>;
}>;

/** Inputs shared child-window mechanics supply to the host's admitted mount. */
export type WorkbenchChildMountOptions = Readonly<{
  /** The element the child is mounted in. */
  container: HTMLElement;
  /** The browser window that hosts the child. */
  hostWindow: Window;
  /** The title shown for the window. */
  title?: string;
  /** Where the child sends its events. */
  events: TeamWorkbenchChildEvents;
  /** Where the child's commands are mounted. */
  commands: AppSurfaceCommandMount;
  /** Suggest the child's admitted surface in host-rendered Settings. */
  onDesktopSettings: (surfaceId: string) => Promise<void>;
  /** The host's setup facts and setup surface, when it has them. */
  setup?: WorkbenchSetupPort | undefined;
  /** Ask the host to obtain the person's approval for the child. */
  onPermissionRequest: (
    input: AppPermissionRequest,
    context: Pick<
      Parameters<WorkbenchHostControls["requestAppAccess"]>[0],
      "computerId"
    >,
  ) => Promise<AppPermissionOutcome>;
}>;

/** Host-owned admission and lifetime of one prepared child. */
export type WorkbenchPreparedChild = Readonly<{
  /** The commands the child's Release declares. */
  commands: readonly AppCommandDeclaration[];
  /** Connect the prepared App using the shared window callbacks and commands. */
  mount(options: WorkbenchChildMountOptions): Promise<WorkbenchChildSurface>;
  /** Release preparation and lease resources, including a failed mount. */
  dispose(): Promise<void>;
}>;

/** Host services retain their own Team, account, Gill and consent authority. */
export type WorkbenchHostServices = Pick<
  TeamWorkbenchHostHandle,
  | "team"
  | "computers"
  | "directory"
  | "forkApp"
  | "forkableApps"
  | "requestGill"
  | "readGillMedia"
  | "watchGillChanges"
  | "memberAvatar"
  | "teamCredit"
  | "watchTeamCredit"
  | "agents"
  | "watchShellRefusals"
  | "prepareReplacement"
  | "reportWindowRecovery"
  | "automaticReplacement"
> &
  Readonly<{
    /** Offer host-owned desktop Settings for this currently admitted surface. */
    suggestDesktopSettings(surfaceId: string): Promise<void>;
    /** Follow the run state of the person's conversations until stopped. */
    watchAgentWork?(onChange: (sessions: WhistleJsonValue) => void): () => void;
    /** Release the mounted child or host-owned observations. */
    dispose(): void;
  }>;

/** Controls offered by the real embedding host, never grants lent by the App. */
export type WorkbenchHostControls = Readonly<{
  /** Implemented Settings categories; omission means the retained unrestricted controls. */
  sections?: readonly string[] | undefined;
  /** Validate a location against the Settings this host actually offers. */
  parseSettings(location: WhistleJsonValue): WhistleJsonValue;
  /** Open validated host-rendered Settings without racing dashboard focus. */
  openSettings(
    location: WhistleJsonValue,
    options: Readonly<{ restoreFocus: boolean }>,
  ): void;
  /** Notify when the host dialog has closed; return its unsubscribe action. */
  subscribeSettingsClosed(listener: () => void): () => void;
  /** Observe host Settings changes until the returned unsubscribe is called. */
  subscribeChanges(listener: () => void): () => void;
  /** Attach the dashboard arranger; return the host registration cleanup. */
  attachDesktopSettings(handler: WorkbenchDesktopSettings): () => void;
  /** Retry one failed starter installation on a trial host. */
  retryInstall?: ((installationId: string) => Promise<void>) | undefined;
  /** Setup facts this host publishes to its Apps; omitted when it has none. */
  setup?: WorkbenchSetupPort | undefined;
  /** Ask the person for the child's own access, never through the dashboard. */
  requestAppAccess(
    target: Readonly<{
      surfaceId: string;
      title: string;
      /** Current host-admitted window Computer, never an App request field. */
      computerId: string | null;
    }>,
    input: AppPermissionRequest,
  ): Promise<AppPermissionOutcome>;
}>;

/** Retained host warning identifiers; adapters own their diagnostic sink. */
export type WorkbenchWarningEvent =
  | "team_workbench_commands_failed"
  | "team_workbench_agent_work_notification_failed"
  | "team_workbench_settings_notification_failed"
  | "team_workbench_focus_notification_failed";
/** Fields of a retained child/settings notification failure. */
export type WorkbenchWarningFields =
  | Readonly<{
      /** What went wrong. */
      cause: unknown;
    }>
  | Readonly<{
      /** Whether the failure came while updating or while disposing. */
      stage: "update" | "dispose";
      /** What went wrong. */
      cause: unknown;
    }>;

/** One workbench's child mechanics over host-owned admission and services. */
export type WorkbenchHostOptions = Readonly<{
  /** The browser window that hosts the workbench. */
  hostWindow: Window;
  /** Check identity and launch address against this host's installation scope. */
  resolveLaunch(input: WorkbenchChildLaunch): WorkbenchResolvedChild;
  /** Prepare the child using its own current grants and lease owner. */
  prepareChild(
    launch: WorkbenchResolvedChild["launch"],
    signal: AbortSignal,
    onDeliveryPending: () => void,
  ): Promise<WorkbenchPreparedChild>;
  /** The host's Team, account and Gill services. */
  services: WorkbenchHostServices;
  /** Report a mounted child's explicit selection to the embedding host. */
  reportAgentSessionSelection(
    windowId: string,
    selection: AgentSessionSelection | null,
    commands: Pick<WhistleRuntime, "snapshot" | "execute">,
  ): void;
  /** What the embedding host offers beyond App windows. */
  platform: Readonly<{
    /** The host's Settings controls. */
    controls: WorkbenchHostControls;
    /** List only destinations the host currently implements. */
    destinations(): Promise<readonly WorkbenchPlatformDestination[]>;
    /** Further destinations under headings, when the host has any. */
    destinationGroups?:
      (() => Promise<readonly WorkbenchPlatformDestinationGroup[]>) | undefined;
    /** Follow a destination that the shared host verified was offered. */
    open(id: string): void;
    /** Take the pending App-open handoff, if there is one. */
    takeAppOpenRequest: TeamWorkbenchHostHandle["takeAppOpenRequest"];
  }>;
  /** Surface retained callback failures through the host's diagnostic sink. */
  log(event: WorkbenchWarningEvent, fields: WorkbenchWarningFields): void;
}>;
