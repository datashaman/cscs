import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { resolve } from "node:path";

import { getWorkspaceHead } from "../jujutsu.js";
import {
  addCheckpoint,
  getChangeSetById,
  loadChangeSets,
  type CheckpointRecord,
  type ChangeSetRecord,
} from "../store.js";

export interface CheckpointChangeOptions {
  repoPath: string;
  id: string;
  summary: string;
}

export interface CheckpointChangeResult {
  ok: boolean;
  repoPath: string;
  id: string;
  checkpoint?: CheckpointRecord;
  changeSet?: ChangeSetRecord;
  errors: string[];
}

export async function checkpointChange(
  options: CheckpointChangeOptions,
): Promise<CheckpointChangeResult> {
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

  const summary = options.summary?.trim() ?? "";
  if (!summary) {
    errors.push("A checkpoint summary is required.");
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

  // Querying the workspace's current (`@`) change/commit id via Jujutsu
  // implicitly snapshots the working copy first — Jujutsu has no staging
  // area, so this is the "capture" step, no `git add`/`jj commit` needed.
  const { head, error } = await getWorkspaceHead(changeSet.workspace.path);
  if (error) {
    errors.push(error);
    return { ok: false, repoPath, id, errors };
  }

  const checkpoint: CheckpointRecord = {
    id: randomUUID(),
    changeId: head!.changeId,
    commitId: head!.commitId,
    summary,
    createdAt: new Date().toISOString(),
  };

  const updatedChangeSet = await addCheckpoint(repoPath, id, checkpoint);

  return {
    ok: true,
    repoPath,
    id,
    checkpoint,
    changeSet: updatedChangeSet,
    errors,
  };
}
