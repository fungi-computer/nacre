import type { AppForkPort } from "@fungi.computer/agar/apps/fork";
import type { WorkbenchSetupPort } from "./workbench-host-types.js";
import type { AgentSessionSelection } from "@fungi.computer/agar";
import type { GillReply } from "@fungi.computer/gills";
import type { AppOpenInput } from "@fungi.computer/agar/apps";
import type { WhistleJsonValue } from "@fungi.computer/whistle";
import type {
  WorkbenchChildEvents,
  WorkbenchChildHandle,
  WorkbenchChildLaunch,
  WorkbenchGillMediaRequest,
  WorkbenchGillRequest,
  WorkbenchGillWatch,
  WorkbenchPlatformDestination,
  WorkbenchPlatformDestinationGroup,
  WorkbenchDesktopSettings,
  WorkbenchDesktopRegistration,
} from "./workbench-model.js";

/** Team dashboards additionally relay the selected Agent Session to the Hub. */
export type TeamWorkbenchChildEvents = WorkbenchChildEvents &
  Readonly<{
    /** Report shell-owned preparation waiting for delivery, before mounting. */
    onDeliveryPending?: () => void;
    /** Relay a child's explicit Agent Session selection to its host. */
    onAgentSessionSelection: (
      selection: AgentSessionSelection | null,
    ) => Promise<void>;
  }>;

/**
 * Team/Computer/App-directory reads and child-App hosting for the trusted
 * shell. The host composes the shell into its own top-level document, so the
 * shell runs with the host's escalated permissions; each child App still runs
 * in its own sandboxed frame with its own separately resolved approvals.
 */
export type TeamWorkbenchHostHandle = {
  /** This host preserves automatic close consultations all the way to the App. */
  readonly automaticReplacement?: true | undefined;
  /** Host-owned setup facts: the Team’s conversational completion and, when the final step was refused, why. */
  readonly setup: WorkbenchSetupPort | undefined;
  /** The authenticated Team hosting this dashboard; the caller parses it. */
  team(): Promise<WhistleJsonValue>;
  /** A page of the Team's Computer inventory; the caller parses it. */
  computers(
    input: Readonly<{ limit: number; offset: number }>,
  ): Promise<WhistleJsonValue>;
  /** The Team's effective App directory and role choices; the caller parses it. */
  directory(): Promise<WhistleJsonValue>;
  /** Invoke a declared Gill of an admitted App in this Team. No caller-provided resource data. */
  requestGill(input: WorkbenchGillRequest): Promise<GillReply>;
  /**
   * The bytes of one row picture, read under the named App's own file grant.
   * Absent when the host predates row pictures; the shell then shows glyphs.
   */
  readGillMedia?:
    | ((
        input: WorkbenchGillMediaRequest,
        signal: AbortSignal,
      ) => Promise<Blob | null>)
    | undefined;
  /**
   * The Team's remaining credit; the caller parses it. Null for a member who may
   * not see Billing. Absent on a host without credit, such as Oyster.
   */
  teamCredit?:
    | ((input?: { readsApprovalQuote: true }) => Promise<WhistleJsonValue>)
    | undefined;
  /** Credit or the open-card preview changed: discard the preview and read again. */
  watchTeamCredit?: ((onChanged: () => void) => () => void) | undefined;
  /** Observe resource changes; only the host owns the authenticated stream. Close while covered. */
  watchGillChanges(
    input: WorkbenchGillRequest,
    onChanged: () => Promise<void>,
  ): Promise<WorkbenchGillWatch>;
  /**
   * Resolve, authorize and mount one child App inside `container`, the
   * shell's own slot in that App's window. The host never moves the child:
   * the shell keeps `container` attached and moves its window instead.
   */
  mount(
    container: HTMLElement,
    input: WorkbenchChildLaunch,
    events: TeamWorkbenchChildEvents,
    signal: AbortSignal,
  ): Promise<WorkbenchChildHandle>;
  /** Bind one mounted child's explicit Agent Session selection to the host. */
  reportAgentSessionSelection(
    windowId: string,
    selection: AgentSessionSelection | null,
  ): Promise<void>;
  /** The platform destinations the host currently offers. */
  platformDestinations(): Promise<readonly WorkbenchPlatformDestination[]>;
  /** Further destinations, each under its heading; absent when the host has none. */
  platformDestinationGroups?:
    (() => Promise<readonly WorkbenchPlatformDestinationGroup[]>) | undefined;
  /** Offered Settings categories, or null for unrestricted host controls. */
  settingsSections(): Promise<readonly string[] | null>;
  /** Fork installed source as the signed-in member; absent when the host has no source service. */
  forkApp?: AppForkPort["fork"] | undefined;
  /** Installed Apps whose maker shares the source with this member; comes with `forkApp`. */
  forkableApps?: AppForkPort["forkable"] | undefined;
  /** Retry a failed starter installation, when this host offers trial installs. */
  retryInstall?: ((installationId: string) => Promise<void>) | undefined;
  /** Ask the host to navigate to one offered platform destination. */
  openPlatformDestination(id: string): Promise<void>;
  /**
   * Take, once, the App-open handoff the visitor's Hub address carried (for
   * example `?open=inbox&intent=compose`). The host consumes it from its own
   * address; the dashboard opens it like any other `apps.open` request.
   */
  takeAppOpenRequest(): Promise<AppOpenInput | null>;
  /**
   * Open the host's own Team settings at a dashboard-defined location (the
   * host parses it). Administration there runs with the signed-in person's
   * own authority in host-rendered UI, never through the dashboard.
   * Resolves when Settings close, so the dashboard restores its own focus.
   */
  openSettings(location: WhistleJsonValue): Promise<void>;
  /** Bind the admitted dashboard's arranger to the host's member-consent UI.
   * Only the host invokes it; ordinary Apps can only open their own Settings. */
  registerDesktopSettings(
    handler: WorkbenchDesktopSettings,
  ): Promise<WorkbenchDesktopRegistration>;
  /**
   * Hear when host-rendered settings or App access consent changed the
   * Team's Apps or the person's settings, so the dashboard refreshes.
   */
  watchSettingsChanges(onChanged: () => Promise<void>): Promise<void>;
  /**
   * Hear the host refuse the shell's own doors because the Team has moved on,
   * which no App window hears. Absent when the host predates it.
   */
  watchShellRefusals?:
    | ((
        onRefused: (
          runningReleaseId?: string,
          runningAuthority?: string,
        ) => Promise<void>,
      ) => Promise<void>)
    | undefined;
  /**
   * Admit the launch that is about to take a window over, and hold that
   * admission for it. False while the host cannot admit it yet, as during a
   * Team's move. Absent when the host predates it.
   */
  prepareReplacement?:
    ((launch: WorkbenchChildLaunch) => Promise<boolean>) | undefined;
  /** Automatic checks only reload empty desktops. A person's `asked` check may
   * consult open Apps, then silently recheck behind an input barrier. The shell
   * returns the stable window count, or null for unsaved desktop changes/moves.
   * `offer` also presents each manual outcome, even after an earlier offer. */
  checkPageUpdate?:
    | ((
        idleWindows: () => number | null,
        offer: (message?: string) => void,
        asked?: true,
      ) => void)
    | undefined;
  /** The shell successfully replaced a window after a selection change. */
  reportWindowRecovery?: (() => void) | undefined;
  /** The signed-in person's own avatar preference; the caller parses it. */
  memberAvatar(): Promise<WhistleJsonValue>;
  /**
   * The Team's Agents, each with its id, name and avatar, first Agent first;
   * the caller parses them. Absent when the host predates it.
   */
  agents?: (() => Promise<WhistleJsonValue>) | undefined;
  /**
   * Hear the run state of the person's conversations, each time one changes.
   * Absent when the host predates it.
   */
  watchAgentWork?:
    | ((
        onChange: (sessions: WhistleJsonValue) => Promise<void>,
      ) => Promise<WorkbenchGillWatch>)
    | undefined;
};
