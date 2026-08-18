import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface WorkspaceHead {
  changeId: string;
  commitId: string;
}

/**
 * Queries the current (`@`) change and commit id for a given workspace.
 * Each Jujutsu workspace has its own independent working-copy commit, so
 * this must be re-queried live rather than cached from workspace creation.
 */
export async function getWorkspaceHead(
  workspacePath: string,
): Promise<{ head?: WorkspaceHead; error?: string }> {
  try {
    const { stdout } = await execFileAsync(
      "jj",
      ["log", "--no-graph", "-r", "@", "-T", 'change_id ++ "|" ++ commit_id'],
      { cwd: workspacePath },
    );
    const [changeId, commitId] = stdout.trim().split("|");
    if (!changeId || !commitId) {
      return {
        error: `Unexpected output from "jj log" in workspace ${workspacePath}: ${stdout}`,
      };
    }
    return { head: { changeId, commitId } };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      error: `Failed to query the current change/commit id for workspace ${workspacePath}: ${message}`,
    };
  }
}

/**
 * Resolves a Jujutsu change id to its *current* commit id within the given
 * repository (any colocated workspace path works, since change ids are
 * shared across all workspaces of the same underlying repo). Jujutsu change
 * ids are stable across rewrites (describe, amend, rebase, ...); the commit
 * id they point to is not. This is the lookup that lets a checkpoint be
 * re-located after its recorded commit id has been superseded.
 */
export async function resolveChangeId(
  repoPath: string,
  changeId: string,
): Promise<{ commitId?: string; error?: string }> {
  try {
    const { stdout } = await execFileAsync(
      "jj",
      ["log", "--no-graph", "-r", changeId, "-T", "commit_id"],
      { cwd: repoPath },
    );
    const commitId = stdout.trim();
    if (!commitId) {
      return {
        error: `No commit found for change id ${changeId} in ${repoPath}.`,
      };
    }
    return { commitId };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      error: `Failed to resolve change id ${changeId} in ${repoPath}: ${message}`,
    };
  }
}
