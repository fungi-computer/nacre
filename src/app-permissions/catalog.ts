/** Full-access warning shared by approval and shell selection. */
export const shellTrustWarning =
  "The shell runs with full access to your Team and every App inside it. Only pick a shell you trust.";

/** Full-access sentence shared by every place that approves Settings access. */
export const settingsTrustWarning =
  "This App can change everything in Settings as the person using it.";

/** What anyone but an owner reads when a change needs one. */
export const ownerRequiredMessage =
  "Only an owner may approve or change an App with full access";

import type { AppCapabilityId } from "@fungi.computer/puffball/app";
import type { SigilName } from "@fungi.computer/sigils";

/** Consent and resource semantics belong to the grant owner, not its UI. */
export type PermissionCatalogEntry = Readonly<{
  /** The heading it is listed under. */
  group:
    | "computers"
    | "agents"
    | "generation"
    | "bazaar"
    | "data"
    | "workflows"
    | "git"
    | "channels"
    | "apps"
    | "full-access"
    | "other";
  /** Its name in the permission editor. */
  label: string;
  /** Its short name in a table column. */
  caption: string;
  /** What it lets an App do, in plain words. */
  description: string;
  /** The sign shown with it. */
  sigil: SigilName;
  /** Presentation class only; invocation authority always comes from stored grants. */
  consent: "affordance" | "install" | "ask";
  /** What it can be limited to, or null when it covers the whole Team. */
  scope: "computer" | "agent" | null;
  /** What to say before it is given, or null. */
  warning: string | null;
}>;

function entry(
  group: PermissionCatalogEntry["group"],
  label: string,
  description: string,
  sigil: SigilName,
  consent: PermissionCatalogEntry["consent"],
  scope: PermissionCatalogEntry["scope"] = null,
  warning: string | null = null,
): PermissionCatalogEntry {
  return {
    group,
    label,
    caption: label,
    description,
    sigil,
    consent,
    scope,
    warning,
  };
}

/** What each capability is called and how it is asked for. */
export type PermissionCatalog = Readonly<
  Record<AppCapabilityId, PermissionCatalogEntry>
>;

/** Every capability selects one consent class and one resource grammar. */
export const permissionCatalog = Object.freeze<PermissionCatalog>({
  "team.issue-index.read": entry(
    "data",
    "Read Team issues",
    "read the Team's validated issue index and validation status.",
    "read",
    "ask",
  ),
  approvals: entry(
    "apps",
    "Review approvals",
    // Interim plain consent; the product decision on approvals stays with Levi.
    "This App can answer approval requests and change an Agent's access for you, including automatic approval and Full access.",
    "list",
    "ask",
  ),
  "agent.list": entry(
    "agents",
    "List Agents",
    "see which Agents are available.",
    "listAgents",
    "install",
    "agent",
  ),
  "agent.manage": entry(
    "agents",
    "Create and manage Agents",
    "create Agents and manage their sessions.",
    "createAgents",
    "install",
    "agent",
  ),
  "agent.rename": entry(
    "agents",
    "Rename Agents",
    "rename Agents you created.",
    "createAgents",
    "install",
  ),
  "agent.avatar": entry(
    "agents",
    "Change Agent avatars",
    "change the avatars of Agents you created.",
    "createAgents",
    "install",
  ),
  "agent.instructions": entry(
    "agents",
    "Change Agent instructions",
    "change the AGENTS.md instructions on your Agents' Home Computers.",
    "createAgents",
    "install",
  ),
  "agent.toolPolicy": entry(
    "agents",
    "Allow Agents to use Apps",
    "approve Agents to use your installed Apps.",
    "createAgents",
    "install",
  ),
  "agent.extensions": entry(
    "agents",
    "Attach Apps to Agents",
    "choose which of your installed Apps add their prompt and tools to an Agent's runs.",
    "createAgents",
    "install",
  ),
  "agent.stop": entry(
    "agents",
    "Stop Agents",
    "stop an Agent and the Agents it started, and pause their schedules.",
    "createAgents",
    "install",
  ),
  "agent.read": entry(
    "agents",
    "Read Agent conversations",
    "read Agent conversations.",
    "readConversations",
    "install",
    "agent",
  ),
  "agent.send": entry(
    "agents",
    "Send messages to Agents",
    "send messages to Agents.",
    "sendPrompts",
    "install",
    "agent",
  ),
  "computer.list": entry(
    "computers",
    "List Computers",
    "see which Computers are available.",
    "list",
    "install",
    "computer",
  ),
  "computer.readFile": entry(
    "computers",
    "Read files",
    "read files on your Computers.",
    "read",
    "install",
    "computer",
  ),
  "computer.writeFile": entry(
    "computers",
    "Change and delete files",
    "create, change and delete files on your Computers.",
    "write",
    "install",
    "computer",
  ),
  "computer.execute": entry(
    "computers",
    "Run commands",
    "run commands on your Computers.",
    "run",
    "install",
    "computer",
  ),
  // Creating a Computer is a Team-level act with a recurring bill, so it is its
  // own grant, asked for in words, never folded into "Run commands".
  "computer.create": entry(
    "computers",
    "Create Computers",
    "create Computers for this Team, billed while awake.",
    "run",
    "ask",
  ),
  // Opening a Computer to the internet or cutting off a member's machine
  // changes what the Computer may reach, so running commands never implies it.
  "computer.manage": entry(
    "computers",
    "Manage Computers",
    "turn your Computers' internet access on or off, and detach machines from them.",
    "run",
    "ask",
  ),
  "llm.generation": entry(
    "generation",
    "Generate text",
    "ask AI models to generate text.",
    "generateText",
    "install",
  ),
  "media.generation": entry(
    "generation",
    "Generate images and videos",
    "ask AI models to generate images and videos.",
    "generateMedia",
    "install",
  ),
  "media.share": entry(
    "generation",
    "Share prints",
    "turn on a public link for one generated image or video at a time.",
    "prints",
    "install",
  ),
  "games:servers": entry(
    "other",
    "Use game servers",
    "connect to game servers.",
    "list",
    "install",
  ),
  "git.repository": entry(
    "git",
    "Use Git repositories",
    "work with Git repositories.",
    "read",
    "ask",
  ),
  "apps.open": entry(
    "apps",
    "Open Apps",
    "open other Apps.",
    "list",
    "affordance",
  ),
  "apps.fork": entry(
    "apps",
    "Fork Apps",
    "create Team-owned copies of installed Apps whose publishers share editable source.",
    "write",
    "install",
  ),
  "apps.call": entry(
    "apps",
    "Call declared App methods",
    "call the listed methods in other Apps as you. Renamed target methods need approval again.",
    "run",
    "install",
  ),
  "app.storage": entry(
    "data",
    "Store App data",
    "save its App data.",
    "write",
    "install",
  ),
  "app.events.emit": entry(
    "workflows",
    "Send events",
    "tell your Workflows when something happens.",
    "sendPrompts",
    "ask",
  ),
  "team.shell": {
    ...entry(
      "full-access",
      "Run as your Team's shell",
      "Full access to your Team and every App",
      "list",
      "ask",
      null,
      shellTrustWarning,
    ),
    caption: "Shell",
  },
  "team.settings": {
    ...entry(
      "full-access",
      "Run as your Team's Settings",
      "Full access to your Team's Settings",
      "list",
      "ask",
      null,
      settingsTrustWarning,
    ),
    caption: "Settings",
  },
  "marketplace.browse": entry(
    "bazaar",
    "Browse the marketplace",
    "browse Apps in the marketplace.",
    "browseBazaar",
    "install",
  ),
  "marketplace.purchase": entry(
    "bazaar",
    "Purchase from the marketplace",
    "purchase Apps from the marketplace.",
    "buyApps",
    "install",
  ),
  "workflow.run": entry(
    "workflows",
    "Run Workflows",
    "start Workflows that use your other Apps as you, without asking each time.",
    "run",
    "install",
  ),
  "workflow.publish": entry(
    "workflows",
    "Publish Workflows",
    "publish Workflow definitions.",
    "write",
    "ask",
  ),
  "workflow.arm": entry(
    "workflows",
    "Arm Workflow triggers",
    "enable Workflow triggers.",
    "run",
    "ask",
  ),
  world: entry(
    "other",
    "Connect to external services",
    "connect to external services.",
    "list",
    "install",
  ),
  "channels.read": entry(
    "channels",
    "Read channels",
    "read messages from channels.",
    "read",
    "ask",
  ),
  "channels.personal.manage": entry(
    "channels",
    "Manage personal channels",
    "manage personal channels and answer website visitors in your name.",
    "write",
    "ask",
  ),
  // "ask": an install, a default App's first record and an App an Agent builds
  // never approve it by themselves; an owner or admin turns it on.
  "billing.read": entry(
    "data",
    "See billing",
    "see this Team's credit, plan and transactions.",
    "read",
    "ask",
  ),
  "pages.read": entry(
    "apps",
    "See pages",
    "see this Team's pages and their versions.",
    "read",
    "ask",
  ),
  "pages.manage": entry(
    "apps",
    "Change pages",
    "share pages, go back to an older version and delete pages, as you.",
    "write",
    "ask",
  ),
});

/** What a person gets from each call a host offers, by its declared operation. */
const operationLabels: ReadonlyMap<string, string> = new Map(
  Object.entries({
    "route:agent.list:list": "See your Agents",
    "route:agent.list:archived": "See archived Agents",
    "route:agent.manage:create": "Create Agents",
    "route:agent.manage:computers": "See Agents' Computers",
    "route:agent.manage:attachComputer": "Give an Agent a Computer",
    "route:agent.manage:open": "Open and manage Agent conversations",
    "route:agent.manage:archive": "Archive Agents",
    "route:agent.manage:restore": "Restore archived Agents",
    "route:agent.rename:rename": "Rename Agents",
    "route:agent.avatar:setAvatar": "Change Agent avatars",
    "route:agent.instructions:read": "Read Agent instructions",
    "route:agent.instructions:set": "Change Agent instructions",
    "route:agent.toolPolicy:status": "See which Apps Agents can use",
    "route:agent.toolPolicy:approve": "Allow Agents to use Apps",
    "route:agent.extensions:list": "See Apps attached to Agents",
    "route:agent.extensions:attach": "Attach Apps to Agents",
    "route:agent.extensions:detach": "Detach Apps from Agents",
    "route:agent.read:open": "Read Agent conversations",
    "route:agent.read:openInbox": "Read the Agent inbox",
    "route:agent.send:open": "Send messages to Agents",
    "route:agent.send:openInbox": "Update the Agent inbox",
    "route:computer.list:list": "List files",
    "route:computer.list:changes": "Watch for file changes",
    "route:computer.readFile:open": "Open files",
    "route:computer.writeFile:open": "Save files",
    "route:computer.writeFile:mkdir": "Create folders",
    "route:computer.writeFile:replace": "Replace text in files",
    "route:computer.instrument.read:read":
      "See whether the Computer is running",
    "route:computer.instrument.read:usage": "See Computer usage",
    "route:computer.instrument.control:start": "Start the Computer",
    "route:computer.instrument.control:stop": "Stop the Computer",
    "route:computer.instrument.control:setInternetAccess":
      "Change the Computer's internet access",
    "route:computer.instrument.control:detachLocal":
      "Disconnect your own machine",
    "route:computer.fleet.create:offers": "See Computer sizes and prices",
    "route:computer.fleet.create:create": "Create Computers",
    "route:computer.ports:list": "See open ports",
    "route:computer.ports:expose": "Open a port to a web address",
    "route:computer.ports:unexpose": "Close a port's web address",
    "route:computer.processes:start": "Start programs",
    "route:computer.processes:list": "See running programs",
    "route:computer.processes:kill": "Stop programs",
    "route:computer.processes:logs": "Read what programs print",
    "route:computer.terminal:open": "Use a terminal",
    "route:media.generation:describe": "See the available media models",
    "route:media.generation:quote":
      "Check the price of a picture, video or sound",
    "route:media.generation:generate": "Make pictures, video and sound",
    "route:media.generation:cancelAttempt": "Cancel a generation",
    "route:approvals:list": "See approval requests",
    "route:approvals:get": "Read an approval request",
    "route:approvals:answer": "Answer approval requests",
    "route:approvals:setAutoApprove": "Change what is approved automatically",
    "route:approvals:getFullAccess": "See which Agents have full access",
    "route:approvals:setFullAccess": "Change an Agent's full access",
    "route:channels.read:list": "See your website channels",
    "route:channels.read:conversations": "Read visitor conversations",
    "route:channels.personal.manage:hold": "Take over a conversation",
    "route:channels.personal.manage:release": "Hand a conversation back",
    "route:channels.personal.manage:dismiss": "Dismiss a request to take over",
    "route:channels.personal.manage:reply": "Reply to visitors",
    "route:team.settings:perform": "Change Team settings",
    "binding:AGENTS:list": "See your Agents",
    "binding:AGENTS:send": "Send messages to Agents",
    "binding:AGENTS:schedules": "See Agent schedules",
    "binding:AGENTS:pauseSchedule": "Pause Agent schedules",
    "binding:AGENTS:resumeSchedule": "Resume Agent schedules",
    "binding:AGENTS:deleteSchedule": "Delete Agent schedules",
    "binding:APPS:register": "Register Apps",
    "binding:APPS:repository": "Reach an App's code",
    "binding:APPS:buildOnMerge": "Change whether merged code is built",
    "binding:APPS:build": "Build Apps",
    "binding:APPS:buildStatus": "See how a build is going",
    "binding:APPS:buildObservation": "Read build results",
    "binding:APPS:select": "Choose the version an App runs",
    "binding:APPS:catalog": "See your Apps",
    "binding:APPS:fork": "Copy an App's code",
    "binding:APP_STORAGE:read": "Read saved App data",
    "binding:APP_STORAGE:write": "Save App data",
    "binding:APP_STORAGE:reset": "Erase saved App data",
    "binding:BACKGROUND:admit": "Keep working in the background",
    "binding:COMPUTER:list": "List files",
    "binding:COMPUTER:read": "Open files",
    "binding:COMPUTER:ports": "See open ports",
    "binding:COMPUTER:processes": "See running programs",
    "binding:COMPUTER:gitChanges": "See changes to code",
    "binding:COMPUTER:write": "Save files",
    "binding:COMPUTER:mkdir": "Create folders",
    "binding:COMPUTER:move": "Move and rename files",
    "binding:COMPUTER:remove": "Delete files",
    "binding:COMPUTER:preview": "Preview a running website",
    "binding:COMPUTER:processKill": "Stop programs",
    "binding:COMPUTER:processStart": "Start programs",
    "binding:COMPUTER:exec": "Run commands",
    "binding:EVENTS:emit": "Send App events",
    "binding:GIT:create": "Create code repositories",
    "binding:GIT:fork": "Copy code repositories",
    "binding:GIT:read": "Read code",
    "binding:GIT:write": "Change code",
    "binding:GIT:exchange": "Send and fetch code",
    "binding:INBOX:page": "Read the Agent inbox",
    "binding:INBOX:visit": "Mark inbox conversations as seen",
    "binding:MEDIA:models": "See the available media models",
    "binding:MEDIA:voices.list": "See your saved voices",
    "binding:MEDIA:voices.keep": "Save a new voice",
    "binding:MEDIA:assemble": "Join media files together",
    "binding:MEDIA:generate": "Make pictures, video and sound",
    "binding:WORKFLOWS:catalog": "See what workflows can use",
    "binding:WORKFLOWS:runGraph": "Run workflows",
    "binding:WORKFLOWS:armSchedule": "Turn on workflow schedules",
    "binding:WORKFLOWS:disarmSchedule": "Turn off workflow schedules",
    "binding:WORKFLOWS:pauseSchedule": "Pause workflow schedules",
    "binding:WORKFLOWS:resumeSchedule": "Resume workflow schedules",
    "binding:WORKFLOWS:schedules": "See workflow schedules",
    "binding:WORKFLOWS:webhookControl": "Manage workflow webhooks",
    "binding:WORKFLOWS:armEventTrigger": "Turn on workflow event triggers",
    "binding:WORKFLOWS:disarmEventTrigger": "Turn off workflow event triggers",
    "binding:WORKFLOWS:eventTriggers": "See workflow event triggers",
    "binding:WORKFLOWS:cancel": "Cancel workflow runs",
    "binding:WORKFLOWS:answerReview": "Answer workflow reviews",
    "binding:WORKFLOWS:graphStatus": "See how a workflow run is going",
    "binding:WORKFLOWS:runs": "See past workflow runs",
  }),
);

/** The plain name of a declared operation, or null when nobody has named it. */
export const operationLabel = (operation: string): string | null =>
  operationLabels.get(operation) ?? null;

/** What a permissions page says above its controls, for the update it shows. */
export const permissionsIntro = (
  facts: Readonly<{
    update?:
      | Readonly<{
          state: "waiting" | "declined";
          followsDefault?: boolean | undefined;
        }>
      | null
      | undefined;
    updateNeedsActivation?: boolean | undefined;
  }>,
): string => {
  const { update } = facts;
  if (update === null || update === undefined)
    return "Review the requested access. To decline, return to Apps.";
  if (facts.updateNeedsActivation === true)
    return "The new version needs to finish starting. Retry below to finish switching over.";
  const follows = update.followsDefault === true;
  if (update.state === "declined")
    return follows
      ? "You declined this update. It is still available below."
      : "You kept the current version. The update is still available below.";
  // An App that follows its default still gets updates while this one waits.
  return follows
    ? "An update is waiting. Review what it asks for, then choose."
    : "An update is waiting. Review what it asks for, then choose. Nothing changes until you do.";
};
