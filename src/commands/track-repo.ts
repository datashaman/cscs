import { stat } from "node:fs/promises";
import { resolve } from "node:path";

import { getStateDir } from "../paths.js";
import { addRepoToRegistry, type Registry } from "../registry.js";

export interface TrackRepoOptions {
  repoPath: string;
  /** Test-only escape hatch — production callers must never set this. */
  registryPath?: string;
}

export interface TrackRepoResult {
  ok: boolean;
  repoPath: string;
  registry?: Registry;
  errors: string[];
}

export async function trackRepo(
  options: TrackRepoOptions,
): Promise<TrackRepoResult> {
  const errors: string[] = [];
  const repoPath = resolve(options.repoPath);

  try {
    const pathStat = await stat(repoPath);
    if (!pathStat.isDirectory()) {
      errors.push(`Path is not a directory: ${repoPath}`);
      return { ok: false, repoPath, errors };
    }
  } catch {
    errors.push(`Path does not exist: ${repoPath}`);
    return { ok: false, repoPath, errors };
  }

  try {
    const stateStat = await stat(getStateDir(repoPath));
    if (!stateStat.isDirectory()) {
      throw new Error("state path is not a directory");
    }
  } catch {
    errors.push(
      `${repoPath} has not been initialized for cscs yet. Run "cscs init ${repoPath}" first.`,
    );
    return { ok: false, repoPath, errors };
  }

  const registry = await addRepoToRegistry(repoPath, options.registryPath);
  return { ok: true, repoPath, registry, errors };
}
