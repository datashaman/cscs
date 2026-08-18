import { stat } from "node:fs/promises";
import { resolve } from "node:path";

import { findAllClaimOverlaps, type OverlapRecord } from "../claims.js";
import {
  loadChangeSets,
  type ChangeSetRecord,
} from "../store.js";
import {
  buildReviewSummary,
  type ChangeSetReviewSummary,
} from "../review-summary.js";

export interface InspectChangeStateOptions {
  repoPath: string;
}

export interface InspectChangeStateResult {
  ok: boolean;
  repoPath: string;
  changeSets: ChangeSetRecord[];
  overlaps: OverlapRecord[];
  summaries: ChangeSetReviewSummary[];
  errors: string[];
}

/**
 * Repository-level view of all active change sets and their claims. No
 * `status` field exists on `ChangeSetRecord` yet (see US-005/US-010
 * learnings — closing a change set is US-021+), so every persisted change
 * set is currently active by definition.
 */
export async function inspectChangeState(
  options: InspectChangeStateOptions,
): Promise<InspectChangeStateResult> {
  const errors: string[] = [];
  const repoPath = resolve(options.repoPath);

  try {
    const pathStat = await stat(repoPath);
    if (!pathStat.isDirectory()) {
      errors.push(`Path is not a directory: ${repoPath}`);
      return {
        ok: false,
        repoPath,
        changeSets: [],
        overlaps: [],
        summaries: [],
        errors,
      };
    }
  } catch {
    errors.push(`Path does not exist: ${repoPath}`);
    return {
      ok: false,
      repoPath,
      changeSets: [],
      overlaps: [],
      summaries: [],
      errors,
    };
  }

  const changeSets = await loadChangeSets(repoPath);
  const overlaps = findAllClaimOverlaps(changeSets);
  const summaries = changeSets.map((changeSet) =>
    buildReviewSummary(changeSet, overlaps),
  );

  return { ok: true, repoPath, changeSets, overlaps, summaries, errors };
}

/**
 * Renders a single change set's details, including its chronological
 * checkpoint timeline, as human-readable lines. Shared by `formatChangeState`
 * (repository-level view, one block per change set) and `show-change`'s
 * human-readable view of a single selected change, so both surfaces render
 * the timeline identically.
 */
export function formatChangeSet(changeSet: ChangeSetRecord): string[] {
  return formatReviewSummary(buildReviewSummary(changeSet, []));
}

/** Renders the structured review summary without re-deriving any state. */
export function formatReviewSummary(summary: ChangeSetReviewSummary): string[] {
  const lines: string[] = [];
  lines.push(`Change set ${summary.id} (${summary.actor})`);
  lines.push(`  Intent: ${summary.intent}`);
  lines.push(`  Created: ${summary.createdAt}`);
  lines.push(
    `  Workspace: ${summary.workspace.name} (${summary.workspace.path})`,
  );
  if (summary.claims.length === 0) {
    lines.push("  Claims: none");
  } else {
    lines.push("  Claims:");
    for (const claim of summary.claims) {
      lines.push(
        `    - ${claim.path} [${claim.scope}] (claimed ${claim.claimedAt})`,
      );
    }
  }
  if (summary.checkpointHistory.length === 0) {
    lines.push("  Checkpoints: none");
  } else {
    lines.push("  Checkpoints:");
    // Checkpoints are appended in capture order (see `addCheckpoint` in
    // store.ts), so this is already the chronological timeline.
    for (const checkpoint of summary.checkpointHistory) {
      lines.push(
        `    - ${checkpoint.createdAt} [${checkpoint.id}] ${checkpoint.summary}` +
          ` (change ${checkpoint.changeId}, commit ${checkpoint.commitId})`,
      );
    }
  }
  if (summary.evidence.length === 0) {
    lines.push("  Evidence: none");
  } else {
    lines.push("  Evidence:");
    for (const evidence of summary.evidence) {
      lines.push(
        `    - [${evidence.freshness}] ${evidence.type}/${evidence.label}: ${evidence.outcome}` +
          ` (checkpoint ${evidence.checkpointId}, ${evidence.createdAt})`,
      );
    }
  }
  if (summary.dependencies.length === 0) {
    lines.push("  Dependencies: none");
  } else {
    lines.push("  Dependencies:");
    for (const dependency of summary.dependencies) {
      lines.push(`    - ${dependency}`);
    }
  }
  if (summary.conflicts.length === 0) {
    lines.push("  Conflicts: none");
  } else {
    lines.push("  Conflicts:");
    for (const conflict of summary.conflicts) {
      lines.push(
        `    - ${conflict.changeSetAId} @ ${conflict.changeSetAPath} [${conflict.changeSetAScope}]` +
          ` <-> ${conflict.changeSetBId} @ ${conflict.changeSetBPath} [${conflict.changeSetBScope}]` +
          ` — overlap: ${conflict.overlapPath} [${conflict.overlapScope}]`,
      );
    }
  }
  return lines;
}

/**
 * Renders the same information `inspectChangeState` returns as structured
 * data into a human-readable view for the terminal interface, so nothing
 * about active changes/claims is available only via free-text output that
 * differs from the structured result.
 */
export function formatChangeState(result: InspectChangeStateResult): string {
  if (!result.ok) {
    return `Error: ${result.errors.join(" ")}`;
  }
  if (result.changeSets.length === 0) {
    return "No active change sets.";
  }

  const lines: string[] = [];
  for (const summary of result.summaries) {
    lines.push(...formatReviewSummary(summary));
    lines.push("");
  }

  if (result.overlaps.length === 0) {
    lines.push("Overlaps: none");
  } else {
    lines.push("Overlaps:");
    for (const overlap of result.overlaps) {
      lines.push(
        `  - ${overlap.changeSetAId} (${overlap.changeSetAActor}) @ ${overlap.changeSetAPath} [${overlap.changeSetAScope}]` +
          ` <-> ${overlap.changeSetBId} (${overlap.changeSetBActor}) @ ${overlap.changeSetBPath} [${overlap.changeSetBScope}]` +
          ` — overlap: ${overlap.overlapPath} [${overlap.overlapScope}]`,
      );
    }
  }

  return lines.join("\n").trimEnd();
}
