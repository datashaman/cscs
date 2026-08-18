import type { OverlapRecord } from "./claims.js";
import {
  classifyEvidenceFreshness,
  type ChangeSetRecord,
  type ChangeSetWorkspace,
  type ClaimRecord,
  type CheckpointRecord,
  type EvidenceFreshness,
  type EvidenceRecord,
} from "./store.js";

export interface ReviewEvidence extends EvidenceRecord {
  freshness: EvidenceFreshness;
}

/**
 * One reviewer-oriented projection of a change set. The field names mirror
 * the review questions directly, so MCP/JSON callers do not have to join the
 * repository-wide overlap list back onto a change set themselves.
 *
 * Dependencies are change-set ids. No dependency mutation action exists in
 * the current POC yet, so newly-created change sets begin with an empty list.
 */
export interface ChangeSetReviewSummary {
  id: string;
  actor: string;
  intent: string;
  createdAt: string;
  workspace: ChangeSetWorkspace;
  claims: ClaimRecord[];
  checkpointHistory: CheckpointRecord[];
  evidence: ReviewEvidence[];
  dependencies: string[];
  conflicts: OverlapRecord[];
}

export function buildReviewSummary(
  changeSet: ChangeSetRecord,
  overlaps: OverlapRecord[],
): ChangeSetReviewSummary {
  return {
    id: changeSet.id,
    actor: changeSet.actor,
    intent: changeSet.intent,
    createdAt: changeSet.createdAt,
    workspace: changeSet.workspace,
    claims: changeSet.claims,
    checkpointHistory: changeSet.checkpoints,
    evidence: changeSet.evidence.map((record) => ({
      ...record,
      freshness: classifyEvidenceFreshness(changeSet, record),
    })),
    dependencies: changeSet.dependencies,
    conflicts: overlaps.filter(
      (overlap) =>
        overlap.changeSetAId === changeSet.id ||
        overlap.changeSetBId === changeSet.id,
    ),
  };
}
