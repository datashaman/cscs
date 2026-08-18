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

export interface EvidenceRecord {
  id: string;
  checkpointId: string;
  type: EvidenceType;
  label: string;
  outcome: string;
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
}

function getChangesFilePath(repoPath: string): string {
  return join(getStateDir(repoPath), "changes.json");
}

export async function loadChangeSets(
  repoPath: string,
): Promise<ChangeSetRecord[]> {
  try {
    const raw = await readFile(getChangesFilePath(repoPath), "utf8");
    return JSON.parse(raw) as ChangeSetRecord[];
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
