import { stat } from "node:fs/promises";
import { resolve } from "node:path";

import { findAllClaimOverlaps, type OverlapRecord } from "../claims.js";
import {
  classifyEvidenceFreshness,
  getPassingCurrentEvidence,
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
  overlaps: OverlapRecord[];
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
      return { ok: false, repoPath, id, overlaps: [], errors };
    }
  } catch {
    errors.push(`Path does not exist: ${repoPath}`);
    return { ok: false, repoPath, id, overlaps: [], errors };
  }

  if (!id) {
    errors.push("A change-set id is required.");
    return { ok: false, repoPath, id, overlaps: [], errors };
  }

  const changeSets = await loadChangeSets(repoPath);
  const changeSet = changeSets.find((c) => c.id === id);
  if (!changeSet) {
    const known = changeSets.map((c) => c.id);
    errors.push(
      `No change set found with id ${id}.` +
        (known.length > 0
          ? ` Known change-set ids: ${known.join(", ")}`
          : " No change sets exist yet."),
    );
    return { ok: false, repoPath, id, overlaps: [], errors };
  }

  // Active overlaps involving this change set are surfaced on every
  // submission response (including gate rejections below), since they are
  // coordination debt independent of whether submission itself succeeds.
  const overlaps = findAllClaimOverlaps(changeSets).filter(
    (o) => o.changeSetAId === id || o.changeSetBId === id,
  );

  // Reject before any Git-compatible export is attempted: submitting with
  // zero checkpoints means there is nothing recoverable to review.
  if (changeSet.checkpoints.length === 0) {
    errors.push(
      `Change set ${id} has no checkpoints. Capture a checkpoint with checkpoint_change before submitting.`,
    );
    return { ok: false, repoPath, id, changeSet, overlaps, errors };
  }

  // Reject when no current, passing evidence backs the latest checkpoint:
  // stale or failed evidence must not silently approve newer/unvalidated code.
  if (getPassingCurrentEvidence(changeSet).length === 0) {
    if (changeSet.evidence.length === 0) {
      errors.push(
        `Change set ${id} has no evidence attached. Attach passing evidence with attach_evidence before submitting.`,
      );
    } else {
      const staleCount = changeSet.evidence.filter(
        (e) => classifyEvidenceFreshness(changeSet, e) === "stale",
      ).length;
      const failedCount = changeSet.evidence.filter(
        (e) => classifyEvidenceFreshness(changeSet, e) === "failed",
      ).length;
      const parts: string[] = [];
      if (failedCount > 0) {
        parts.push(`${failedCount} failed`);
      }
      if (staleCount > 0) {
        parts.push(`${staleCount} stale`);
      }
      errors.push(
        `Change set ${id} has no passing evidence attached to the latest checkpoint (${parts.join(", ")}). Attach fresh passing evidence with attach_evidence before submitting.`,
      );
    }
    return { ok: false, repoPath, id, changeSet, overlaps, errors };
  }

  return { ok: true, repoPath, id, changeSet, overlaps, errors };
}
