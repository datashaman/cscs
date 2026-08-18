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
