import type { AppCapabilityId } from "@fungi.computer/puffball/app";
import { permissionCatalog } from "./catalog.js";
import type { ApprovedGrant } from "./installation.js";

/** What a person reads before an App is removed, on every host. */
export function removalWords(
  name: string,
  facts: Readonly<{
    /** Whose Apps these are: a Team's, or one person's own Oyster. */
    everyone: boolean;
    /** It is paid monthly; null when that could not be read. */
    monthly: boolean | null;
    /** It has an open public address; null when that could not be read. */
    publicAddress: boolean | null;
  }>,
): string {
  const words = [
    facts.everyone
      ? `${name} stops for everyone in your Team.`
      : `${name} stops.`,
    "Its data stays, and adding it back restores it.",
  ];
  if (facts.publicAddress !== false)
    words.push(
      facts.publicAddress === null
        ? "If it has a public address, that closes."
        : "Its public address closes.",
      "Publish it again after adding it back.",
    );
  if (facts.monthly !== false)
    words.push(
      facts.monthly === null
        ? "If you pay for it monthly, that payment ends."
        : "Its monthly payment ends.",
    );
  return words.join(" ");
}

/**
 * What a person reads about money before an App comes back: its payment goes
 * on by itself, but one its buyer cancelled, or whose last payment failed,
 * stays cancelled. `monthly` is null
 * when it could not be read; the answer is null when there is nothing to say.
 */
export function returningPaymentWords(monthly: boolean | null): string | null {
  if (monthly === null)
    return "If you pay for it monthly, that payment continues unless you cancelled it in Billing or the last payment failed.";
  return monthly
    ? "Its monthly payment continues unless you cancelled it in Billing or the last payment failed."
    : null;
}

/** One permission that returns with the App. */
export type ReturningPermission = Readonly<{
  /** What it allows, as the App's grant names it. */
  capability: AppCapabilityId;
  /** Its short name. */
  label: string;
  /** What the App can do with it. */
  description: string;
  /** What to be careful about, or null. */
  warning: string | null;
}>;

/** What an App may do again when it is added back, each permission once. */
export function returningPermissions(
  grants: readonly Pick<ApprovedGrant, "capability">[],
): readonly ReturningPermission[] {
  return [...new Set(grants.map(({ capability }) => capability))]
    .filter(
      (capability) => permissionCatalog[capability].consent !== "affordance",
    )
    .map((capability): ReturningPermission => {
      const { label, description, warning } = permissionCatalog[capability];
      return { capability, label, description, warning };
    });
}
