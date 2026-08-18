import { resolve } from "node:path";
import { rm, stat } from "node:fs/promises";

import { getStateDir } from "../paths.js";

export interface ResetOptions {
  repoPath: string;
}

export interface ResetResult {
  ok: boolean;
  repoPath: string;
  stateDir: string;
  removed: boolean;
  errors: string[];
}

export async function resetRepo(options: ResetOptions): Promise<ResetResult> {
  const errors: string[] = [];
  const repoPath = resolve(options.repoPath);
  const stateDir = getStateDir(repoPath);

  let pathStat;
  try {
    pathStat = await stat(repoPath);
  } catch {
    errors.push(`Path does not exist: ${repoPath}`);
    return { ok: false, repoPath, stateDir, removed: false, errors };
  }

  if (!pathStat.isDirectory()) {
    errors.push(`Path is not a directory: ${repoPath}`);
    return { ok: false, repoPath, stateDir, removed: false, errors };
  }

  let existed = true;
  try {
    await stat(stateDir);
  } catch {
    existed = false;
  }

  try {
    await rm(stateDir, { recursive: true, force: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    errors.push(
      `Failed to remove prototype-owned state directory at ${stateDir}: ${message}`,
    );
    return { ok: false, repoPath, stateDir, removed: false, errors };
  }

  return { ok: true, repoPath, stateDir, removed: existed, errors };
}
