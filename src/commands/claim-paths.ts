import { stat } from "node:fs/promises";
import { resolve } from "node:path";

import { findClaimOverlaps, resolveClaimPath, type ClaimOverlap } from "../claims.js";
import {
  addClaims,
  getChangeSetById,
  loadChangeSets,
  type ChangeSetRecord,
  type ClaimRecord,
} from "../store.js";

export interface ClaimPathsOptions {
  repoPath: string;
  id: string;
  paths: string[];
}

export interface ClaimPathsResult {
  ok: boolean;
  repoPath: string;
  id: string;
  claimed?: ClaimRecord[];
  changeSet?: ChangeSetRecord;
  /**
   * Advisory (non-blocking) overlaps between the paths just claimed and
   * another active change set's claims. Presence of overlaps never fails
   * the claim — see US-010/US-011.
   */
  overlaps?: ClaimOverlap[];
  errors: string[];
}

export async function claimPaths(
  options: ClaimPathsOptions,
): Promise<ClaimPathsResult> {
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

  const rawPaths = options.paths ?? [];
  if (rawPaths.length === 0) {
    errors.push("At least one path is required to claim.");
    return { ok: false, repoPath, id, errors };
  }

  const claimedAt = new Date().toISOString();
  const claims: ClaimRecord[] = [];
  for (const rawPath of rawPaths) {
    const resolved = await resolveClaimPath(repoPath, rawPath);
    if (!resolved.ok) {
      errors.push(resolved.error!);
      continue;
    }
    claims.push({ path: resolved.relativePath!, scope: resolved.scope!, claimedAt });
  }

  if (errors.length > 0) {
    return { ok: false, repoPath, id, errors };
  }

  // No change set can be closed (submitted/abandoned) yet — that lifecycle
  // doesn't exist in this codebase yet (see US-021+) — so every other
  // change set is currently active and considered for overlaps.
  const otherChangeSets = (await loadChangeSets(repoPath))
    .filter((c) => c.id !== id)
    .map((c) => ({ id: c.id, actor: c.actor, claims: c.claims }));
  const overlaps = claims.flatMap((claim) =>
    findClaimOverlaps(claim, otherChangeSets),
  );

  const updated = await addClaims(repoPath, id, claims);

  return {
    ok: true,
    repoPath,
    id,
    claimed: claims,
    changeSet: updated,
    overlaps,
    errors,
  };
}
