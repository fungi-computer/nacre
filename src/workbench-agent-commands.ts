import {
  createWhistle,
  sameWhistleCommand,
  type WhistleRuntime,
} from "@fungi.computer/whistle";
import { appOpenCommands } from "@fungi.computer/agar/app-open-commands";
import type { AppOpenRouting } from "@fungi.computer/agar/apps";
import type { AgentSessionSelection } from "@fungi.computer/agar";
import { AppError } from "@fungi.computer/agar/errors";
import type { WorkbenchHostOptions } from "./workbench-host-types.js";

/** Selected-window Agent command reach, loaded only when a Session is selected. */
export class WorkbenchAgentCommands {
  readonly #opening = createWhistle();
  #selected: string | undefined;
  #selection: object | undefined;
  #disposed = false;
  constructor(
    private readonly window: (id: string) =>
      | Readonly<{
          commands: Pick<WhistleRuntime, "snapshot" | "execute">;
          apps: AppOpenRouting | undefined;
        }>
      | undefined,
    private readonly report: WorkbenchHostOptions["reportAgentSessionSelection"],
  ) {
    const current = () => {
      const apps =
        this.#selected === undefined
          ? undefined
          : this.window(this.#selected)?.apps;
      if (apps === undefined)
        throw new AppError(
          "App opening is unavailable in this selected window",
          { code: "HOST_UNSUPPORTED", retryable: false },
        );
      return apps;
    };
    this.#opening.contribute(
      appOpenCommands({
        open: (input) => current().open(input),
        role: (role) => current().role(role),
      }),
    );
  }
  select(id: string, selection: AgentSessionSelection | null): void {
    const token = {};
    if (selection !== null) {
      this.#selected = id;
      this.#selection = token;
    } else if (this.#selected === id) {
      this.#selected = undefined;
      this.#selection = undefined;
    }
    const own = this.window(id)?.commands;
    const live = () =>
      !this.#disposed &&
      selection !== null &&
      this.#selection === token &&
      this.#selected === id &&
      own !== undefined &&
      this.window(id)?.commands === own;
    const opening = () =>
      live() && this.window(id)?.apps !== undefined
        ? this.#opening.snapshot().agent
        : [];
    this.report(id, selection, {
      snapshot: () => ({
        bindings: [],
        palette: [],
        slash: [],
        help: [],
        menu: [],
        agent: live() ? [...opening(), ...(own?.snapshot().agent ?? [])] : [],
      }),
      execute: (command, input) => {
        if (!live() || input.origin !== "agent")
          return Promise.resolve({ status: "missing" });
        if (opening().some((row) => sameWhistleCommand(row.command, command)))
          return this.#opening.execute(command, input);
        return (
          own?.execute(command, input) ?? Promise.resolve({ status: "missing" })
        );
      },
    });
  }
  remove(id: string): void {
    if (this.#selected === id) this.select(id, null);
  }
  dispose(): void {
    this.#disposed = true;
    this.#selection = undefined;
    this.#selected = undefined;
    this.#opening.close();
  }
}
