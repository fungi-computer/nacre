import * as z from "zod";

/** Why a starter App is not usable yet: a short code plus a plain message. */
export const installingReasonSchema = z.strictObject({
  /** The kind of failure: a build, the network, an unsupported host, or unknown. */
  code: z.enum({
    /** The App's build did not finish. */
    build_failed: "build_failed",
    /** The network stopped the download. */
    network: "network",
    /** This host cannot run the App. */
    unsupported: "unsupported",
    /** The cause is not known. */
    unknown: "unknown",
  }),
  /** One plain sentence a person can read. */
  message: z.string().min(1).max(200),
});

/** One starter App still being set up, or whose setup failed. */
export const installingAppSchema = z.strictObject({
  /** The installation this entry describes. */
  installationId: z.string().min(1).max(64),
  /** The name shown for the App. */
  displayName: z.string().min(1).max(64),
  /** The App's id, so other screens can name it while it is not yet installed. */
  appId: z.string().min(1).max(64).optional(),
  /** `needs-runtime` is installed but needs a Computer runtime the trial lacks. */
  state: z.enum({
    /** The App is being built and installed. */
    installing: "installing",
    /** The App could not be installed. */
    failed: "failed",
    /** The App is installed but needs a Computer runtime the trial lacks. */
    "needs-runtime": "needs-runtime",
  }),
  /** Why it failed or needs a runtime. */
  reason: installingReasonSchema.optional(),
});
/** One entry of the starter-App list. */
export type InstallingApp = z.output<typeof installingAppSchema>;
