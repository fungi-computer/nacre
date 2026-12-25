import { Button } from "@fungi.computer/caps/components/button";
import { Checkbox } from "@fungi.computer/caps/components/checkbox";
import {
  Field,
  FieldSet,
  FormFooter,
} from "@fungi.computer/caps/components/field";
import { Input } from "@fungi.computer/caps/components/input";
import {
  FormFields,
  SchemaForm,
  field,
  useSchemaForm,
  type FieldRenderProps,
} from "@fungi.computer/caps/form";
import { useMemo, useState, type ChangeEvent } from "react";
import * as z from "zod";
import {
  VaultRefusal,
  vaultMethods as methods,
  type VaultDestination,
  type VaultMethod,
  type VaultModelKeyDraft,
  type VaultPlacement,
  type VaultSecretDraft,
  type VaultView,
} from "./vault-contract.js";

// The forms that take a value. The page draws them itself, or its host does in
// a window of its own, so a value typed there never reaches the page.

/** Where a form of this page says how it went. */
export type Notice = Readonly<{
  error: (message: string) => void;
  done: (message: string) => void;
}>;
/** A refusal the host put in words, or the page's own sentence. */
export const failure = (cause: unknown, fallback: string) =>
  cause instanceof VaultRefusal ? cause.message : fallback;

/** One through eight rules per secret (adr-vault-v1). */
const destinationLimit = 8;
/** One choice in a short multi-select: a Caps checkbox and its name. */
export function Choice({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <label className="tourtois-vault-choice">
      <Checkbox checked={checked} disabled={disabled} onChange={onChange} />
      <span>{label}</span>
    </label>
  );
}

/**
 * A value field with no way to show what was typed: a write-only password
 * input. The Vault never offers a reveal, even of the draft.
 */
function writeOnly(props: FieldRenderProps<string>) {
  return (
    <Input
      id={props.id}
      name={props.name}
      type="password"
      autoComplete="off"
      spellCheck={false}
      className="caps-field-secret"
      aria-describedby={props["aria-describedby"]}
      aria-invalid={props["aria-invalid"]}
      disabled={props.disabled}
      value={props.value}
      onBlur={props.onBlur}
      onChange={(event) => {
        props.onChange(event.currentTarget.value);
      }}
    />
  );
}

/** Where each provider hands out keys; it opens in a tab of its own. */
const keyPages: ReadonlyMap<string, string> = new Map([
  ["anthropic", "https://console.anthropic.com/settings/keys"],
  ["openai", "https://platform.openai.com/api-keys"],
  ["openrouter", "https://openrouter.ai/keys"],
  ["google", "https://aistudio.google.com/apikey"],
  ["groq", "https://console.groq.com/keys"],
]);

/**
 * Store one model key: its provider, its name and the key. To `connect` one,
 * the provider and the key are enough: it goes by the provider's name, and
 * who may use it is the host's to say (the first of `scopes`).
 */
export function AddModelKey({
  purpose = "store",
  providers,
  offered,
  scopes,
  notice,
  onCancel,
  onAdd,
}: {
  purpose?: "store" | "connect";
  providers: VaultView["providers"];
  /** The scopes this host offers; the viewer may manage only `scopes`. */
  offered: VaultView["scopes"];
  scopes: readonly ("user" | "team")[];
  notice: Notice;
  /** Absent while the form is the only way forward (an empty list). */
  onCancel: (() => void) | undefined;
  onAdd: (draft: VaultModelKeyDraft) => Promise<void>;
}) {
  const connecting = purpose === "connect";
  const choice = (id: string) => providers.find((item) => item.id === id);
  const schema = useMemo(
    () =>
      z.object({
        provider: z.string().meta(
          field({
            label: "Provider",
            kind: "select",
            options: Object.fromEntries(
              providers.map((item) => [item.id, item.label]),
            ),
          }),
        ),
        scope: z.enum(["user", "team"]).meta(
          field({
            label: "Who can use it",
            kind: "radio",
            options: {
              user: {
                label: "Just me",
                description:
                  "You and your own Agents. If someone else in the Team messages one of your Agents, it uses this key too.",
                disabled: !scopes.includes("user"),
              },
              team: {
                label: "The whole Team",
                description: "Every Agent in this Team.",
                disabled: !scopes.includes("team"),
              },
            },
          }),
        ),
        label: z
          .string()
          .trim()
          .min(connecting ? 0 : 1, "Name this key")
          .max(64)
          .meta(
            field({
              label: "Name",
              maxLength: 64,
              placeholder: "Work key",
            }),
          ),
        accountId: z
          .string()
          .max(32)
          .meta(
            field({
              label: "Account ID",
              help: "Find this in your Cloudflare dashboard. The token needs Workers AI access for this account.",
              maxLength: 32,
            }),
          ),
        baseUrl: z
          .string()
          .max(2048)
          .meta(
            field({
              label: "Base URL",
              placeholder: "https://llm.example.com/v1",
            }),
          ),
        apiKey: z
          .string()
          .min(1, "Paste the key")
          .max(16_384)
          .meta(
            field({
              label: "API key",
              render: writeOnly,
            }),
          ),
      }),
    [connecting, providers, scopes],
  );
  const [pending, setPending] = useState(false);
  const blank = {
    provider: providers[0]?.id ?? "",
    scope: scopes[0] ?? "user",
    label: "",
    accountId: "",
    baseUrl: "",
    apiKey: "",
  };
  const model = useSchemaForm({
    schema,
    defaultValues: blank,
    onSubmit: async (value) => {
      const provider = choice(value.provider);
      if (
        provider?.accountId === true &&
        !/^[a-f0-9]{32}$/u.test(value.accountId)
      )
        return {
          kind: "refused",
          fields: {
            accountId: "Enter your 32-character Cloudflare account ID.",
          },
        };
      if (provider?.baseUrl === true && !URL.canParse(value.baseUrl))
        return {
          kind: "refused",
          fields: { baseUrl: "Enter the server's https:// address." },
        };
      setPending(true);
      try {
        await onAdd({
          provider: value.provider,
          scope: value.scope,
          label: value.label || (provider?.label ?? value.provider),
          apiKey: value.apiKey,
          accountId: provider?.accountId === true ? value.accountId : undefined,
          baseUrl: provider?.baseUrl === true ? value.baseUrl : undefined,
        });
        return { kind: "saved", values: blank };
      } catch (cause) {
        notice.error(failure(cause, "The model key could not be stored."));
        return { kind: "refused" };
      } finally {
        setPending(false);
      }
    },
  });
  return (
    <SchemaForm
      model={model}
      layout="columns"
      aria-label={connecting ? "Connect a model" : "Add model key"}
      disabled={pending}
      footer={
        <FormFooter divider={false}>
          {onCancel === undefined ? null : (
            <Button type="button" variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          )}
          <Button type="submit" disabled={pending}>
            {pending ? "Checking…" : connecting ? "Connect" : "Add model key"}
          </Button>
        </FormFooter>
      }
    >
      <model.form.Subscribe selector={(state) => state.values.provider}>
        {(provider) => {
          const keyPage = keyPages.get(provider);
          return (
            <>
              <FormFields
                model={model}
                names={[
                  "provider",
                  ...(offered.length > 1 && !connecting
                    ? (["scope"] as const)
                    : []),
                  ...(connecting ? [] : (["label"] as const)),
                  ...(choice(provider)?.accountId === true
                    ? (["accountId"] as const)
                    : []),
                  ...(choice(provider)?.baseUrl === true
                    ? (["baseUrl"] as const)
                    : []),
                  "apiKey",
                ]}
                layout="columns"
              />
              {connecting && keyPage !== undefined ? (
                <a
                  className="link text-sm"
                  href={keyPage}
                  target="_blank"
                  rel="noreferrer"
                >
                  Get a key from {choice(provider)?.label}
                </a>
              ) : null}
            </>
          );
        }}
      </model.form.Subscribe>
    </SchemaForm>
  );
}

/** A new value for something already stored. */
export function ReplaceValue({
  name,
  hint,
  notice,
  onCancel,
  onRotate,
}: {
  name: string;
  hint: string;
  notice: Notice;
  onCancel: () => void;
  onRotate: (value: string) => Promise<void>;
}) {
  const schema = useMemo(
    () =>
      z.object({
        value: z
          .string()
          .min(1, "Paste the new value")
          .max(16_384)
          .meta(
            field({
              label: "New value",
              help: hint,
              render: writeOnly,
            }),
          ),
      }),
    [hint],
  );
  const [pending, setPending] = useState(false);
  const model = useSchemaForm({
    schema,
    defaultValues: { value: "" },
    onSubmit: async ({ value }) => {
      setPending(true);
      try {
        await onRotate(value);
        return { kind: "saved", values: { value: "" } };
      } catch (cause) {
        notice.error(failure(cause, `${name} could not be replaced.`));
        return { kind: "refused" };
      } finally {
        setPending(false);
      }
    },
  });
  return (
    <SchemaForm
      model={model}
      aria-label={`New value for ${name}`}
      disabled={pending}
      footer={
        <FormFooter divider={false}>
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? "Replacing…" : "Replace value"}
          </Button>
        </FormFooter>
      }
    />
  );
}

/** One site row being edited; `key` names the row, never the site. */
type DestinationDraft = {
  key: string;
  host: string;
  pathPrefix: string;
  methods: VaultMethod[];
};
let draftSerial = 0;
const draftKey = () => {
  draftSerial += 1;
  return `site-${String(draftSerial)}`;
};
/** An empty site row. */
const blankDestination = (): DestinationDraft => ({
  key: draftKey(),
  host: "",
  pathPrefix: "",
  methods: ["GET", "POST"],
});
/** A stored site as a row to edit. */
const draftOf = (destination: VaultDestination): DestinationDraft => ({
  key: draftKey(),
  host: destination.host,
  pathPrefix: destination.pathPrefix ?? "",
  methods: [...destination.methods],
});

type SitesResult =
  | { kind: "sites"; destinations: VaultDestination[] }
  | { kind: "refused"; reason: string };
const refused = (reason: string): SitesResult => ({ kind: "refused", reason });

/** Exact hosts only: the owner's sites, checked again by the server. */
function destinationsFrom(drafts: readonly DestinationDraft[]): SitesResult {
  if (drafts.length === 0) return refused("Bind it to at least one site.");
  const out: VaultDestination[] = [];
  for (const draft of drafts) {
    const host = draft.host.trim().toLowerCase();
    if (host.length === 0)
      return refused("Enter each site's host, like api.stripe.com.");
    if (host.includes("*") || host.includes("/") || host.includes(":"))
      return refused(
        "Enter an exact host, like api.stripe.com, with no wildcard, scheme or port.",
      );
    if (draft.methods.length === 0)
      return refused(`Choose at least one method for ${host}.`);
    const pathPrefix = draft.pathPrefix.trim();
    if (pathPrefix.length > 0 && !pathPrefix.startsWith("/"))
      return refused(`Start the path for ${host} with /.`);
    const destination: VaultDestination = { host, methods: draft.methods };
    if (pathPrefix.length > 0) destination.pathPrefix = pathPrefix;
    out.push(destination);
  }
  return { kind: "sites", destinations: out };
}

/** The sites a secret may be sent to. */
function DestinationsEditor({
  value,
  onChange,
  disabled,
}: {
  value: readonly DestinationDraft[];
  onChange: (next: DestinationDraft[]) => void;
  disabled: boolean;
}) {
  const update = (index: number, patch: Partial<DestinationDraft>) => {
    onChange(
      value.map((draft, at) => (at === index ? { ...draft, ...patch } : draft)),
    );
  };
  return (
    <div className="tourtois-vault-destinations">
      {value.map((draft, index) => {
        const which = value.length > 1 ? ` ${String(index + 1)}` : "";
        return (
          <FieldSet
            key={draft.key}
            legend={`Site${which}`}
            disabled={disabled}
            className="tourtois-vault-destination"
          >
            <Field label="Host" description="Exact host, like api.stripe.com.">
              <Input
                value={draft.host}
                autoComplete="off"
                spellCheck={false}
                placeholder="api.example.com"
                onChange={(event) => {
                  update(index, { host: event.currentTarget.value });
                }}
              />
            </Field>
            <Field
              label="Path"
              optional
              description="Only paths that start with this."
            >
              <Input
                value={draft.pathPrefix}
                autoComplete="off"
                spellCheck={false}
                placeholder="/v1/"
                onChange={(event) => {
                  update(index, { pathPrefix: event.currentTarget.value });
                }}
              />
            </Field>
            <div
              role="group"
              aria-label={`Methods for site${which}`}
              className="tourtois-vault-choices tourtois-vault-methods"
            >
              {methods.map((method) => (
                <Choice
                  key={method}
                  label={method}
                  checked={draft.methods.includes(method)}
                  onChange={(event) => {
                    const on = event.currentTarget.checked;
                    update(index, {
                      methods: methods.filter((item) =>
                        item === method ? on : draft.methods.includes(item),
                      ),
                    });
                  }}
                />
              ))}
            </div>
            {value.length > 1 ? (
              <div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    onChange(value.filter((_, at) => at !== index));
                  }}
                >
                  Remove site{which}
                </Button>
              </div>
            ) : null}
          </FieldSet>
        );
      })}
      {value.length < destinationLimit ? (
        <div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() => {
              onChange([...value, blankDestination()]);
            }}
          >
            Add another site
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Change the sites a stored secret may be sent to. */
export function SitesForm({
  initial,
  disabled,
  notice,
  onCancel,
  onSave,
}: {
  initial: readonly VaultDestination[];
  disabled: boolean;
  notice: Notice;
  /** Set where the form is a window of its own. */
  onCancel?: () => void;
  onSave: (destinations: VaultDestination[]) => Promise<void>;
}) {
  const [drafts, setDrafts] = useState<DestinationDraft[]>(() =>
    initial.length === 0 ? [blankDestination()] : initial.map(draftOf),
  );
  const [pending, setPending] = useState(false);
  return (
    <form
      className="tourtois-vault-sites"
      aria-label="Sites it may be sent to"
      onSubmit={(event) => {
        event.preventDefault();
        const sites = destinationsFrom(drafts);
        if (sites.kind === "refused") {
          notice.error(sites.reason);
          return;
        }
        setPending(true);
        void onSave(sites.destinations).finally(() => {
          setPending(false);
        });
      }}
    >
      <DestinationsEditor
        value={drafts}
        onChange={setDrafts}
        disabled={disabled || pending}
      />
      {disabled ? null : (
        <FormFooter divider={false}>
          {onCancel === undefined ? null : (
            <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
              Cancel
            </Button>
          )}
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? "Saving…" : "Save sites"}
          </Button>
        </FormFooter>
      )}
    </form>
  );
}

const placementKinds = {
  bearer: "Authorization: Bearer",
  basic: "Basic sign-in (user:password)",
  header: "A named header",
  query: "A query parameter",
} as const;

/** Store one secret: its sites, how it is sent and its value. */
export function AddSecret({
  notice,
  onCancel,
  onAdd,
}: {
  notice: Notice;
  /** Absent while the form is the only way forward (an empty list). */
  onCancel: (() => void) | undefined;
  onAdd: (draft: VaultSecretDraft) => Promise<void>;
}) {
  const schema = useMemo(
    () =>
      z.object({
        label: z
          .string()
          .trim()
          .min(1, "Name this secret")
          .max(128)
          .meta(
            field({
              label: "Name",
              placeholder: "Stripe",
              maxLength: 128,
            }),
          ),
        name: z
          .string()
          .regex(
            /^[a-z][a-z0-9_]{0,31}$/u,
            "Lowercase letters, digits and _, starting with a letter",
          )
          .meta(
            field({
              label: "Reference",
              placeholder: "stripe",
              maxLength: 32,
              help: "How commands refer to it. Lowercase letters, digits and _.",
            }),
          ),
        placement: z.enum(["bearer", "basic", "header", "query"]).meta(
          field({
            label: "Sent as",
            kind: "select",
            options: placementKinds,
          }),
        ),
        field: z
          .string()
          .max(64)
          .meta(
            field({
              label: "Header or parameter",
              placeholder: "X-Api-Key",
              maxLength: 64,
            }),
          ),
        secret: z
          .string()
          .min(1, "Paste the value")
          .max(16_384)
          .meta(
            field({
              label: "Value",
              help: "Stored sealed and never shown again.",
              render: writeOnly,
            }),
          ),
      }),
    [],
  );
  const [drafts, setDrafts] = useState<DestinationDraft[]>(() => [
    blankDestination(),
  ]);
  const [pending, setPending] = useState(false);
  const blank = {
    label: "",
    name: "",
    placement: "bearer" as const,
    field: "",
    secret: "",
  };
  const model = useSchemaForm({
    schema,
    defaultValues: blank,
    onSubmit: async (value) => {
      const sites = destinationsFrom(drafts);
      if (sites.kind === "refused") {
        notice.error(sites.reason);
        return { kind: "refused" };
      }
      const destinations = sites.destinations;
      const named = value.placement === "header" || value.placement === "query";
      if (named && !/^[A-Za-z0-9_.-]{1,64}$/u.test(value.field))
        return {
          kind: "refused",
          fields: { field: "Name the header or parameter it goes in." },
        };
      const placement: VaultPlacement =
        value.placement === "header"
          ? { header: value.field }
          : value.placement === "query"
            ? { query: value.field }
            : value.placement;
      setPending(true);
      try {
        await onAdd({
          name: value.name,
          label: value.label,
          destinations,
          placement,
          secret: value.secret,
        });
        return { kind: "saved", values: blank };
      } catch (cause) {
        notice.error(failure(cause, "The secret could not be stored."));
        return { kind: "refused" };
      } finally {
        setPending(false);
      }
    },
  });
  return (
    <SchemaForm
      model={model}
      layout="columns"
      aria-label="Add secret"
      disabled={pending}
      footer={
        <FormFooter divider={false}>
          {onCancel === undefined ? null : (
            <Button type="button" variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          )}
          <Button type="submit" disabled={pending}>
            {pending ? "Storing…" : "Add secret"}
          </Button>
        </FormFooter>
      }
    >
      <FormFields model={model} names={["label", "name"]} layout="columns" />
      <DestinationsEditor
        value={drafts}
        onChange={setDrafts}
        disabled={pending}
      />
      <model.form.Subscribe selector={(state) => state.values.placement}>
        {(placement) => (
          <FormFields
            model={model}
            names={[
              "placement",
              ...(placement === "header" || placement === "query"
                ? (["field"] as const)
                : []),
              "secret",
            ]}
            layout="columns"
          />
        )}
      </model.form.Subscribe>
    </SchemaForm>
  );
}
