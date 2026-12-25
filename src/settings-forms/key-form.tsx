import { Button } from "@fungi.computer/caps/components/button";
import { Checkbox } from "@fungi.computer/caps/components/checkbox";
import { DataList, DataRow } from "@fungi.computer/caps/components/data-list";
import { Disclosure } from "@fungi.computer/caps/components/disclosure";
import { FieldSet, FormFooter } from "@fungi.computer/caps/components/field";
import {
  CheckKey,
  CheckKeys,
} from "@fungi.computer/caps/components/icon-checkbox";
import { Input } from "@fungi.computer/caps/components/input";
import {
  SchemaForm,
  field,
  useSchemaForm,
  useSchemaFormStatus,
} from "@fungi.computer/caps/form";
import type { Grant } from "@fungi.computer/ear-tag/grants";
import type { IssueKeyInput } from "@fungi.computer/ear-tag/keys";
import { Sigil, type SigilName } from "@fungi.computer/sigils";
import { useState, type ComponentType, type ReactNode } from "react";
import * as z from "zod";

// The two forms of a key. A host with a window of its own draws them there, so
// the page never decides what a key may do.

export type KeyTargetOption = Readonly<{ id: string; name: string }>;
/** Presentation supplied by the host, not another capability catalog. */
export type KeyGrantOption = Readonly<{
  capability: string;
  label: string;
  /** The grant's Sigil on its check key; a lock when absent. */
  icon?: SigilName;
  /** One quiet line under the label, such as "Owner only". */
  hint?: string;
  /** The area a long list files it under; a host with a short list omits it. */
  area?: Readonly<{ name: string; access: "read" | "change" }>;
  /** Omit for capabilities which have no selected-target form. */
  targets?: readonly KeyTargetOption[];
}>;
export type KeyIssueDraft = Pick<
  IssueKeyInput<string>,
  "name" | "grants" | "expiresAt"
>;
export type KeyGrantPreviewProps = Readonly<{
  grants: readonly Grant[];
  onReady: (ready: boolean) => void;
}>;
type GrantChoices = Readonly<{
  grants: readonly Grant[];
  onChange: (grants: readonly Grant[]) => void;
  options: readonly KeyGrantOption[];
  disabled: boolean;
}>;

/** The grants after every given capability is switched on, or off. */
function withCapabilities(
  grants: readonly Grant[],
  options: readonly KeyGrantOption[],
  on: boolean,
): readonly Grant[] {
  const names = new Set(options.map((option) => option.capability));
  if (!on) return grants.filter((grant) => !names.has(grant.capability));
  const held = new Set(grants.map((grant) => grant.capability));
  return [
    ...grants,
    ...[...names]
      .filter((capability) => !held.has(capability))
      .map((capability) => ({ capability, targets: { kind: "all" as const } })),
  ];
}

const accessNames = { read: "Read", change: "Change" } as const;

/**
 * What a key may do. A long list is one row per area with Read and Change, and
 * keeps every single grant, and its targets, behind one line for exact choices.
 */
function GrantEditor(props: GrantChoices) {
  const { grants, onChange, options, disabled } = props;
  const [exact, setExact] = useState(() =>
    grants.some((grant) => grant.targets.kind === "selected"),
  );
  const areas = [...new Set(options.flatMap(({ area }) => area?.name ?? []))];
  if (areas.length === 0) return <ExactGrants {...props} />;
  const held = new Set(grants.map((grant) => grant.capability));
  const choose = (chosen: readonly KeyGrantOption[]) => {
    onChange(withCapabilities([], chosen, true));
  };
  return (
    <section
      className="tourtois-settings-group"
      aria-label="What this key may do"
    >
      <header className="tourtois-settings-group-head">
        <h3>What this key may do</h3>
        <div className="tourtois-settings-group-aside">
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={disabled}
            onClick={() => {
              choose(options.filter(({ area }) => area?.access === "read"));
            }}
          >
            Read everything
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={disabled}
            onClick={() => {
              choose(options);
            }}
          >
            Full access
          </Button>
        </div>
      </header>
      <DataList
        density="compact"
        className="tourtois-key-areas"
        aria-label="What this key may do"
      >
        {areas.map((name) => (
          <DataRow key={name}>
            <span>{name}</span>
            {(["read", "change"] as const).map((access) => {
              const part = options.filter(
                ({ area }) => area?.name === name && area.access === access,
              );
              if (part.length === 0) return null;
              const on = part.filter((option) => held.has(option.capability));
              return (
                <label key={access} className="tourtois-vault-choice">
                  <Checkbox
                    name={`area:${name}:${access}`}
                    aria-label={`${name}: ${accessNames[access]}`}
                    checked={on.length === part.length}
                    indeterminate={on.length > 0 && on.length < part.length}
                    disabled={disabled}
                    onChange={(event) => {
                      onChange(
                        withCapabilities(
                          grants,
                          part,
                          event.currentTarget.checked,
                        ),
                      );
                    }}
                  />
                  <span>{accessNames[access]}</span>
                </label>
              );
            })}
          </DataRow>
        ))}
      </DataList>
      <div className="tourtois-settings-group-body">
        <Disclosure
          size="row"
          open={exact}
          onOpenChange={setExact}
          summary="Exact permissions"
          trailing={`${String(grants.length)} of ${String(options.length)}`}
        >
          <ExactGrants {...props} />
        </Disclosure>
      </div>
    </section>
  );
}

/** Every grant on its own, then what each chosen one may reach. */
function ExactGrants({ grants, onChange, options, disabled }: GrantChoices) {
  return (
    <FieldSet
      legend="Grants"
      layout="columns"
      disabled={disabled}
      className="tourtois-key-grants"
    >
      <CheckKeys>
        {options.map((option) => (
          <CheckKey
            key={option.capability}
            name={"cap:" + option.capability}
            label={option.label}
            icon={<Sigil name={option.icon ?? "restricted"} />}
            hint={option.hint}
            checked={grants.some(
              (current) => current.capability === option.capability,
            )}
            onChange={(event) => {
              onChange(
                event.currentTarget.checked
                  ? [
                      ...grants,
                      {
                        capability: option.capability,
                        targets: { kind: "all" },
                      },
                    ]
                  : grants.filter(
                      (current) => current.capability !== option.capability,
                    ),
              );
            }}
          />
        ))}
      </CheckKeys>
      {options.map((option) => {
        const grant = grants.find(
          (current) => current.capability === option.capability,
        );
        if (grant === undefined || option.targets === undefined) return null;
        const replace = (targets: Grant["targets"]) => {
          onChange(
            grants.map((current) =>
              current.capability === option.capability
                ? { ...current, targets }
                : current,
            ),
          );
        };
        return (
          <div
            key={option.capability}
            role="group"
            aria-label={`${option.label} targets`}
            className="tourtois-key-targets"
          >
            <p className="tourtois-key-targets-label">{option.label}</p>
            <CheckKeys>
              <CheckKey
                name={"all:" + option.capability}
                label="All targets"
                hint="Current and future"
                checked={grant.targets.kind === "all"}
                onChange={(event) => {
                  replace(
                    event.currentTarget.checked
                      ? { kind: "all" }
                      : { kind: "selected", ids: [] },
                  );
                }}
              />
              {grant.targets.kind === "selected"
                ? option.targets.map((target) => (
                    <CheckKey
                      key={target.id}
                      name={option.capability + ":" + target.id}
                      label={target.name}
                      checked={
                        grant.targets.kind === "selected" &&
                        grant.targets.ids.includes(target.id)
                      }
                      onChange={(event) => {
                        const ids =
                          grant.targets.kind === "selected"
                            ? grant.targets.ids
                            : [];
                        replace({
                          kind: "selected",
                          ids: event.currentTarget.checked
                            ? [...ids, target.id]
                            : ids.filter((id) => id !== target.id),
                        });
                      }}
                    />
                  ))
                : null}
            </CheckKeys>
            {grant.targets.kind === "selected" &&
            option.targets.length === 0 ? (
              <p className="tourtois-settings-empty">No targets available.</p>
            ) : null}
            {grant.targets.kind === "selected"
              ? grant.targets.ids
                  .filter(
                    (id) => !option.targets?.some((target) => target.id === id),
                  )
                  .map((id) => (
                    <p key={id} className="tourtois-settings-empty">
                      Unavailable target: {id}
                    </p>
                  ))
              : null}
          </div>
        );
      })}
      {grants
        .filter(
          (grant) =>
            !options.some((option) => option.capability === grant.capability),
        )
        .map((grant) => (
          <div key={grant.capability}>
            <p>{grant.capability} is no longer offered by this host.</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                onChange(grants.filter((current) => current !== grant));
              }}
            >
              Remove {grant.capability}
            </Button>
          </div>
        ))}
    </FieldSet>
  );
}

function GrantDraft({
  Preview,
  options,
  initial,
  disabled = false,
  children,
}: {
  Preview: ComponentType<KeyGrantPreviewProps> | undefined;
  options: readonly KeyGrantOption[];
  initial: readonly Grant[];
  disabled?: boolean;
  children: (grants: readonly Grant[], ready: boolean) => ReactNode;
}) {
  const [grants, setGrants] = useState(initial);
  const [review, setReview] = useState<{
    grants: readonly Grant[];
    ready: boolean;
  } | null>(null);
  const valid =
    grants.length > 0 &&
    grants.every((grant) =>
      options.some((option) => option.capability === grant.capability),
    ) &&
    !grants.some(
      (grant) =>
        grant.targets.kind === "selected" && grant.targets.ids.length === 0,
    );
  const ready =
    valid &&
    (Preview === undefined || (review?.grants === grants && review.ready));
  return (
    <>
      <GrantEditor
        grants={grants}
        onChange={setGrants}
        options={options}
        disabled={disabled}
      />
      {Preview ? (
        <Preview
          grants={grants}
          onReady={(ready) => {
            setReview((current) =>
              current?.grants === grants && current.ready === ready
                ? current
                : { grants, ready },
            );
          }}
        />
      ) : null}
      {children(grants, ready)}
    </>
  );
}

/** A new key: what it may do, its name and when it ends. */
export function NewKeyForm({
  Preview,
  options,
  onIssue,
  ...form
}: {
  Preview: ComponentType<KeyGrantPreviewProps> | undefined;
  options: readonly KeyGrantOption[];
  onIssue: (draft: KeyIssueDraft) => Promise<void>;
  /** Whether a key must end some day. */
  expiry: "required" | "optional";
  submitLabel: string;
  onCancel?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <GrantDraft
      Preview={Preview}
      options={options}
      initial={[]}
      disabled={busy}
    >
      {(grants, ready) => (
        <IssueForm
          {...form}
          grants={grants}
          ready={ready}
          onIssue={async (draft) => {
            setBusy(true);
            try {
              await onIssue(draft);
            } finally {
              setBusy(false);
            }
          }}
        />
      )}
    </GrantDraft>
  );
}

function IssueForm({
  expiry: ends,
  submitLabel,
  onCancel,
  grants,
  ready,
  onIssue,
}: {
  grants: readonly Grant[];
  ready: boolean;
  onIssue: (draft: KeyIssueDraft) => Promise<void>;
  /** Whether a key must end some day. */
  expiry: "required" | "optional";
  submitLabel: string;
  onCancel?: () => void;
}) {
  const expiryValues: ["30", "90", "365", "custom", ..."never"[]] =
    ends === "required"
      ? ["30", "90", "365", "custom"]
      : ["30", "90", "365", "custom", "never"];
  const expiry = z.enum(expiryValues);
  const finiteExpiryOptions = {
    "30": "30 days",
    "90": "90 days",
    "365": "1 year",
    custom: "Custom date",
  };
  const schema = z.object({
    name: z
      .string()
      .trim()
      .min(1, "Give this key a name.")
      .max(128)
      .meta(
        field({
          label: "Name",
          required: true,
          maxLength: 128,
        }),
      ),
    expiry: expiry.meta(
      field({
        label: "Expires after",
        options:
          ends === "optional"
            ? { ...finiteExpiryOptions, never: "Never" }
            : finiteExpiryOptions,
      }),
    ),
    // Only a custom expiry asks for its date.
    customExpiry: z.string().meta(
      field<string>({
        label: "Custom expiry",
        when: (values) => values.expiry === "custom",
        render: (control) => (
          <Input
            type="datetime-local"
            id={control.id}
            name={control.name}
            aria-describedby={control["aria-describedby"]}
            aria-invalid={control["aria-invalid"]}
            disabled={control.disabled}
            value={control.value}
            onBlur={control.onBlur}
            onChange={(event) => {
              control.onChange(event.currentTarget.value);
            }}
          />
        ),
      }),
    ),
  });
  const model = useSchemaForm({
    schema,
    defaultValues: {
      name: "",
      expiry: ends === "required" ? "30" : "never",
      customExpiry: "",
    },
    onSubmit: async (value) => {
      if (!ready)
        return {
          kind: "refused",
          error: "Choose grants and finish their review before issuing.",
        };
      const expiresAt =
        value.expiry === "never"
          ? undefined
          : value.expiry === "custom"
            ? new Date(value.customExpiry).getTime()
            : Date.now() + Number(value.expiry) * 86_400_000;
      if (
        expiresAt !== undefined &&
        (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now())
      )
        return { kind: "refused", error: "Choose a finite future expiry." };
      try {
        const draft = { name: value.name, grants };
        await onIssue(
          expiresAt === undefined ? draft : { ...draft, expiresAt },
        );
        return { kind: "saved" };
      } catch (cause) {
        return {
          kind: "refused",
          error:
            cause instanceof Error
              ? cause.message
              : "The key could not be issued.",
        };
      }
    },
  });
  const { submitting } = useSchemaFormStatus(model);
  return (
    <SchemaForm
      model={model}
      layout="columns"
      aria-label="Issue a key"
      footer={
        <FormFooter divider={false} error={model.error}>
          {onCancel === undefined ? null : (
            <Button
              type="button"
              variant="ghost"
              disabled={submitting}
              onClick={onCancel}
            >
              Cancel
            </Button>
          )}
          <Button type="submit" disabled={!ready || submitting}>
            {submitLabel}
          </Button>
        </FormFooter>
      }
    />
  );
}

/** What a key may do, to change and save as a whole. */
export function KeyAccessForm({
  Preview,
  options,
  initial,
  disabled,
  onSave,
  onCancel,
}: {
  Preview: ComponentType<KeyGrantPreviewProps> | undefined;
  options: readonly KeyGrantOption[];
  /** What the key may do now. */
  initial: readonly Grant[];
  disabled: boolean;
  onSave: (grants: readonly Grant[]) => void;
  onCancel: () => void;
}) {
  return (
    <GrantDraft
      Preview={Preview}
      options={options}
      initial={initial}
      disabled={disabled}
    >
      {(grants, ready) => (
        <FormFooter divider={false}>
          <Button
            type="button"
            variant="ghost"
            disabled={disabled}
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={disabled || !ready}
            onClick={() => {
              onSave(grants);
            }}
          >
            Save grants
          </Button>
        </FormFooter>
      )}
    </GrantDraft>
  );
}
