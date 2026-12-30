/**
 * The forms of Settings that take a value or give access: a key, a secret, a
 * bot token. A host draws them in a window of its own, so what is typed there
 * never reaches the App that asked. They use the desktop's own styles.
 */
export * from "./connection-form.js";
export * from "./channel-access.js";
export * from "./discord-form.js";
export * from "./key-form.js";
export * from "./vault-contract.js";
export * from "./vault-forms.js";
