import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface JujutsuCommandOptions {
  cwd: string;
}

export type JujutsuCommandRunner = (
  command: string,
  args: string[],
  options: JujutsuCommandOptions,
) => Promise<{ stdout: string }>;

const defaultRunner: JujutsuCommandRunner = async (command, args, options) => {
  const { stdout } = await execFileAsync(command, args, options);
  return { stdout };
};

export const GIT_EXPORT_REF_NAMESPACE = "cscs/changes";

export interface GitExportResult {
  ref?: string;
  error?: string;
}

interface JujutsuVersion {
  major: number;
  minor: number;
  patch: number;
}

function parseJujutsuVersion(output: string): JujutsuVersion | undefined {
  const match = /(?:^|\s)(\d+)\.(\d+)\.(\d+)(?:[-+\s]|$)/.exec(output.trim());
  if (!match) {
    return undefined;
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

function supportsBookmarkCommand(version: JujutsuVersion): boolean {
  return version.major > 0 || version.minor >= 22;
}

/**
 * Creates or moves the Git branch used to expose a submitted change set to
 * ordinary Git clients. Jujutsu renamed `branch` to `bookmark` in v0.22, so
 * query the installed binary and select syntax compatible with that version.
 */
export async function exportGitReference(
  repoPath: string,
  changeSetId: string,
  changeId: string,
  runner: JujutsuCommandRunner = defaultRunner,
): Promise<GitExportResult> {
  const bookmarkName = `${GIT_EXPORT_REF_NAMESPACE}/${changeSetId}`;
  const ref = `refs/heads/${bookmarkName}`;

  try {
    const { stdout } = await runner("jj", ["--version"], { cwd: repoPath });
    const version = parseJujutsuVersion(stdout);
    if (!version) {
      return {
        error: `Could not determine the installed Jujutsu version from: ${stdout.trim()}`,
      };
    }

    const noun = supportsBookmarkCommand(version) ? "bookmark" : "branch";
    await runner(
      "jj",
      [noun, "set", bookmarkName, "--revision", changeId, "--allow-backwards"],
      { cwd: repoPath },
    );
    // This is redundant for current colocated repositories, which auto-export,
    // but keeps the repository-adapter contract explicit and supports older jj.
    await runner("jj", ["git", "export"], { cwd: repoPath });
    return { ref };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      error: `Failed to export change set ${changeSetId} through Jujutsu: ${message}`,
    };
  }
}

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
