import { loadRegistry } from "../registry.js";
import type { ChangeSetReviewSummary } from "../review-summary.js";
import { buildReviewSummary } from "../review-summary.js";
import { inspectChangeState } from "./inspect-change-state.js";
import {
  evaluateSubmissionEligibility,
  type SubmissionCondition,
} from "./submit-change.js";

export interface TriageEntry extends ChangeSetReviewSummary {
  repoPath: string;
  submission: {
    eligible: boolean;
    conditions: SubmissionCondition[];
  };
}

export interface TriageOptions {
  /** Test-only escape hatch — production callers must never set this. */
  registryPath?: string;
}

export interface TriageResult {
  ok: boolean;
  /**
   * Every change set across every tracked repo, annotated with its own
   * submission eligibility and which repo it came from. Sorted so change
   * sets with a blocking condition surface first, then advisory-only ones,
   * then clean ones — reusing the same gate logic `submit_change` already
   * enforces rather than inventing a separate severity field.
   */
  entries: TriageEntry[];
  /** Tracked repo paths that could not be inspected (missing/uninitialized). */
  unreachableRepos: string[];
  errors: string[];
}

function priorityRank(entry: TriageEntry): number {
  if (entry.submission.conditions.some((c) => c.severity === "blocking")) {
    return 0;
  }
  if (entry.submission.conditions.length > 0) {
    return 1;
  }
  return 2;
}

export async function triageQueue(
  options: TriageOptions = {},
): Promise<TriageResult> {
  const registry = await loadRegistry(options.registryPath);
  const entries: TriageEntry[] = [];
  const unreachableRepos: string[] = [];

  for (const repoPath of registry.repos) {
    const inspected = await inspectChangeState({ repoPath });
    if (!inspected.ok) {
      unreachableRepos.push(repoPath);
      continue;
    }
    for (const changeSet of inspected.changeSets) {
      const eligibility = evaluateSubmissionEligibility(
        changeSet,
        inspected.changeSets,
      );
      entries.push({
        ...buildReviewSummary(changeSet, inspected.overlaps),
        repoPath,
        submission: {
          eligible: eligibility.eligible,
          conditions: eligibility.conditions,
        },
      });
    }
  }

  entries.sort((a, b) => priorityRank(a) - priorityRank(b));

  return { ok: true, entries, unreachableRepos, errors: [] };
}

export function formatTriageQueue(result: TriageResult): string {
  const lines: string[] = [];
  if (result.entries.length === 0) {
    lines.push("No change sets across tracked repos.");
  }
  for (const entry of result.entries) {
    const rank = priorityRank(entry);
    const label = rank === 0 ? "BLOCKED" : rank === 1 ? "ADVISORY" : "CLEAN";
    lines.push(`[${label}] ${entry.id} (${entry.actor}) — ${entry.intent}`);
    lines.push(`  repo: ${entry.repoPath}`);
    if (entry.submission.conditions.length === 0) {
      lines.push("  conditions: none");
    } else {
      for (const condition of entry.submission.conditions) {
        lines.push(`  [${condition.severity}] ${condition.message}`);
      }
    }
  }
  if (result.unreachableRepos.length > 0) {
    lines.push("");
    lines.push("Unreachable tracked repos (missing or not cscs-initialized):");
    for (const repoPath of result.unreachableRepos) {
      lines.push(`  - ${repoPath}`);
    }
  }
  return lines.join("\n").trimEnd();
}
