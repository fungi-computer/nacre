import {
  channelOutsideAccessSchema,
  channelSpendSchema,
  guestRoomDefaultSpend,
  type GuestRoomView,
} from "@fungi.computer/agar/settings/channels";
import { OUTSIDE_INSTRUCTIONS_NOTICE } from "@fungi.computer/agar/settings";
import { failureMessage } from "@fungi.computer/agar/errors";
import { Button } from "@fungi.computer/caps/components/button";
import { FormFooter } from "@fungi.computer/caps/components/field";
import {
  FormFields,
  SchemaForm,
  field,
  useSchemaForm,
} from "@fungi.computer/caps/form";
import { useEffect } from "react";
import * as z from "zod";

/** The existing measured-token and concurrency allowance, not a second budget. */
export type ChannelSpend = z.output<typeof channelSpendSchema>;
/** The choice typed by the person in the host's own window. */
export type ChannelOutsideChoice = z.output<typeof channelOutsideAccessSchema>;

const startingSpend: ChannelSpend = { seats: 1, tokensPerDay: 100_000 };
function suggestedSpend(choice: ChannelOutsideChoice): ChannelSpend {
  return choice === "guest-room" ? guestRoomDefaultSpend : startingSpend;
}

function outsideField(guestRoomsAvailable: boolean) {
  const choices: ChannelOutsideChoice[] =
    channelOutsideAccessSchema.options.filter(
      (choice) => guestRoomsAvailable || choice !== "guest-room",
    );
  return z.enum(choices).meta(
    field({
      label: "What people outside your Team can do",
      kind: "select",
      options: {
        chat: "Chat only",
        "guest-room": {
          label: "Give it a guest room",
          disabled: !guestRoomsAvailable,
        },
        "read-notes": "Chat and read notes",
        "write-notes": "Chat, read and save notes",
        everything: "Everything the Agent can do",
      },
    }),
  );
}
const outsideChoiceSchema = z.object({
  outsideAccess: outsideField(true),
  seats: channelSpendSchema.shape.seats.meta(
    field({
      label: "Concurrent model calls",
      kind: "number",
      help: "Within your Team's available seats; this does not buy more seats.",
    }),
  ),
  tokensPerDay: channelSpendSchema.shape.tokensPerDay.meta(
    field({
      label: "Tokens per rolling day",
      kind: "number",
      help: "Measured model tokens in a rolling 24 hours, not a number of questions.",
    }),
  ),
});

const unavailableChoiceSchema = outsideChoiceSchema.extend({
  outsideAccess: outsideField(false),
});
const unavailableGuest = "Guest rooms are not available right now";

const guestStateLabels = {
  preparing: "Guest room: being prepared",
  ready: "Guest room: ready",
  needs_update: "Guest room: this Computer needs an update",
  none: "Guest room: not running",
} as const satisfies Readonly<
  Record<NonNullable<GuestRoomView["state"]>, string>
>;
const usageNumber = new Intl.NumberFormat("en");

function GuestRoomFacts({
  guestRoom,
}: Readonly<{ guestRoom: GuestRoomView | undefined }>) {
  return (
    <div className="grid gap-xs text-sm">
      <p role="status">
        {guestRoom?.state === undefined
          ? "Guest room: status unavailable"
          : guestStateLabels[guestRoom.state]}
      </p>
      <p>Web calls: 10 per answer.</p>
    </div>
  );
}

/**
 * Draw this in the trusted host, never accept a choice from an App.
 * The host supplies the saved channel and rechecks the owner when saving.
 */
export type ChannelAccessProps = Readonly<{
  /** The saved access choice, absent for a new binding. */
  current: ChannelOutsideChoice | undefined;
  /** Undefined: this host has no binding budget. Null: none is set yet. */
  spend?: ChannelSpend | null | undefined;
  /** Host-measured readiness and usage; absent when unavailable. */
  guestRoom?: GuestRoomView | undefined;
  /** Whether this host offers guest rooms; absent or undefined defaults off. */
  guestRoomsAvailable?: boolean | undefined;
  /** Whether the host offers connection-based access. */
  connectionsAvailable: boolean;
  /** Save the owner's selected access and optional channel allowance. */
  onSave: (choice: ChannelOutsideChoice, spend?: ChannelSpend) => Promise<void>;
}>;

/** The one channel-access model, also used inside the trusted Discord connect form. */
export function useChannelOutsideAccessModel({
  current,
  spend,
  guestRoomsAvailable = false,
  onSave,
}: Pick<
  ChannelAccessProps,
  "current" | "spend" | "guestRoomsAvailable" | "onSave"
>) {
  const guestChoiceAvailable = guestRoomsAvailable || current === "guest-room";
  const model = useSchemaForm({
    schema: guestChoiceAvailable
      ? outsideChoiceSchema
      : unavailableChoiceSchema,
    defaultValues: {
      outsideAccess: current ?? "chat",
      ...(spend ?? suggestedSpend(current ?? "chat")),
    },
    onSubmit: async ({ outsideAccess, seats, tokensPerDay }) => {
      if (outsideAccess === "guest-room" && !guestChoiceAvailable)
        return { kind: "refused", error: unavailableGuest };
      if (outsideAccess === "guest-room" && spend === undefined)
        return {
          kind: "refused",
          error: "A guest room needs a channel allowance.",
        };
      try {
        await onSave(
          outsideAccess,
          spend === undefined ? undefined : { seats, tokensPerDay },
        );
        return { kind: "saved" };
      } catch (cause) {
        return {
          kind: "refused",
          error:
            cause instanceof Error && cause.message === unavailableGuest
              ? unavailableGuest
              : failureMessage("Couldn't change channel access", cause),
        };
      }
    },
  });
  const { form } = model;
  useEffect(() => {
    let choice = form.state.values.outsideAccess;
    let chosen = spend !== undefined && spend !== null;
    const subscription = form.store.subscribe(() => {
      // Suggestions are not owner edits; keep actual edits, including after save.
      chosen ||=
        form.getFieldMeta("seats")?.isTouched === true ||
        form.getFieldMeta("tokensPerDay")?.isTouched === true;
      const next = form.state.values.outsideAccess;
      if (next === choice) return;
      choice = next;
      if (chosen) return;
      const defaults = suggestedSpend(next);
      for (const name of ["seats", "tokensPerDay"] as const)
        form.setFieldValue(name, defaults[name], {
          dontUpdateMeta: true,
          dontValidate: true,
        });
    });
    return () => {
      subscription.unsubscribe();
    };
  }, [form, spend]);
  return model;
}

/** The trusted host's standalone owner window. */
export function ChannelOutsideAccessForm({
  current,
  spend,
  guestRoom,
  guestRoomsAvailable = false,
  connectionsAvailable,
  onSave,
}: ChannelAccessProps) {
  const model = useChannelOutsideAccessModel({
    current,
    spend,
    guestRoomsAvailable,
    onSave,
  });
  return (
    <div className="grid min-w-0 gap-sm">
      {current === undefined ? (
        <p>Already connected: keeps its previous access until you choose.</p>
      ) : null}
      <SchemaForm
        aria-label="Channel access"
        model={model}
        footer={
          <FormFooter error={model.error} divider={false}>
            <Button type="submit">Save access</Button>
          </FormFooter>
        }
      >
        <ChannelOutsideAccessFields
          model={model}
          spend={spend}
          guestRoom={guestRoom}
          guestRoomsAvailable={guestRoomsAvailable}
          connectionsAvailable={connectionsAvailable}
        />
      </SchemaForm>
    </div>
  );
}

/** The shared fields without a nested form; the host owns the outer submit. */
export function ChannelOutsideAccessFields({
  model,
  spend,
  guestRoom,
  guestRoomsAvailable = false,
  connectionsAvailable,
  disabled,
  compact = false,
}: Pick<
  ChannelAccessProps,
  "spend" | "guestRoom" | "guestRoomsAvailable" | "connectionsAvailable"
> &
  Readonly<{
    model: ReturnType<typeof useChannelOutsideAccessModel>;
    disabled?: boolean;
    /** Setup puts the choice first; detailed access guidance stays in the guide. */
    compact?: boolean;
  }>) {
  const fields = (
    <FormFields
      model={model}
      {...(disabled === undefined ? {} : { disabled })}
      names={
        spend === undefined
          ? ["outsideAccess"]
          : ["outsideAccess", "seats", "tokensPerDay"]
      }
    />
  );
  return (
    <div className="grid min-w-0 gap-sm">
      {compact ? fields : null}
      {!guestRoomsAvailable ? <p role="status">{unavailableGuest}</p> : null}
      <model.form.Subscribe selector={(state) => state.values.outsideAccess}>
        {(choice) =>
          compact ? (
            <div className="grid gap-xs text-sm">
              <p>
                {choice === "guest-room"
                  ? "A guest room keeps work away from Home and other Team resources. Strangers sharing a room can read one another’s files."
                  : choice === "everything"
                    ? "Everything opens the Agent’s tools, files, memory and other conversations. Strangers can change its lasting instructions; use a separate Team. " +
                      (connectionsAvailable
                        ? "Its connections also open."
                        : "OpenAPI and MCP connections stay unavailable.")
                    : "Chat only: no tools or files. The two notes choices also work like Chat only for now."}
              </p>
              {choice === "guest-room" ? (
                <GuestRoomFacts guestRoom={guestRoom} />
              ) : null}
            </div>
          ) : choice === "guest-room" ? (
            <div className="grid gap-sm text-sm">
              <p>
                They can ask it to look things up and work in a small room of
                its own. They cannot reach its Home, your other Agents, Apps,
                conversations or computers.
              </p>
              <p>
                Only the Team owner, signed in here, can choose a guest room.
              </p>
              <p>
                New guest rooms start with 4 simultaneous model calls and
                100,000 tokens per rolling day. You can change these limits.
              </p>
              <GuestRoomFacts guestRoom={guestRoom} />
            </div>
          ) : (
            <div className="grid gap-sm text-sm">
              <p>
                Chat only lets people talk to the Agent
                {connectionsAvailable ? "" : " and ask for a person"}, without
                using its tools. Everything opens its tools and files, using its
                existing permissions. Full access still applies. People outside
                can also change this Agent's lasting instructions.
              </p>
              <p>
                With Everything, strangers can read and change the Agent's
                memory notes on Home.
              </p>
              <p>
                {connectionsAvailable
                  ? "Everything also opens the Agent's connections."
                  : "OpenAPI and MCP connections stay unavailable to outside chats on the Hub, even with Everything."}{" "}
                Outside work never opens windows on a Team member's screen.
              </p>
              <p>
                The two dedicated notes choices are not available yet and still
                work like Chat only.
              </p>
            </div>
          )
        }
      </model.form.Subscribe>
      <p className="text-sm">{OUTSIDE_INSTRUCTIONS_NOTICE}</p>
      {!compact && spend === null ? (
        <p className="text-sm">
          No channel allowance is set yet. These suggested numbers apply when
          you save.
        </p>
      ) : null}
      {spend !== undefined ? (
        <p className="text-sm">
          {compact
            ? "Model-token limit, not a dollar cap; Computers and other tools cost extra."
            : "This is not a dollar cap. Computer charges and other billable tools are not covered by the model-token allowance."}
        </p>
      ) : null}

      {!compact ? fields : null}
      {spend !== undefined ? (
        <p className="text-sm" role="status">
          {guestRoom?.tokensToday === undefined
            ? "Token usage unavailable."
            : `Tokens used in the last 24 hours: ${usageNumber.format(guestRoom.tokensToday)}`}
        </p>
      ) : null}
    </div>
  );
}
