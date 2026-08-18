import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { resolve } from "node:path";

import { addChangeSet, type ChangeSetRecord } from "../store.js";

export interface BeginChangeOptions {
  repoPath: string;
  actor: string;
  intent: string;
}

export interface BeginChangeResult {
  ok: boolean;
  repoPath: string;
  changeSet?: ChangeSetRecord;
  errors: string[];
}

export async function beginChange(
  options: BeginChangeOptions,
): Promise<BeginChangeResult> {
  const errors: string[] = [];
  const repoPath = resolve(options.repoPath);

  try {
    const pathStat = await stat(repoPath);
    if (!pathStat.isDirectory()) {
      errors.push(`Path is not a directory: ${repoPath}`);
      return { ok: false, repoPath, errors };
    }
  } catch {
    errors.push(`Path does not exist: ${repoPath}`);
    return { ok: false, repoPath, errors };
  }

  const actor = options.actor?.trim() ?? "";
  const intent = options.intent?.trim() ?? "";

  if (!actor) {
    errors.push("An actor is required to begin a change set.");
  }
  if (!intent) {
    errors.push(
      "An intent is required to begin a change set and cannot be empty.",
    );
  }
  if (errors.length > 0) {
    return { ok: false, repoPath, errors };
  }

  const changeSet: ChangeSetRecord = {
    id: randomUUID(),
    actor,
    intent,
    createdAt: new Date().toISOString(),
  };

  await addChangeSet(repoPath, changeSet);

  return { ok: true, repoPath, changeSet, errors };
}
