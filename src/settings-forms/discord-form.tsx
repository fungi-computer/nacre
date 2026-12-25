import { failureMessage } from "@fungi.computer/agar/errors";
import { defineIdFamily } from "@fungi.computer/cairn/id";
import { Button } from "@fungi.computer/caps/components/button";
import { FormFooter } from "@fungi.computer/caps/components/field";
import {
  SchemaForm,
  field,
  sections,
  useSchemaForm,
} from "@fungi.computer/caps/form";
import { useMemo, useState } from "react";
import * as z from "zod";

const requestIds = defineIdFamily({
  family: "nacre-discord-request",
  version: 1,
  kinds: { request: { prefix: "request" } },
});

/** An Agent a Discord application can be bound to. */
export type DiscordAgent = Readonly<{ agentId: string; name: string }>;

/** A Discord id, as Discord writes it. */
export const snowflake = z.string().regex(/^\d{17,20}$/u);
/** A new Discord application: its Agent, identity, token, places and brief. */
export type NewDiscord = Readonly<{
  agentId: string;
  applicationId: string;
  publicKey: string;
  botToken: string;
  guildIds: readonly string[];
  channelIds: readonly string[];
  persona: string;
}>;

/** What the owner typed in an id list, read the way the host will. */
type DiscordIds =
  { kind: "parsed"; ids: string[] } | { kind: "invalid"; message: string };

function parseIds(text: string, what: string, least: number): DiscordIds {
  const entries = text.split(/[\s,]+/u).filter(Boolean);
  if (entries.length < least)
    return { kind: "invalid", message: `Enter at least one ${what} ID.` };
  const ids: string[] = [];
  for (const entry of entries) {
    if (!snowflake.safeParse(entry).success)
      return {
        kind: "invalid",
        message: `“${entry}” is not a Discord ID. It is 17 to 20 digits.`,
      };
    if (!ids.includes(entry)) ids.push(entry);
  }
  return { kind: "parsed", ids };
}

type Request = Readonly<{ requestId: string; input: NewDiscord }>;
type Failed = Readonly<{ request: Request; problem: string }>;

/** Bind an owner's own Discord application; the host decides where this shows. */
export function AddDiscord({
  create: send,
  agents,
  onCancel,
}: {
  /** Add it; the same request id repeats the same request. */
  create: (input: NewDiscord, requestId: string) => Promise<void>;
  agents: readonly DiscordAgent[];
  onCancel: () => void;
}) {
  const schema = useMemo(
    () =>
      z
        .object({
          agentId: z.string().meta(
            field({
              label: "Agent",
              help: "Members talk to this Agent.",
              kind: "select",
              section: "discord",
              options: Object.fromEntries(
                agents.map((agent) => [agent.agentId, agent.name]),
              ),
            }),
          ),
          applicationId: snowflake.meta(
            field({
              label: "Application ID",
              help: "From General Information in the Discord developer portal.",
              placeholder: "1234567890123456789",
              required: true,
              section: "discord",
            }),
          ),
          publicKey: z
            .string()
            .regex(/^[0-9a-fA-F]{64}$/u, "Paste the 64-character public key")
            .meta(
              field({
                label: "Public key",
                help: "Also on General Information. Discord signs every request with it.",
                required: true,
                section: "discord",
              }),
            ),
          botToken: z
            .string()
            .min(1, "Paste the bot token")
            .max(256)
            .meta(
              field({
                label: "Bot token",
                help: "From Bot in the developer portal. Sealed on this instance and never shown again.",
                kind: "secret",
                required: true,
                section: "discord",
              }),
            ),
          guilds: z
            .string()
            .transform((text, context) => {
              const parsed = parseIds(text, "server", 1);
              if (parsed.kind === "parsed") return parsed.ids;
              context.addIssue({ code: "custom", message: parsed.message });
              return z.NEVER;
            })
            .meta(
              field({
                label: "Server IDs",
                help: "Turn on Developer Mode in Discord, then right-click your server and Copy Server ID. Separate more than one with commas.",
                placeholder: "2345678901234567890",
                required: true,
                section: "discord",
              }),
            ),
          channels: z
            .string()
            .transform((text, context) => {
              const parsed = parseIds(text, "channel", 0);
              if (parsed.kind === "parsed") return parsed.ids;
              context.addIssue({ code: "custom", message: parsed.message });
              return z.NEVER;
            })
            .meta(
              field({
                label: "Channel IDs",
                help: "Leave empty to answer in every channel of those servers.",
                optional: true,
                section: "discord",
              }),
            ),
          persona: z
            .string()
            .max(4_000)
            .meta(
              field({
                label: "What should the Agent do here?",
                help: "Its brief for Discord. Members don't see it.",
                kind: "textarea",
                optional: true,
                rows: 3,
                maxLength: 4_000,
                placeholder: "Answer questions about our community.",
                section: "discord",
              }),
            ),
        })
        .meta(
          sections({
            discord: {
              title: "Add a Discord application",
              description:
                "Create an application in the Discord developer portal, add its bot to your server, then paste its details here. You get the address to give Discord next.",
            },
          }),
        ),
    [agents],
  );
  /** The request sent last, kept so a retry repeats it instead of a second one. */
  const [failed, setFailed] = useState<Failed | null>(null);
  const [pending, setPending] = useState(false);
  const create = async (request: Request): Promise<string | null> => {
    setPending(true);
    setFailed(null);
    try {
      await send(request.input, request.requestId);
      return null;
    } catch (cause) {
      const problem = failureMessage("Discord could not be added", cause);
      setFailed({ request, problem });
      return problem;
    } finally {
      setPending(false);
    }
  };
  const model = useSchemaForm({
    schema,
    defaultValues: {
      agentId: agents[0]?.agentId ?? "",
      applicationId: "",
      publicKey: "",
      botToken: "",
      guilds: "",
      channels: "",
      persona: "",
    },
    onSubmit: async (value) => {
      const problem = await create({
        requestId: requestIds.request.generate(),
        input: {
          agentId: value.agentId,
          applicationId: value.applicationId,
          publicKey: value.publicKey,
          botToken: value.botToken,
          guildIds: value.guilds,
          channelIds: value.channels,
          persona: value.persona,
        },
      });
      return problem === null
        ? { kind: "saved" }
        : { kind: "refused", error: problem };
    },
  });
  return (
    <SchemaForm
      model={model}
      layout="columns"
      aria-label="Add a Discord application"
      disabled={pending}
      footer={
        <FormFooter error={failed?.problem ?? model.error}>
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          {failed !== null ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                void create(failed.request);
              }}
            >
              Retry saved request
            </Button>
          ) : null}
          <Button
            type="submit"
            loading={pending}
            loadingLabel="Adding Discord…"
          >
            Add Discord
          </Button>
        </FormFooter>
      }
    />
  );
}
