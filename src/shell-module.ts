import type {
  AgentAccessOperation,
  AppPermissionOutcome,
  AppPermissionRequest,
  ComputerAccessOperation,
} from "@fungi.computer/agar";
import type { AppStorage } from "@fungi.computer/agar/storage";
import type { KeyWire } from "@fungi.computer/ear-tag/keys";
import type { WhistleJsonValue } from "@fungi.computer/whistle";
import * as z from "zod";
import type { TeamWorkbenchHostHandle } from "./workbench-contract.js";
import type { WorkbenchHostControls } from "./workbench-host-types.js";

/**
 * What a host hands the shell a Team picked. The host composes that shell into
 * its own top-level document, so it runs with the host's escalated
 * permissions: the workbench mounts each child App in its sandboxed frame, and
 * `storage`/`methods` are the shell installation's own desktop data.
 */
export type ShellMountInput = Readonly<{
  /** The workbench the shell drives for the Team that was picked. */
  workbench: TeamWorkbenchHostHandle;
  /** The shell installation's own desktop storage. */
  storage: AppStorage;
  /** The shell installation's backend methods. */
  methods: Readonly<{
    /** Call one of the shell installation's declared backend methods. */
    call(method: string, input: string): Promise<WhistleJsonValue>;
  }>;
}>;

/**
 * Render the shell into `root`; resolves once it is mounted, with the
 * function that removes it again. The shell loads its own code and styles.
 */
export type MountShell = (
  root: HTMLElement,
  input: ShellMountInput,
) => Promise<() => void>;

/**
 * Settings a shell renders for a host that has none of its own, such as a
 * standalone Oyster: the shell draws them into `root`, and the host hands
 * `controls` to its workbench so Apps and the dashboard can open them.
 */
export type ShellPlatformControls = Readonly<{
  /** The Settings controls the host hands to its workbench. */
  controls: WorkbenchHostControls;
  /** A child App suggested desktop Settings for one of its surfaces. */
  suggestDesktopSettings(surfaceId: string): void;
  /** Remove the rendered Settings. */
  dispose(): void;
}>;

const refusedAccess = {
  changed:
    "this App's permissions were changed somewhere else, so nothing was saved. Ask again to see them",
  "not-owner": "only an owner can approve this",
  "signed-out": "you're signed out. Sign in and ask again",
  gone: "this App is no longer installed",
  refused: "the server refused this change, so nothing was saved",
} as const;

/** A save the host will not accept however often the member presses Approve. */
export class AppAccessRefused extends Error {
  /** Tells this refusal apart across bundles, where `instanceof` cannot. */
  override readonly name = "AppAccessRefused";
  constructor(reason: keyof typeof refusedAccess) {
    super(refusedAccess[reason]);
  }
}

/** Whether this failed save ends the request; the shell and host may be separate bundles. */
export function endsAppAccessRequest(cause: unknown): boolean {
  return cause instanceof Error && cause.name === "AppAccessRefused";
}

/**
 * A host's App-access flow. The host owns admission, current grants and saving;
 * the shell renders the prompt and navigates its own Settings.
 */
export type RequestShellAppAccess = (
  /** Current child surface and its host-admitted window Computer. */
  target: Parameters<WorkbenchHostControls["requestAppAccess"]>[0],
  /** Rights requested through the App SDK. */
  request: AppPermissionRequest,
  /** Shell-owned presentation, with no grant authority of its own. */
  dialog: Readonly<{
    /** Ask the member and settle only after the host's save succeeds. */
    ask(
      request: Readonly<{
        /** Display name supplied by the host's verified installation. */
        appName: string;
        /** Agent operations to present. */
        agents: readonly AgentAccessOperation[];
        /** Computer operations to present. */
        computers: readonly ComputerAccessOperation[];
        /** Git, Workflow, event and generation rights to present, when asked for. */
        others?: AppPermissionRequest | undefined;
        /** A host refusal is visible and cannot be converted into an Allow. */
        refusal?: Readonly<{ code: string; message: string }>;
        /**
         * Commit through the host; true means saved. A rejection says why not:
         * an {@link AppAccessRefused} ends the request, any other permits retry.
         */
        allow(): Promise<boolean>;
      }>,
    ): Promise<AppPermissionOutcome>;
    /** Open this installation's Settings, or the App chooser for null; may decline instead. */
    customize(installationId: string | null): "customize" | "declined";
  }>,
) => Promise<AppPermissionOutcome>;

/** Render the shell's own Settings using the embedding host's access authority. */
export type MountPlatformControls = (
  root: HTMLElement,
  input: Readonly<{
    /** Identity used to scope this host's Settings data. */
    teamId: string;
    /** Host-owned key decoders; the shell never imports the host implementation. */
    keysWire: Pick<KeyWire<string>, "issue" | "revoke" | "summary">;
    /** Host-owned approval flow; a shell never decides or writes its own grant. */
    requestAppAccess: RequestShellAppAccess;
  }>,
) => Promise<ShellPlatformControls>;

/** What a host gets from a picked shell Release's module. */
export type ShellModule = Readonly<{
  /** Render the shell into a root element. */
  mountShell: MountShell;
  /** Absent when the shell renders no Settings of its own. */
  mountPlatformControls: MountPlatformControls | null;
}>;

const setupState = z.enum(["ready", "missing", "unknown"]);
const unsubscribe = () => z.function({ input: [], output: z.void() });
/** The module namespace a shell Release must export; built on first use,
 * since only a browser has `HTMLElement`. */
const shellModuleSchema = () =>
  z.object({
    mountShell: z.function({
      // The host supplies the input itself; the shell parses its own handles.
      input: [z.instanceof(HTMLElement), z.unknown()],
      output: z.promise(z.function({ input: [], output: z.void() })),
    }),
    mountPlatformControls: z
      .function({
        input: [
          z.instanceof(HTMLElement),
          // As with mountShell, the trusted host supplies its own input and
          // callback handles. Decode the picked shell's exports and results,
          // not the embedding host's already-typed values.
          z.unknown(),
        ],
        output: z.promise(
          z.strictObject({
            controls: z.strictObject({
              sections: z.array(z.string()).readonly().optional(),
              retryInstall: z
                .function({
                  input: [z.string().min(1)],
                  output: z.promise(z.void()),
                })
                .optional(),
              // The host passes the workbench's own values; the shell
              // parses what it reads.
              parseSettings: z.function({
                input: [z.unknown()],
                output: z.json(),
              }),
              openSettings: z.function({
                input: [z.unknown(), z.object({ restoreFocus: z.boolean() })],
                output: z.void(),
              }),
              subscribeSettingsClosed: z.function({
                input: [unsubscribe()],
                output: unsubscribe(),
              }),
              subscribeChanges: z.function({
                input: [unsubscribe()],
                output: unsubscribe(),
              }),
              attachDesktopSettings: z.function({
                input: [z.unknown()],
                output: unsubscribe(),
              }),
              requestAppAccess: z.function({
                input: [z.unknown(), z.unknown()],
                output: z.promise(z.enum(["granted", "declined", "customize"])),
              }),
              // Dropping this key hides every setup fact and fix from the
              // Apps, so it is part of the contract, not an extra.
              setup: z
                .strictObject({
                  read: z.function({
                    input: [],
                    output: z.promise(
                      z.strictObject({
                        completion: z
                          .enum(["unknown", "pending", "finished"])
                          .optional(),
                        models: setupState,
                        media: setupState,
                        git: setupState,
                        terminalReason: z.string().optional(),
                        computer: z
                          .strictObject({
                            state: z.literal("queued"),
                            position: z.number().int().positive(),
                          })
                          .optional(),
                        terminal: z.enum([
                          "ready",
                          "exec-only",
                          "missing",
                          "unknown",
                        ]),
                      }),
                    ),
                  }),
                  subscribe: z.function({
                    input: [z.function({ input: [], output: z.void() })],
                    output: unsubscribe(),
                  }),
                  open: z.function({
                    input: [z.enum(["model", "media", "git", "computer"])],
                    output: z.promise(z.enum(["opened", "unavailable"])),
                  }),
                })
                .optional(),
            }),
            suggestDesktopSettings: z.function({
              input: [z.string()],
              output: z.void(),
            }),
            dispose: unsubscribe(),
          }),
        ),
      })
      .optional(),
  });

/** The picked shell's module could not be loaded or does not fit the contract. */
export class ShellModuleError extends Error {
  /** Always ShellModuleError. */
  override readonly name = "ShellModuleError";
}

/**
 * The picked shell's module could not be fetched or evaluated. A browser keeps
 * a failed module fetch for the life of the document, so only loading the
 * page again can recover it.
 */
export class ShellModuleUnavailable extends Error {
  /** Always ShellModuleUnavailable. */
  override readonly name = "ShellModuleUnavailable";
  constructor(
    /** The module URL that could not load. */
    readonly moduleUrl: string,
    options: ErrorOptions,
  ) {
    super("The picked shell could not be loaded", options);
  }
}

/**
 * Import the picked shell Release's module from the host's own origin and
 * check that it exports `mountShell`, and `mountPlatformControls` when it
 * offers its own Settings. The host never bundles a shell.
 */
export async function importShellModule(
  moduleUrl: URL,
  hostOrigin: string,
): Promise<ShellModule> {
  if (moduleUrl.origin !== hostOrigin || moduleUrl.hash !== "")
    throw new ShellModuleError("The shell module must come from this host");
  let namespace: unknown;
  try {
    namespace = await import(/* @vite-ignore */ moduleUrl.href);
  } catch (cause) {
    throw new ShellModuleUnavailable(moduleUrl.href, { cause });
  }
  const decoded = shellModuleSchema().safeParse(namespace);
  if (!decoded.success)
    throw new ShellModuleError("The picked shell does not export mountShell", {
      cause: decoded.error,
    });
  return {
    mountShell: decoded.data.mountShell,
    mountPlatformControls: decoded.data.mountPlatformControls ?? null,
  };
}
