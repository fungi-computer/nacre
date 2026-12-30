import { OUTSIDE_INSTRUCTIONS_NOTICE } from "@fungi.computer/agar/settings";
import { failureMessage } from "@fungi.computer/agar/errors";
import { Button } from "@fungi.computer/caps/components/button";
import { FormFooter } from "@fungi.computer/caps/components/field";
import { SchemaForm, field, useSchemaForm } from "@fungi.computer/caps/form";
import * as z from "zod";

const outsideChoice = z.enum([
  "chat",
  "read-notes",
  "write-notes",
  "everything",
]);
/** The choice typed by the person in the host's own window. */
export type ChannelOutsideChoice = z.output<typeof outsideChoice>;

const outsideChoiceSchema = z.object({
  outsideAccess: outsideChoice.meta(
    field({
      label: "What people outside your Team can do",
      kind: "select",
      options: {
        chat: "Chat only",
        "read-notes": "Chat and read notes",
        "write-notes": "Chat, read and save notes",
        everything: "Everything the Agent can do",
      },
    }),
  ),
});

/**
 * Draw this in the trusted host, never accept a choice from an App.
 * The host supplies the saved channel and rechecks the owner when saving.
 */
export function ChannelOutsideAccessForm({
  current,
  connectionsAvailable,
  onSave,
}: Readonly<{
  current: ChannelOutsideChoice | undefined;
  connectionsAvailable: boolean;
  onSave: (choice: ChannelOutsideChoice) => Promise<void>;
}>) {
  const model = useSchemaForm({
    schema: outsideChoiceSchema,
    defaultValues: { outsideAccess: current ?? "chat" },
    onSubmit: async ({ outsideAccess }) => {
      try {
        await onSave(outsideAccess);
        return { kind: "saved" };
      } catch (cause) {
        return {
          kind: "refused",
          error: failureMessage("Couldn't change channel access", cause),
        };
      }
    },
  });
  return (
    <div className="grid min-w-0 gap-sm">
      {current === undefined ? (
        <p>Already connected: keeps its previous access until you choose.</p>
      ) : null}
      <p className="text-sm">
        Chat only lets people talk to the Agent
        {connectionsAvailable ? "" : " and ask for a person"}, without using its
        tools. Everything opens its tools and files, using its existing
        permissions. Full access still applies. People outside can also change
        this Agent's lasting instructions.
      </p>
      <p className="text-sm">
        {connectionsAvailable
          ? "Everything also opens the Agent's connections."
          : "OpenAPI and MCP connections stay unavailable to outside chats on the Hub, even with Everything."}{" "}
        Outside work never opens windows on a Team member's screen.
      </p>
      <p className="text-sm">
        Reading and saving notes are not available yet: the two notes choices
        currently work like Chat only.
      </p>
      <p className="text-sm">{OUTSIDE_INSTRUCTIONS_NOTICE}</p>
      <SchemaForm
        aria-label="Channel access"
        model={model}
        footer={
          <FormFooter error={model.error} divider={false}>
            <Button type="submit">Save access</Button>
          </FormFooter>
        }
      />
    </div>
  );
}
