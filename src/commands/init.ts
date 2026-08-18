import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolve } from "node:path";
import { stat } from "node:fs/promises";

import {
  runPreflightChecks,
  type PreflightResult,
} from "../preflight.js";

const execFileAsync = promisify(execFile);

export interface InitOptions {
  repoPath: string;
}

export interface InitResult {
  ok: boolean;
  repoPath: string;
  preflight: PreflightResult;
  errors: string[];
}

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
    return { ok: false, repoPath, preflight, errors };
  }

  let pathStat;
  try {
    pathStat = await stat(repoPath);
  } catch {
    errors.push(`Path does not exist: ${repoPath}`);
    return { ok: false, repoPath, preflight, errors };
  }

  if (!pathStat.isDirectory()) {
    errors.push(`Path is not a directory: ${repoPath}`);
    return { ok: false, repoPath, preflight, errors };
  }

  const isGitRepo = await isExistingGitRepository(repoPath);
  if (!isGitRepo) {
    errors.push(
      `Path is not an existing local Git repository: ${repoPath}. Run "git init" there first, or point to an existing repository.`,
    );
    return { ok: false, repoPath, preflight, errors };
  }

  return { ok: true, repoPath, preflight, errors };
}
