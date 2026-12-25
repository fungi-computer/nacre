import { Button } from "@fungi.computer/caps/components/button";
import { FormFooter } from "@fungi.computer/caps/components/field";
import {
  FormFields,
  SchemaForm,
  field,
  useSchemaForm,
} from "@fungi.computer/caps/form";
import { useState } from "react";
import * as z from "zod";

/** What the owner submits to connect one MCP server. */
export type ConnectionDraft = Readonly<{
  name: string;
  url: string;
  bearer: string | null;
  /** Sign in at the server instead of pasting a token; the client is optional. */
  oauth?: Readonly<{
    clientId?: string | undefined;
    clientSecret?: string | undefined;
  }>;
}>;
/** Where to send the owner to finish signing in, when the server asked for it. */
export const connectionAddedSchema = z.object({
  authorizeUrl: z.string().nullable(),
});

/** Another connection has this name; the form says so at the name. */
export class ConnectionNameTaken extends Error {
  override readonly name = "ConnectionNameTaken";
  constructor(options?: ErrorOptions) {
    super("This name is already used. Choose another.", options);
  }
}

const nameField = z
  .string()
  .regex(
    /^[a-z][a-z0-9_]{0,31}$/u,
    "Lowercase letters, digits and _, starting with a letter",
  )
  .meta(
    field({
      label: "Name",
      help: "The Agent calls its tools as env.mcp.<name>.",
      maxLength: 32,
      placeholder: "linear",
    }),
  );
const urlField = z
  .string()
  .max(2_048)
  .refine(
    (value) => URL.canParse(value) && new URL(value).protocol === "https:",
    "Use the server's https:// address",
  )
  .meta(
    field({
      label: "Server URL",
      kind: "url",
      placeholder: "https://mcp.example.com/mcp",
    }),
  );
const withOAuth = ({ signIn }: { signIn?: unknown }) => signIn === "oauth";
const schema = z.object({
  name: nameField,
  url: urlField,
  signIn: z.enum(["token", "oauth"]).meta(
    field({
      label: "Authorization",
      kind: "select",
      options: {
        token: "Bearer token, or none",
        oauth: "Sign in with OAuth",
      },
    }),
  ),
  bearer: z
    .string()
    .max(4_096)
    .meta(
      field({
        label: "Bearer token",
        help: "Optional: only if the server asks for one.",
        kind: "secret",
        when: (values) => !withOAuth(values),
      }),
    ),
  clientId: z
    .string()
    .max(512)
    .meta(
      field({
        label: "Client ID",
        help: "Optional: your own OAuth app. Otherwise the server registers one.",
        when: withOAuth,
      }),
    ),
  clientSecret: z
    .string()
    .max(4_096)
    .meta(
      field({
        label: "Client secret",
        help: "Optional: sealed by this host.",
        kind: "secret",
        when: withOAuth,
      }),
    ),
});
const given = (value: string) => (value.length > 0 ? value : undefined);
const draftOf = ({
  name,
  url,
  signIn,
  bearer,
  clientId,
  clientSecret,
}: z.output<typeof schema>): ConnectionDraft =>
  signIn === "oauth"
    ? {
        name,
        url,
        bearer: null,
        oauth: {
          clientId: given(clientId),
          clientSecret: given(clientSecret),
        },
      }
    : { name, url, bearer: given(bearer) ?? null };

/** Add a connection; a host with no sign-in page offers a token or none. */
export function AddConnection({
  onAdd,
  signIn,
  onSignIn,
  onCancel,
}: {
  onAdd: (draft: ConnectionDraft) => Promise<void>;
  signIn: boolean;
  /** Called from the press itself when a complete form asks to sign in. */
  onSignIn?: () => void;
  /** Set where the form is a window of its own. */
  onCancel?: () => void;
}) {
  const [pending, setPending] = useState(false);
  const model = useSchemaForm({
    schema,
    defaultValues: {
      name: "",
      url: "",
      signIn: "token",
      bearer: "",
      clientId: "",
      clientSecret: "",
    },
    onSubmit: async (value) => {
      setPending(true);
      try {
        await onAdd(draftOf(value));
        return { kind: "saved" };
      } catch (cause) {
        if (cause instanceof ConnectionNameTaken)
          return { kind: "refused", fields: { name: cause.message } };
        return {
          kind: "refused",
          error:
            cause instanceof Error
              ? cause.message
              : "The connection could not be added.",
        };
      } finally {
        setPending(false);
      }
    },
  });
  return (
    <SchemaForm
      model={model}
      onSubmitCapture={() => {
        const { success, data } = schema.safeParse(model.form.state.values);
        if (success && data.signIn === "oauth" && !pending) onSignIn?.();
      }}
      layout="columns"
      aria-label="Add remote MCP server"
      disabled={pending}
      footer={
        <FormFooter divider={false} error={model.error}>
          {onCancel === undefined ? null : (
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={onCancel}
            >
              Cancel
            </Button>
          )}
          <Button type="submit" disabled={pending}>
            {pending ? "Connecting…" : "Add service"}
          </Button>
        </FormFooter>
      }
    >
      <FormFields
        model={model}
        names={[
          "name",
          "url",
          ...(signIn ? (["signIn"] as const) : []),
          "bearer",
          "clientId",
          "clientSecret",
        ]}
        layout="columns"
      />
    </SchemaForm>
  );
}
