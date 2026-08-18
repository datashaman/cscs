import { stat } from "node:fs/promises";
import { resolve } from "node:path";

import { getChangeSetById, loadChangeSets } from "../store.js";
import { getWorkspaceHead } from "../jujutsu.js";

export interface WorkspaceDetailsOptions {
  repoPath: string;
  id: string;
}

export interface WorkspaceDetails {
  name: string;
  path: string;
  baseRevision?: string;
  currentChangeId: string;
  currentCommitId: string;
}

export interface WorkspaceDetailsResult {
  ok: boolean;
  repoPath: string;
  id: string;
  workspace?: WorkspaceDetails;
  errors: string[];
}

export async function getWorkspaceDetails(
  options: WorkspaceDetailsOptions,
): Promise<WorkspaceDetailsResult> {
  const errors: string[] = [];
  const repoPath = resolve(options.repoPath);
  const id = options.id?.trim() ?? "";

  try {
    const pathStat = await stat(repoPath);
    if (!pathStat.isDirectory()) {
      errors.push(`Path is not a directory: ${repoPath}`);
      return { ok: false, repoPath, id, errors };
    }
  } catch {
    errors.push(`Path does not exist: ${repoPath}`);
    return { ok: false, repoPath, id, errors };
  }

  if (!id) {
    errors.push("A change-set id is required.");
    return { ok: false, repoPath, id, errors };
  }

  const changeSet = await getChangeSetById(repoPath, id);
  if (!changeSet) {
    const known = (await loadChangeSets(repoPath)).map((c) => c.id);
    errors.push(
      `No change set found with id ${id}.` +
        (known.length > 0
          ? ` Known change-set ids: ${known.join(", ")}`
          : " No change sets exist yet."),
    );
    return { ok: false, repoPath, id, errors };
  }

  const { head, error } = await getWorkspaceHead(changeSet.workspace.path);
  if (error) {
    errors.push(error);
    return { ok: false, repoPath, id, errors };
  }

  return {
    ok: true,
    repoPath,
    id,
    workspace: {
      name: changeSet.workspace.name,
      path: changeSet.workspace.path,
      baseRevision: changeSet.workspace.baseRevision,
      currentChangeId: head!.changeId,
      currentCommitId: head!.commitId,
    },
    errors,
  };
}
