import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { mkdir, rm, stat } from "node:fs/promises";
import { resolve, join } from "node:path";

import { addChangeSet, type ChangeSetRecord } from "../store.js";
import { getStateDir } from "../paths.js";

const execFileAsync = promisify(execFile);

export interface BeginChangeOptions {
  repoPath: string;
  actor: string;
  intent: string;
  baseRevision?: string;
}

export interface BeginChangeResult {
  ok: boolean;
  repoPath: string;
  changeSet?: ChangeSetRecord;
  errors: string[];
}

function getWorkspacesDir(repoPath: string): string {
  return join(getStateDir(repoPath), "workspaces");
}

async function createWorkspace(
  repoPath: string,
  name: string,
  baseRevision: string | undefined,
): Promise<{ path: string; error?: string }> {
  const workspacesDir = getWorkspacesDir(repoPath);
  const workspacePath = join(workspacesDir, name);
  await mkdir(workspacesDir, { recursive: true });

  const args = ["workspace", "add", workspacePath, "--name", name];
  if (baseRevision) {
    args.push("--revision", baseRevision);
  }

  try {
    await execFileAsync("jj", args, { cwd: repoPath });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);

    // `jj workspace add` can create the workspace directory and register it
    // before failing (e.g. on an invalid --revision), so best-effort undo
    // both to keep the failure cleanly recoverable rather than leaving
    // orphaned workspace state behind.
    await execFileAsync("jj", ["workspace", "forget", name], {
      cwd: repoPath,
    }).catch(() => undefined);
    await rm(workspacePath, { recursive: true, force: true }).catch(
      () => undefined,
    );

    return {
      path: workspacePath,
      error:
        `Failed to create an isolated Jujutsu workspace for base revision ` +
        `${baseRevision ?? "(default)"}: ${message}. Ensure the repository ` +
        `was initialized with "cscs init <path>" and that any base revision ` +
        `refers to a revision visible via "jj log" in that repository.`,
    };
  }

  return { path: workspacePath };
}

export async function beginChange(
  options: BeginChangeOptions,
): Promise<BeginChangeResult> {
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

  const actor = options.actor?.trim() ?? "";
  const intent = options.intent?.trim() ?? "";

  if (!actor) {
    errors.push("An actor is required to begin a change set.");
  }
  if (!intent) {
    errors.push(
      "An intent is required to begin a change set and cannot be empty.",
    );
  }
  if (errors.length > 0) {
    return { ok: false, repoPath, errors };
  }

  const id = randomUUID();
  const baseRevision = options.baseRevision?.trim() || undefined;

  const workspace = await createWorkspace(repoPath, id, baseRevision);
  if (workspace.error) {
    errors.push(workspace.error);
    return { ok: false, repoPath, errors };
  }

  const changeSet: ChangeSetRecord = {
    id,
    actor,
    intent,
    createdAt: new Date().toISOString(),
    workspace: {
      name: id,
      path: workspace.path,
      baseRevision,
    },
    claims: [],
    checkpoints: [],
    evidence: [],
    dependencies: [],
  };

  await addChangeSet(repoPath, changeSet);

  return { ok: true, repoPath, changeSet, errors };
}
