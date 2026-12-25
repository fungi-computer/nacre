import * as Schema from "effect/Schema";

/** How an admitted capability method is exposed to the App. */
export const capabilityMethodKindSchema = Schema.Literals([
  "json",
  "transport",
  "read",
  "write",
]);

/** The four supported capability method kinds. */
export type CapabilityMethodKind = Schema.Schema.Type<
  typeof capabilityMethodKindSchema
>;

const httpMethods = [
  "GET",
  "POST",
  "PUT",
  "DELETE",
  "PATCH",
  "HEAD",
  "OPTIONS",
] as const;
/** The HTTP operation exposed by one capability method on an Oyster page. */
export const capabilityMethodSchema = Schema.Union([
  Schema.Struct({
    /** A whole request passed on as it is. */
    kind: Schema.Literal("transport"),
    /** The HTTP method, or any. */
    method: Schema.Literals([...httpMethods, "ANY"]),
    /** The route under the capability's base. */
    path: Schema.String,
  }),
  Schema.Struct({
    /** The kind of method. */
    kind: Schema.Literals(["json", "read", "write"]),
    /** The HTTP method. */
    method: Schema.Literals(httpMethods),
    /** The route under the capability's base. */
    path: Schema.String,
  }),
]);

/** The serializable part of a capability admitted to an installation's page. */
export const capabilityDescriptorSchema = Schema.Struct({
  /** The capability. */
  id: Schema.String,
  /** The version of its contract. */
  version: Schema.Number,
  /** Where its routes start. */
  base: Schema.String,
  /** Its methods, by name. */
  methods: Schema.Record(Schema.String, capabilityMethodSchema),
});

/** A page descriptor carries routing, never the authority to use a capability. */
export type CapabilityDescriptor = Schema.Schema.Type<
  typeof capabilityDescriptorSchema
>;

/** A UI-only member deputy. Its operation joins the ordinary installation consent owner. */
export const appCallsDescriptor = {
  /** The capability. */
  id: "apps.call",
  /** The permission an App needs for it. */
  permission: "apps.call",
  /** The version of its contract. */
  version: 1,
  /** Where its routes start. */
  base: "/apps/",
  /** Its methods, by name. */
  methods: {
    /** Calls one method of another App. */
    call: {
      /** The kind of method. */
      kind: "json",
      /** The HTTP method. */
      method: "POST",
      /** The route under the capability's base. */
      path: ":caller/calls/:appId/:method",
    },
  },
} as const satisfies CapabilityDescriptor & { permission: "apps.call" };
