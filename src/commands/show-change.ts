import { stat } from "node:fs/promises";
import { resolve } from "node:path";

import { getChangeSetById, loadChangeSets, type ChangeSetRecord } from "../store.js";
import { formatChangeSet } from "./inspect-change-state.js";

export interface ShowChangeOptions {
  repoPath: string;
  id: string;
}

export interface ShowChangeResult {
  ok: boolean;
  repoPath: string;
  id: string;
  changeSet?: ChangeSetRecord;
  errors: string[];
}

export async function showChange(
  options: ShowChangeOptions,
): Promise<ShowChangeResult> {
  const errors: string[] = [];
  const repoPath = resolve(options.repoPath);
  const id = options.id?.trim() ?? "";

  try {
    const pathStat = await stat(repoPath);
    if (!pathStat.isDirectory()) {
      errors.push(`Path is not a directory: ${repoPath}`);
      return { ok: false, repoPath, id, errors };
    }
  } catch {
    errors.push(`Path does not exist: ${repoPath}`);
    return { ok: false, repoPath, id, errors };
  }

  if (!id) {
    errors.push("A change-set id is required.");
    return { ok: false, repoPath, id, errors };
  }

  const changeSet = await getChangeSetById(repoPath, id);
  if (!changeSet) {
    const known = (await loadChangeSets(repoPath)).map((c) => c.id);
    errors.push(
      `No change set found with id ${id}.` +
        (known.length > 0
          ? ` Known change-set ids: ${known.join(", ")}`
          : " No change sets exist yet."),
    );
    return { ok: false, repoPath, id, errors };
  }

  return { ok: true, repoPath, id, changeSet, errors };
}

/**
 * Renders the selected change set as human-readable lines, including its
 * chronological checkpoint timeline — the terminal-facing view for
 * `show-change`, sharing the same per-change-set rendering `inspect` uses
 * so the two views stay consistent.
 */
export function formatShowChange(result: ShowChangeResult): string {
  if (!result.ok) {
    return `Error: ${result.errors.join(" ")}`;
  }
  return formatChangeSet(result.changeSet!).join("\n");
}
