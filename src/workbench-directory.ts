import { installingAppSchema } from "./installing-app.js";
import * as z from "zod";
import {
  appDirectoryEntrySchema,
  appOverrideSchema,
  rejectedAppSchema,
  notUpdatedAppSchema,
  appRoleSelectionSchema,
  appPermissionFactsSchema,
  shellStorageSchema,
} from "./app-directory.js";
import { teamComputerSchema } from "./workbench-model.js";

const computerChoiceSchema = teamComputerSchema
  .pick({ computerId: true, name: true })
  .strip();

/** The shell picker needs identities and labels, not inventory receipts. */
export const workbenchComputerDirectorySchema = z.object({
  /** Computer identities and labels offered on this picker page. */
  computers: z.array(computerChoiceSchema),
  /** Offset of the next picker page, or null when this is the last page. */
  nextOffset: z.number().int().nonnegative().nullable(),
});

export {
  installingReasonSchema,
  installingAppSchema,
  type InstallingApp,
} from "./installing-app.js";

/** Desktop metadata shared by hosts; hosted administration stays in Settings. */
export const workbenchDirectorySchema = z
  .object({
    /** The App rows the dashboard shows. */
    apps: z.array(
      appDirectoryEntrySchema
        .extend({
          /** Fixed context or an explicitly owner-admitted fleet, not a Team grant. */
          computer: z
            .union([computerChoiceSchema, z.literal("owner-fleet")])
            .optional(),
          /**
           * The row's permission facts, or null or absent when its host keeps
           * none.
           */
          permission: appPermissionFactsSchema.nullable().optional(),
          /** The version the Team chose; absent where a host has no such choice. */
          override: appOverrideSchema.nullable().optional(),
        })
        .strip(),
    ),
    /** Default or fixed context, not a Team Computer permission or capability grant. */
    computer: computerChoiceSchema.optional(),
    /** Only an owner-admitted host may offer its fleet as window context.
     * This is not an App capability or a fabricated Team Computer grant. */
    computerContext: z.literal("owner-fleet").optional(),
    /** The App selected for each role. */
    roles: z.record(z.string().min(1), appRoleSelectionSchema),
    /** Directory records the host rejected. Each carries identity only, never launch authority. */
    needsUpdate: z.array(rejectedAppSchema).optional(),
    /** Starter Apps the host is still installing or could not install; entries clear once installed. */
    installing: z.array(installingAppSchema).max(16).optional(),
    /** Apps still on their earlier version because their update failed. */
    notUpdated: z.array(notUpdatedAppSchema).optional(),
    /** What the shell App has saved; absent when the host does not say. */
    shellStorage: shellStorageSchema.optional(),
  })
  .transform((directory) =>
    directory.computerContext === "owner-fleet"
      ? {
          ...directory,
          apps: directory.apps.map((app) => ({
            ...app,
            computer: "owner-fleet" as const,
          })),
        }
      : directory.computer === undefined
        ? directory
        : {
            ...directory,
            apps: directory.apps.map((app) => ({
              ...app,
              computer: directory.computer,
            })),
          },
  );
/** One host's current desktop rows and actual role selections. */
export type WorkbenchDirectory = z.output<typeof workbenchDirectorySchema>;
