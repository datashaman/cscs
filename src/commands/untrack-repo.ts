import { resolve } from "node:path";

import { removeRepoFromRegistry, type Registry } from "../registry.js";

export interface UntrackRepoOptions {
  repoPath: string;
  /** Test-only escape hatch — production callers must never set this. */
  registryPath?: string;
}

export interface UntrackRepoResult {
  ok: boolean;
  repoPath: string;
  registry: Registry;
  errors: string[];
}

/**
 * Deliberately does not require the path to still exist on disk — untracking
 * a repo that was deleted or moved is exactly when this is needed most.
 */
export async function untrackRepo(
  options: UntrackRepoOptions,
): Promise<UntrackRepoResult> {
  const repoPath = resolve(options.repoPath);
  const registry = await removeRepoFromRegistry(repoPath, options.registryPath);
  return { ok: true, repoPath, registry, errors: [] };
}
