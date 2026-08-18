import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolve, join } from "node:path";
import { mkdir, stat } from "node:fs/promises";

import {
  runPreflightChecks,
  type PreflightResult,
} from "../preflight.js";
import { getStateDir } from "../paths.js";

const execFileAsync = promisify(execFile);

export interface InitOptions {
  repoPath: string;
}

export interface JujutsuInitResult {
  colocated: boolean;
  created: boolean;
}

export interface InitResult {
  ok: boolean;
  repoPath: string;
  preflight: PreflightResult;
  jujutsu: JujutsuInitResult;
  stateDir?: string;
  errors: string[];
}

const NO_JUJUTSU: JujutsuInitResult = { colocated: false, created: false };

async function isExistingGitRepository(repoPath: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["-C", repoPath, "rev-parse", "--is-inside-work-tree"],
      { cwd: repoPath },
    );
    return stdout.trim() === "true";
  } catch {
    return false;
  }
}

async function hasColocatedJujutsuRepo(repoPath: string): Promise<boolean> {
  try {
    const jjStat = await stat(join(repoPath, ".jj"));
    return jjStat.isDirectory();
  } catch {
    return false;
  }
}

async function ensureColocatedJujutsuRepo(
  repoPath: string,
): Promise<{ jujutsu: JujutsuInitResult; error?: string }> {
  if (await hasColocatedJujutsuRepo(repoPath)) {
    return { jujutsu: { colocated: true, created: false } };
  }

  try {
    await execFileAsync("jj", ["git", "init", "--colocate", repoPath]);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      jujutsu: NO_JUJUTSU,
      error: `Failed to create a colocated Jujutsu repository at ${repoPath}: ${message}`,
    };
  }

  return { jujutsu: { colocated: true, created: true } };
}

export async function initRepo(options: InitOptions): Promise<InitResult> {
  const errors: string[] = [];
  const repoPath = resolve(options.repoPath);

  const preflight = await runPreflightChecks();
  if (!preflight.ok) {
    for (const check of preflight.checks) {
      if (!check.ok && check.guidance) {
        errors.push(check.guidance);
      }
    }
    return { ok: false, repoPath, preflight, jujutsu: NO_JUJUTSU, errors };
  }

  let pathStat;
  try {
    pathStat = await stat(repoPath);
  } catch {
    errors.push(`Path does not exist: ${repoPath}`);
    return { ok: false, repoPath, preflight, jujutsu: NO_JUJUTSU, errors };
  }

  if (!pathStat.isDirectory()) {
    errors.push(`Path is not a directory: ${repoPath}`);
    return { ok: false, repoPath, preflight, jujutsu: NO_JUJUTSU, errors };
  }

  const isGitRepo = await isExistingGitRepository(repoPath);
  if (!isGitRepo) {
    errors.push(
      `Path is not an existing local Git repository: ${repoPath}. Run "git init" there first, or point to an existing repository.`,
    );
    return { ok: false, repoPath, preflight, jujutsu: NO_JUJUTSU, errors };
  }

  const { jujutsu, error } = await ensureColocatedJujutsuRepo(repoPath);
  if (error) {
    errors.push(error);
    return { ok: false, repoPath, preflight, jujutsu, errors };
  }

  const stateDir = getStateDir(repoPath);
  try {
    await mkdir(stateDir, { recursive: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    errors.push(
      `Failed to create prototype-owned state directory at ${stateDir}: ${message}`,
    );
    return { ok: false, repoPath, preflight, jujutsu, stateDir, errors };
  }

  return { ok: true, repoPath, preflight, jujutsu, stateDir, errors };
}
