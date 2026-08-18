import { join } from "node:path";

/**
 * All prototype-owned metadata (SQLite DB, workspaces, state) lives under
 * this directory name inside the target repository. It is entirely
 * disposable: removing it never touches the source repository's Git or
 * Jujutsu history.
 */
export const STATE_DIR_NAME = ".cscs";

export function getStateDir(repoPath: string): string {
  return join(repoPath, STATE_DIR_NAME);
}
