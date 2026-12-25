import { AppError } from "@fungi.computer/agar/errors";
import {
  settingsChange,
  settingsRead,
  type SettingsReply,
  type SettingsRequest,
} from "@fungi.computer/agar/settings";
import * as z from "zod";
import {
  desktopGillAdditionSchema,
  desktopGillSelectionSchema,
  desktopGillSizesSchema,
  type WorkbenchDesktopSettings,
} from "./workbench-model.js";

/** What Settings change on this person's own desktop; the desktop answers. */
export const desktopActions = {
  /** The sizes one widget has on the desktop now; none when it is not there. */
  readWidget: settingsRead(
    "desktop.read-widget",
    desktopGillSelectionSchema,
    z.object({ sizes: desktopGillSizesSchema }),
  ),
  /** Put a widget on the desktop. */
  addWidget: settingsChange(
    "desktop.add-widget",
    desktopGillAdditionSchema,
    z.null(),
  ),
  /** Take a widget off the desktop. */
  removeWidget: settingsChange(
    "desktop.remove-widget",
    desktopGillSelectionSchema,
    z.null(),
  ),
};

/** The actions above by name: the page around an App answers them itself. */
export const desktopActionNames: ReadonlySet<string> = new Set(
  Object.values(desktopActions).map(({ name }) => name),
);

/** Answer one of the actions above from the open desktop. */
export async function desktopReply(
  desktop: Pick<
    WorkbenchDesktopSettings,
    "readGill" | "addGill" | "removeGill"
  >,
  { action, input }: SettingsRequest,
  /** Told why the desktop refused, before the App hears it. */
  onFailure: (cause: unknown) => void,
): Promise<SettingsReply> {
  const { readWidget, addWidget, removeWidget } = desktopActions;
  try {
    if (action === readWidget.name)
      return {
        ok: true,
        output: {
          sizes: await desktop.readGill(readWidget.input.parse(input)),
        },
      };
    if (action === addWidget.name)
      await desktop.addGill(addWidget.input.parse(input));
    else await desktop.removeGill(removeWidget.input.parse(input));
    return { ok: true, output: null };
  } catch (cause) {
    onFailure(cause);
    return {
      ok: false,
      status: 503,
      message:
        cause instanceof AppError
          ? cause.message
          : "Your desktop didn't answer. Try again.",
      cause: "Your desktop isn't available",
    };
  }
}
