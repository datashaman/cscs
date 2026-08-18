import { stat } from "node:fs/promises";
import { resolve } from "node:path";

import {
  getChangeSetById,
  loadChangeSets,
  type ChangeSetRecord,
} from "../store.js";

export interface SubmitChangeOptions {
  repoPath: string;
  id: string;
}

export interface SubmitChangeResult {
  ok: boolean;
  repoPath: string;
  id: string;
  changeSet?: ChangeSetRecord;
  errors: string[];
}

export async function submitChange(
  options: SubmitChangeOptions,
): Promise<SubmitChangeResult> {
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

  // Reject before any Git-compatible export is attempted: submitting with
  // zero checkpoints means there is nothing recoverable to review.
  if (changeSet.checkpoints.length === 0) {
    errors.push(
      `Change set ${id} has no checkpoints. Capture a checkpoint with checkpoint_change before submitting.`,
    );
    return { ok: false, repoPath, id, changeSet, errors };
  }

  return { ok: true, repoPath, id, changeSet, errors };
}
