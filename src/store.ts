import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { ClaimScope } from "./claims.js";
import { getStateDir } from "./paths.js";

export interface ChangeSetWorkspace {
  name: string;
  path: string;
  baseRevision?: string;
}

export interface ClaimRecord {
  path: string;
  scope: ClaimScope;
  claimedAt: string;
}

export interface CheckpointRecord {
  id: string;
  changeId: string;
  commitId: string;
  summary: string;
  createdAt: string;
}

export const EVIDENCE_TYPES = [
  "test",
  "lint",
  "build",
  "security",
  "screenshot",
  "manual",
] as const;

export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

export const EVIDENCE_OUTCOMES = ["passed", "failed"] as const;

export type EvidenceOutcome = (typeof EVIDENCE_OUTCOMES)[number];

export interface EvidenceRecord {
  id: string;
  checkpointId: string;
  type: EvidenceType;
  label: string;
  outcome: EvidenceOutcome;
  method: string;
  output: string;
  createdAt: string;
}

/**
 * Persisted record for a change set. Fields are intentionally minimal for
 * now (US-004/US-006/US-008/US-014/US-018); later stories will extend this
 * shape rather than introduce a parallel store.
 */
export interface ChangeSetRecord {
  id: string;
  actor: string;
  intent: string;
  createdAt: string;
  workspace: ChangeSetWorkspace;
  claims: ClaimRecord[];
  checkpoints: CheckpointRecord[];
  evidence: EvidenceRecord[];
  /** Stable ids of change sets this change depends on. */
  dependencies: string[];
}

function getChangesFilePath(repoPath: string): string {
  return join(getStateDir(repoPath), "changes.json");
}

export async function loadChangeSets(
  repoPath: string,
): Promise<ChangeSetRecord[]> {
  try {
    const raw = await readFile(getChangesFilePath(repoPath), "utf8");
    const records = JSON.parse(raw) as Array<
      Omit<ChangeSetRecord, "dependencies"> & { dependencies?: string[] }
    >;
    // Prototype state written before US-025 has no dependency collection.
    // Normalize it on read so old disposable stores remain inspectable.
    return records.map((record) => ({
      ...record,
      dependencies: record.dependencies ?? [],
    }));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw err;
  }
}

export async function saveChangeSets(
  repoPath: string,
  changeSets: ChangeSetRecord[],
): Promise<void> {
  await mkdir(getStateDir(repoPath), { recursive: true });
  await writeFile(
    getChangesFilePath(repoPath),
    `${JSON.stringify(changeSets, null, 2)}\n`,
    "utf8",
  );
}

export async function addChangeSet(
  repoPath: string,
  record: ChangeSetRecord,
): Promise<void> {
  const changeSets = await loadChangeSets(repoPath);
  if (changeSets.some((c) => c.id === record.id)) {
    throw new Error(`A change set with id ${record.id} already exists.`);
  }
  changeSets.push(record);
  await saveChangeSets(repoPath, changeSets);
}

export async function getChangeSetById(
  repoPath: string,
  id: string,
): Promise<ChangeSetRecord | undefined> {
  const changeSets = await loadChangeSets(repoPath);
  return changeSets.find((c) => c.id === id);
}

export async function addClaims(
  repoPath: string,
  id: string,
  claims: ClaimRecord[],
): Promise<ChangeSetRecord> {
  const changeSets = await loadChangeSets(repoPath);
  const changeSet = changeSets.find((c) => c.id === id);
  if (!changeSet) {
    throw new Error(`No change set found with id ${id}.`);
  }
  changeSet.claims = [...changeSet.claims, ...claims];
  await saveChangeSets(repoPath, changeSets);
  return changeSet;
}

export async function addCheckpoint(
  repoPath: string,
  id: string,
  checkpoint: CheckpointRecord,
): Promise<ChangeSetRecord> {
  const changeSets = await loadChangeSets(repoPath);
  const changeSet = changeSets.find((c) => c.id === id);
  if (!changeSet) {
    throw new Error(`No change set found with id ${id}.`);
  }
  changeSet.checkpoints = [...changeSet.checkpoints, checkpoint];
  await saveChangeSets(repoPath, changeSets);
  return changeSet;
}

export async function addDependency(
  repoPath: string,
  id: string,
  dependsOnId: string,
): Promise<ChangeSetRecord> {
  const changeSets = await loadChangeSets(repoPath);
  const changeSet = changeSets.find((c) => c.id === id);
  if (!changeSet) {
    throw new Error(`No change set found with id ${id}.`);
  }
  changeSet.dependencies = [...changeSet.dependencies, dependsOnId];
  await saveChangeSets(repoPath, changeSets);
  return changeSet;
}

export async function removeDependency(
  repoPath: string,
  id: string,
  dependsOnId: string,
): Promise<ChangeSetRecord> {
  const changeSets = await loadChangeSets(repoPath);
  const changeSet = changeSets.find((c) => c.id === id);
  if (!changeSet) {
    throw new Error(`No change set found with id ${id}.`);
  }
  changeSet.dependencies = changeSet.dependencies.filter(
    (d) => d !== dependsOnId,
  );
  await saveChangeSets(repoPath, changeSets);
  return changeSet;
}

export async function addEvidence(
  repoPath: string,
  id: string,
  evidence: EvidenceRecord,
): Promise<ChangeSetRecord> {
  const changeSets = await loadChangeSets(repoPath);
  const changeSet = changeSets.find((c) => c.id === id);
  if (!changeSet) {
    throw new Error(`No change set found with id ${id}.`);
  }
  changeSet.evidence = [...changeSet.evidence, evidence];
  await saveChangeSets(repoPath, changeSets);
  return changeSet;
}

/**
 * The change set's most recent checkpoint (last in the append-ordered
 * `checkpoints` array), or `undefined` if none has been captured yet.
 */
export function getLatestCheckpoint(
  changeSet: ChangeSetRecord,
): CheckpointRecord | undefined {
  return changeSet.checkpoints[changeSet.checkpoints.length - 1];
}

/**
 * Evidence is stale for submission purposes once a newer checkpoint has
 * been captured than the one it was attached to — staleness is derived
 * from the change set's current checkpoint history, not stored on the
 * evidence record itself.
 */
export function isEvidenceStale(
  changeSet: ChangeSetRecord,
  evidence: EvidenceRecord,
): boolean {
  const latest = getLatestCheckpoint(changeSet);
  return latest === undefined || evidence.checkpointId !== latest.id;
}

export const EVIDENCE_FRESHNESS = [
  "passing-current",
  "failed",
  "stale",
] as const;

export type EvidenceFreshness = (typeof EVIDENCE_FRESHNESS)[number];

/**
 * Three-way freshness classification for a piece of evidence, for review
 * (US-020) and submission-gate (US-021+) purposes. Staleness (attached to
 * a checkpoint that is no longer the latest) takes precedence over outcome:
 * a failed-and-stale record is reported as "stale", not "failed", since the
 * checkpoint it validated no longer reflects the current workspace state.
 */
export function classifyEvidenceFreshness(
  changeSet: ChangeSetRecord,
  evidence: EvidenceRecord,
): EvidenceFreshness {
  if (isEvidenceStale(changeSet, evidence)) {
    return "stale";
  }
  return evidence.outcome === "passed" ? "passing-current" : "failed";
}

/**
 * The evidence a submission gate should count: passing and attached to the
 * change set's latest checkpoint. Failed or stale evidence never counts,
 * regardless of how many other records exist.
 */
export function getPassingCurrentEvidence(
  changeSet: ChangeSetRecord,
): EvidenceRecord[] {
  return changeSet.evidence.filter(
    (evidence) => classifyEvidenceFreshness(changeSet, evidence) === "passing-current",
  );
}
