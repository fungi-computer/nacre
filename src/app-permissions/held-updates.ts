import * as z from "zod";
import { sha256DigestSchema } from "@fungi.computer/puffball/effect";
import { ownerCodec, type DeclaredOperations } from "./installation.js";

/** The held update an answer was given to, as the person saw it. */
export type AnsweredUpdate = Readonly<{
  /** The held version. */
  releaseId: string;
  /** Waiting for an answer, or declined and still available. */
  state: "waiting" | "declined";
}>;

/** A person's answer to the one held update they were shown. */
export type UpdateDecision = AnsweredUpdate &
  Readonly<{
    /** Take the new version, or keep the running one. */
    decision: "accept" | "decline";
    /** What the new version can do. */
    declaredOperationsDigest: DeclaredOperations["digest"];
    /** Exactly what the card listed, so nothing else can be accepted. */
    asksDigest: DeclaredOperations["digest"];
  }>;
/** Wire form of {@link UpdateDecision}. @internal */
export const updateDecisionSchema = z.strictObject({
  /** Take the new version, or keep the running one. */
  decision: z.literal(["accept", "decline"]),
  /** The held version that was answered. */
  releaseId: z.string().min(1),
  /** Whether it waited for an answer or was declined before. */
  state: z.literal(["waiting", "declined"]),
  /** What the new version can do. */
  declaredOperationsDigest: ownerCodec(sha256DigestSchema),
  /** Exactly what the person was shown it asks for. */
  asksDigest: ownerCodec(sha256DigestSchema),
}) satisfies z.ZodType<UpdateDecision>;

/**
 * Text an App wrote, on one line and without characters that hide or reorder
 * it, so what is shown is what is there.
 */
export function plainAppText(text: string): string {
  return text.replaceAll(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, " ").trim();
}

const appNameLimit = 60;
/**
 * An App's own name inside a sentence of ours: always in quotes it cannot
 * close, on one line and bounded, so it never reads as the host speaking.
 */
export function quotedAppName(name: string): string {
  const plain = Array.from(plainAppText(name.replaceAll(/["“”„‟«»]/gu, "'")));
  return plain.length > appNameLimit
    ? `“${plain.slice(0, appNameLimit - 1).join("")}…”`
    : `“${plain.join("")}”`;
}

/** What either host tells the owner about an update that waits for them. */
export function appUpdateAsksNotice(appName: string): string {
  return `An update to ${quotedAppName(appName)} asks for more access.`;
}
