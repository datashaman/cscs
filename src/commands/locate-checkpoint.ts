import { stat } from "node:fs/promises";
import { resolve } from "node:path";

import { resolveChangeId } from "../jujutsu.js";
import {
  getChangeSetById,
  loadChangeSets,
  type CheckpointRecord,
} from "../store.js";

export interface LocateCheckpointOptions {
  repoPath: string;
  id: string;
  checkpointId: string;
}

export interface LocateCheckpointResult {
  ok: boolean;
  repoPath: string;
  id: string;
  checkpointId: string;
  checkpoint?: CheckpointRecord;
  currentCommitId?: string;
  rewritten?: boolean;
  errors: string[];
}

/**
 * Re-locates the exact snapshot a checkpoint captured, using the checkpoint's
 * recorded Jujutsu change id — which stays stable even if Jujutsu later
 * rewrites the underlying commit (e.g. via describe/amend/rebase) — rather
 * than the recorded commit id, which does not.
 */
export async function locateCheckpoint(
  options: LocateCheckpointOptions,
): Promise<LocateCheckpointResult> {
  const errors: string[] = [];
  const repoPath = resolve(options.repoPath);
  const id = options.id?.trim() ?? "";
  const checkpointId = options.checkpointId?.trim() ?? "";

  try {
    const pathStat = await stat(repoPath);
    if (!pathStat.isDirectory()) {
      errors.push(`Path is not a directory: ${repoPath}`);
      return { ok: false, repoPath, id, checkpointId, errors };
    }
  } catch {
    errors.push(`Path does not exist: ${repoPath}`);
    return { ok: false, repoPath, id, checkpointId, errors };
  }

  if (!id) {
    errors.push("A change-set id is required.");
    return { ok: false, repoPath, id, checkpointId, errors };
  }

  if (!checkpointId) {
    errors.push("A checkpoint id is required.");
    return { ok: false, repoPath, id, checkpointId, errors };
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
    return { ok: false, repoPath, id, checkpointId, errors };
  }

  const checkpoint = changeSet.checkpoints.find((c) => c.id === checkpointId);
  if (!checkpoint) {
    const known = changeSet.checkpoints.map((c) => c.id);
    errors.push(
      `No checkpoint found with id ${checkpointId} on change set ${id}.` +
        (known.length > 0
          ? ` Known checkpoint ids: ${known.join(", ")}`
          : " No checkpoints exist yet."),
    );
    return { ok: false, repoPath, id, checkpointId, errors };
  }

  const { commitId, error } = await resolveChangeId(
    repoPath,
    checkpoint.changeId,
  );
  if (error) {
    errors.push(error);
    return { ok: false, repoPath, id, checkpointId, checkpoint, errors };
  }

  return {
    ok: true,
    repoPath,
    id,
    checkpointId,
    checkpoint,
    currentCommitId: commitId,
    rewritten: commitId !== checkpoint.commitId,
    errors,
  };
}
