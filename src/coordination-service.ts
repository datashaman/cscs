import { inspectChangeState } from "./commands/inspect-change-state.js";
import {
  beginChange,
  type BeginChangeOptions,
  type BeginChangeResult,
} from "./commands/begin-change.js";
import {
  claimPaths,
  type ClaimPathsOptions,
  type ClaimPathsResult,
} from "./commands/claim-paths.js";
import {
  checkpointChange,
  type CheckpointChangeOptions,
  type CheckpointChangeResult,
} from "./commands/checkpoint-change.js";
import {
  attachEvidence,
  type AttachEvidenceOptions,
  type AttachEvidenceResult,
} from "./commands/attach-evidence.js";
import {
  evaluateSubmissionEligibility,
  submitChange,
  type SubmissionCondition,
  type SubmitChangeResult,
} from "./commands/submit-change.js";
import {
  addDependencyCommand,
  type AddDependencyOptions,
  type AddDependencyResult,
} from "./commands/add-dependency.js";
import {
  removeDependencyCommand,
  type RemoveDependencyOptions,
  type RemoveDependencyResult,
} from "./commands/remove-dependency.js";
import type { OverlapRecord } from "./claims.js";
import type { ChangeSetReviewSummary } from "./review-summary.js";

export interface CoordinatedChange extends ChangeSetReviewSummary {
  latestCheckpoint?: ChangeSetReviewSummary["checkpointHistory"][number];
  submission: {
    eligible: boolean;
    conditions: SubmissionCondition[];
  };
}

export interface CoordinationState {
  ok: boolean;
  repoPath: string;
  selectedChangeId?: string;
  selectedChange?: CoordinatedChange;
  activeChanges: CoordinatedChange[];
  overlaps: OverlapRecord[];
  errors: string[];
}

export interface CoordinationService {
  inspect(repoPath: string, selectedChangeId?: string): Promise<CoordinationState>;
  begin(options: BeginChangeOptions): Promise<BeginChangeResult>;
  claim(options: ClaimPathsOptions): Promise<ClaimPathsResult>;
  checkpoint(options: CheckpointChangeOptions): Promise<CheckpointChangeResult>;
  attachEvidence(options: AttachEvidenceOptions): Promise<AttachEvidenceResult>;
  submit(repoPath: string, id: string): Promise<SubmitChangeResult>;
  addDependency(options: AddDependencyOptions): Promise<AddDependencyResult>;
  removeDependency(
    options: RemoveDependencyOptions,
  ): Promise<RemoveDependencyResult>;
}

/** Canonical application boundary shared by terminal and future MCP adapters. */
export const coordinationService: CoordinationService = {
  async inspect(repoPath, selectedChangeId) {
    const result = await inspectChangeState({ repoPath });
    const activeChanges = result.summaries.map((summary) => {
      const changeSet = result.changeSets.find((item) => item.id === summary.id)!;
      const eligibility = evaluateSubmissionEligibility(
        changeSet,
        result.changeSets,
      );
      return {
        ...summary,
        latestCheckpoint: summary.checkpointHistory.at(-1),
        submission: {
          eligible: eligibility.eligible,
          conditions: eligibility.conditions,
        },
      };
    });
    const resolvedSelectedId = activeChanges.some(
      (change) => change.id === selectedChangeId,
    )
      ? selectedChangeId
      : activeChanges[0]?.id;

    return {
      ok: result.ok,
      repoPath: result.repoPath,
      selectedChangeId: resolvedSelectedId,
      selectedChange: activeChanges.find(
        (change) => change.id === resolvedSelectedId,
      ),
      activeChanges,
      overlaps: result.overlaps,
      errors: result.errors,
    };
  },

  begin(options) {
    return beginChange(options);
  },

  claim(options) {
    return claimPaths(options);
  },

  checkpoint(options) {
    return checkpointChange(options);
  },

  attachEvidence(options) {
    return attachEvidence(options);
  },

  submit(repoPath, id) {
    return submitChange({ repoPath, id });
  },

  addDependency(options) {
    return addDependencyCommand(options);
  },

  removeDependency(options) {
    return removeDependencyCommand(options);
  },
};
