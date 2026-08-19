import { stat } from "node:fs/promises";
import { resolve } from "node:path";

import {
  addDependency,
  getChangeSetById,
  loadChangeSets,
  type ChangeSetRecord,
} from "../store.js";

export interface AddDependencyOptions {
  repoPath: string;
  id: string;
  dependsOn: string;
}

export interface AddDependencyResult {
  ok: boolean;
  repoPath: string;
  id: string;
  dependsOn: string;
  changeSet?: ChangeSetRecord;
  errors: string[];
}

function knownIdsSuffix(known: string[]): string {
  return known.length > 0
    ? ` Known change-set ids: ${known.join(", ")}`
    : " No change sets exist yet.";
}

export async function addDependencyCommand(
  options: AddDependencyOptions,
): Promise<AddDependencyResult> {
  const errors: string[] = [];
  const repoPath = resolve(options.repoPath);
  const id = options.id?.trim() ?? "";
  const dependsOn = options.dependsOn?.trim() ?? "";

  try {
    const pathStat = await stat(repoPath);
    if (!pathStat.isDirectory()) {
      errors.push(`Path is not a directory: ${repoPath}`);
      return { ok: false, repoPath, id, dependsOn, errors };
    }
  } catch {
    errors.push(`Path does not exist: ${repoPath}`);
    return { ok: false, repoPath, id, dependsOn, errors };
  }

  if (!id) {
    errors.push("A change-set id is required.");
    return { ok: false, repoPath, id, dependsOn, errors };
  }
  if (!dependsOn) {
    errors.push("A dependsOn change-set id is required.");
    return { ok: false, repoPath, id, dependsOn, errors };
  }

  const changeSet = await getChangeSetById(repoPath, id);
  if (!changeSet) {
    const known = (await loadChangeSets(repoPath)).map((c) => c.id);
    errors.push(`No change set found with id ${id}.${knownIdsSuffix(known)}`);
    return { ok: false, repoPath, id, dependsOn, errors };
  }

  if (id === dependsOn) {
    errors.push(`Change set ${id} cannot depend on itself.`);
    return { ok: false, repoPath, id, dependsOn, errors };
  }

  const dependencyTarget = await getChangeSetById(repoPath, dependsOn);
  if (!dependencyTarget) {
    const known = (await loadChangeSets(repoPath)).map((c) => c.id);
    errors.push(
      `No change set found with id ${dependsOn}.${knownIdsSuffix(known)}`,
    );
    return { ok: false, repoPath, id, dependsOn, errors };
  }

  if (changeSet.dependencies.includes(dependsOn)) {
    errors.push(`Change set ${id} already depends on ${dependsOn}.`);
    return { ok: false, repoPath, id, dependsOn, errors };
  }

  const updated = await addDependency(repoPath, id, dependsOn);

  return { ok: true, repoPath, id, dependsOn, changeSet: updated, errors };
}
