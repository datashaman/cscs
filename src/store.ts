import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { getStateDir } from "./paths.js";

export interface ChangeSetWorkspace {
  name: string;
  path: string;
  baseRevision?: string;
}

/**
 * Persisted record for a change set. Fields are intentionally minimal for
 * now (US-004/US-006); later stories (claims, checkpoints, evidence) will
 * extend this shape rather than introduce a parallel store.
 */
export interface ChangeSetRecord {
  id: string;
  actor: string;
  intent: string;
  createdAt: string;
  workspace: ChangeSetWorkspace;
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
