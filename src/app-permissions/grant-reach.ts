import type { AppCapabilityId } from "@fungi.computer/puffball";
import { permissionCatalog } from "./catalog.js";
import type { GrantChange } from "./installation.js";
import type { ResourceOption } from "./permissions.js";

/** The names behind each allowed capability that is limited to some of the known. */
export type GrantReach = ReadonlyMap<AppCapabilityId, readonly string[]>;

/**
 * Name the Computers and Agents that changes would allow, from the host's own
 * list. An App chooses the ids, so a confirmation prints only these names.
 * Null when a change allows something the host doesn't know: refuse it before
 * asking anybody. Taking access away never needs a name.
 */
export function grantReach(
  changes: readonly GrantChange[],
  known: readonly ResourceOption[],
): GrantReach | null {
  const reach = new Map<AppCapabilityId, readonly string[]>();
  for (const { capability, grant } of changes) {
    const { scope } = permissionCatalog[capability];
    if (scope === null || grant === null || grant.resources === "tenant-scope")
      continue;
    const names: string[] = [];
    for (const { kind, id } of grant.resources) {
      const named = known.find(
        (option) => kind === scope && option.kind === scope && option.id === id,
      );
      if (named === undefined) return null;
      names.push(named.label);
    }
    reach.set(capability, names);
  }
  return reach;
}
