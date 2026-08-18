import { stat } from "node:fs/promises";
import { resolve } from "node:path";

import { findAllClaimOverlaps, type OverlapRecord } from "../claims.js";
import { exportGitReference } from "../jujutsu.js";
import {
  classifyEvidenceFreshness,
  getPassingCurrentEvidence,
  loadChangeSets,
  type ChangeSetRecord,
} from "../store.js";
import {
  buildReviewSummary,
  type ChangeSetReviewSummary,
} from "../review-summary.js";
import { formatReviewSummary } from "./inspect-change-state.js";

export interface SubmitChangeOptions {
  repoPath: string;
  id: string;
}

/**
 * `blocking` conditions cause submission to be rejected (`ok: false`);
 * `advisory` conditions are reported for awareness only and never affect
 * `ok`. This blocking/advisory split is a deliberate, revisitable POC
 * policy choice — see the README's "Submission policy" section.
 */
export type ConditionSeverity = "blocking" | "advisory";

export interface SubmissionCondition {
  severity: ConditionSeverity;
  code: string;
  message: string;
}

export interface SubmitChangeResult {
  ok: boolean;
  repoPath: string;
  id: string;
  changeSet?: ChangeSetRecord;
  overlaps: OverlapRecord[];
  conditions: SubmissionCondition[];
  summary?: ChangeSetReviewSummary;
  exportedRef?: string;
  errors: string[];
}

export interface SubmissionEligibility {
  eligible: boolean;
  overlaps: OverlapRecord[];
  conditions: SubmissionCondition[];
}

/**
 * Pure submission-policy evaluation shared by submission and read-only
 * coordination views. Keeping this here ensures interfaces can display the
 * gate without attempting an export or recreating its business rules.
 */
export function evaluateSubmissionEligibility(
  changeSet: ChangeSetRecord,
  changeSets: ChangeSetRecord[],
): SubmissionEligibility {
  const overlaps = findAllClaimOverlaps(changeSets).filter(
    (overlap) =>
      overlap.changeSetAId === changeSet.id ||
      overlap.changeSetBId === changeSet.id,
  );
  const conditions: SubmissionCondition[] = overlaps.map((overlap) => {
    const otherId =
      overlap.changeSetAId === changeSet.id
        ? overlap.changeSetBId
        : overlap.changeSetAId;
    const otherActor =
      overlap.changeSetAId === changeSet.id
        ? overlap.changeSetBActor
        : overlap.changeSetAActor;
    return {
      severity: "advisory",
      code: "unresolved-overlap",
      message: `Claim on ${overlap.overlapPath} overlaps change set ${otherId} (${otherActor}).`,
    };
  });

  if (changeSet.checkpoints.length === 0) {
    conditions.unshift({
      severity: "blocking",
      code: "no-checkpoints",
      message: `Change set ${changeSet.id} has no checkpoints. Capture a checkpoint with checkpoint_change before submitting.`,
    });
  } else if (getPassingCurrentEvidence(changeSet).length === 0) {
    let message: string;
    if (changeSet.evidence.length === 0) {
      message = `Change set ${changeSet.id} has no evidence attached. Attach passing evidence with attach_evidence before submitting.`;
    } else {
      const staleCount = changeSet.evidence.filter(
        (e) => classifyEvidenceFreshness(changeSet, e) === "stale",
      ).length;
      const failedCount = changeSet.evidence.filter(
        (e) => classifyEvidenceFreshness(changeSet, e) === "failed",
      ).length;
      const parts: string[] = [];
      if (failedCount > 0) parts.push(`${failedCount} failed`);
      if (staleCount > 0) parts.push(`${staleCount} stale`);
      message = `Change set ${changeSet.id} has no passing evidence attached to the latest checkpoint (${parts.join(", ")}). Attach fresh passing evidence with attach_evidence before submitting.`;
    }
    conditions.unshift({
      severity: "blocking",
      code: "no-passing-evidence",
      message,
    });
  }

  return {
    eligible: !conditions.some((condition) => condition.severity === "blocking"),
    overlaps,
    conditions,
  };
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
      return { ok: false, repoPath, id, overlaps: [], conditions: [], errors };
    }
  } catch {
    errors.push(`Path does not exist: ${repoPath}`);
    return { ok: false, repoPath, id, overlaps: [], conditions: [], errors };
  }

  if (!id) {
    errors.push("A change-set id is required.");
    return { ok: false, repoPath, id, overlaps: [], conditions: [], errors };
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
    return { ok: false, repoPath, id, overlaps: [], conditions: [], errors };
  }

  const eligibility = evaluateSubmissionEligibility(changeSet, changeSets);
  const { overlaps, conditions } = eligibility;
  const summary = buildReviewSummary(changeSet, overlaps);

  // Reject before any Git-compatible export is attempted: submitting with
  // zero checkpoints means there is nothing recoverable to review. Missing
  // checkpoints and missing/failed/stale evidence are both blocking, per
  // this POC's deliberate, revisitable policy (see README).
  if (changeSet.checkpoints.length === 0) {
    const message = conditions.find(
      (condition) => condition.code === "no-checkpoints",
    )!.message;
    errors.push(message);
    return {
      ok: false,
      repoPath,
      id,
      changeSet,
      overlaps,
      conditions,
      summary,
      errors,
    };
  }

  // Reject when no current, passing evidence backs the latest checkpoint:
  // stale or failed evidence must not silently approve newer/unvalidated code.
  if (getPassingCurrentEvidence(changeSet).length === 0) {
    const message = conditions.find(
      (condition) => condition.code === "no-passing-evidence",
    )!.message;
    errors.push(message);
    return {
      ok: false,
      repoPath,
      id,
      changeSet,
      overlaps,
      conditions,
      summary,
      errors,
    };
  }

  const latestCheckpoint = changeSet.checkpoints.at(-1)!;
  const { ref, error: exportError } = await exportGitReference(
    repoPath,
    id,
    latestCheckpoint.changeId,
  );
  if (exportError) {
    errors.push(exportError);
    conditions.unshift({
      severity: "blocking",
      code: "git-export-failed",
      message: exportError,
    });
    return {
      ok: false,
      repoPath,
      id,
      changeSet,
      overlaps,
      conditions,
      summary,
      errors,
    };
  }

  return {
    ok: true,
    repoPath,
    id,
    changeSet,
    overlaps,
    conditions,
    summary,
    exportedRef: ref,
    errors,
  };
}

/**
 * Renders a submit-change result as human-readable terminal output, with
 * every condition explicitly labeled `[BLOCKING]` or `[ADVISORY]` — a
 * blocking condition rejects submission on its own; an advisory condition
 * is reported for awareness only and never affects the outcome.
 */
export function formatSubmitChange(result: SubmitChangeResult): string {
  const lines: string[] = [];
  if (!result.changeSet) {
    lines.push(`Submission: REJECTED`);
    for (const error of result.errors) {
      lines.push(`  ${error}`);
    }
    return lines.join("\n");
  }

  lines.push(
    `Change set ${result.id} (${result.changeSet.actor}): ${result.changeSet.intent}`,
  );
  lines.push(`Submission: ${result.ok ? "APPROVED" : "REJECTED"}`);
  if (result.exportedRef) {
    lines.push(`Git reference: ${result.exportedRef}`);
  }

  if (result.conditions.length === 0) {
    lines.push("Conditions: none");
  } else {
    lines.push("Conditions:");
    for (const condition of result.conditions) {
      const label = condition.severity === "blocking" ? "BLOCKING" : "ADVISORY";
      lines.push(`  [${label}] ${condition.message}`);
    }
  }

  if (result.summary) {
    lines.push("Review summary:");
    lines.push(...formatReviewSummary(result.summary).map((line) => `  ${line}`));
  }

  return lines.join("\n");
}
