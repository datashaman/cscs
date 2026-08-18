import { stat } from "node:fs/promises";
import { resolve } from "node:path";

import { findAllClaimOverlaps, type OverlapRecord } from "../claims.js";
import {
  classifyEvidenceFreshness,
  loadChangeSets,
  type ChangeSetRecord,
} from "../store.js";

export interface InspectChangeStateOptions {
  repoPath: string;
}

export interface InspectChangeStateResult {
  ok: boolean;
  repoPath: string;
  changeSets: ChangeSetRecord[];
  overlaps: OverlapRecord[];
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
      return { ok: false, repoPath, changeSets: [], overlaps: [], errors };
    }
  } catch {
    errors.push(`Path does not exist: ${repoPath}`);
    return { ok: false, repoPath, changeSets: [], overlaps: [], errors };
  }

  const changeSets = await loadChangeSets(repoPath);
  const overlaps = findAllClaimOverlaps(changeSets);

  return { ok: true, repoPath, changeSets, overlaps, errors };
}

/**
 * Renders a single change set's details, including its chronological
 * checkpoint timeline, as human-readable lines. Shared by `formatChangeState`
 * (repository-level view, one block per change set) and `show-change`'s
 * human-readable view of a single selected change, so both surfaces render
 * the timeline identically.
 */
export function formatChangeSet(changeSet: ChangeSetRecord): string[] {
  const lines: string[] = [];
  lines.push(`Change set ${changeSet.id} (${changeSet.actor})`);
  lines.push(`  Intent: ${changeSet.intent}`);
  lines.push(`  Created: ${changeSet.createdAt}`);
  lines.push(
    `  Workspace: ${changeSet.workspace.name} (${changeSet.workspace.path})`,
  );
  if (changeSet.claims.length === 0) {
    lines.push("  Claims: none");
  } else {
    lines.push("  Claims:");
    for (const claim of changeSet.claims) {
      lines.push(
        `    - ${claim.path} [${claim.scope}] (claimed ${claim.claimedAt})`,
      );
    }
  }
  if (changeSet.checkpoints.length === 0) {
    lines.push("  Checkpoints: none");
  } else {
    lines.push("  Checkpoints:");
    // Checkpoints are appended in capture order (see `addCheckpoint` in
    // store.ts), so this is already the chronological timeline.
    for (const checkpoint of changeSet.checkpoints) {
      lines.push(
        `    - ${checkpoint.createdAt} [${checkpoint.id}] ${checkpoint.summary}` +
          ` (change ${checkpoint.changeId}, commit ${checkpoint.commitId})`,
      );
    }
  }
  if (changeSet.evidence.length === 0) {
    lines.push("  Evidence: none");
  } else {
    lines.push("  Evidence:");
    for (const evidence of changeSet.evidence) {
      const freshness = classifyEvidenceFreshness(changeSet, evidence);
      lines.push(
        `    - [${freshness}] ${evidence.type}/${evidence.label}: ${evidence.outcome}` +
          ` (checkpoint ${evidence.checkpointId}, ${evidence.createdAt})`,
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
  for (const changeSet of result.changeSets) {
    lines.push(...formatChangeSet(changeSet));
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
