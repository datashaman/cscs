import { realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, normalize, relative, resolve, sep } from "node:path";

export type ClaimScope = "file" | "directory";

export interface ClaimPathResolution {
  ok: boolean;
  relativePath?: string;
  scope?: ClaimScope;
  error?: string;
}

/**
 * Resolves and validates a single repository-relative claim path against a
 * repository root, rejecting anything that would let a claim escape the
 * repository (absolute paths, `..` traversal, or a symlink that resolves
 * outside the repository). Also determines whether the claim scope is a
 * single file or a directory (and everything beneath it).
 */
export async function resolveClaimPath(
  repoPath: string,
  rawPath: string,
): Promise<ClaimPathResolution> {
  // Normalize separators first so a Windows-style path or one with
  // redundant/leading/trailing slashes compares consistently regardless of
  // how it was written.
  const trimmed = (rawPath?.trim() ?? "").replace(/\\/g, "/");
  if (!trimmed) {
    return { ok: false, error: "Claim path must not be empty." };
  }
  // A trailing slash is an explicit signal that the claim targets a
  // directory scope; capture it before `resolve`/`relative` strip it below.
  const explicitDirectory = trimmed !== "/" && trimmed.endsWith("/");
  if (isAbsolute(trimmed)) {
    return {
      ok: false,
      error: `Claim path must be repository-relative, not absolute: ${rawPath}`,
    };
  }

  const repoRoot = resolve(repoPath);
  const candidate = resolve(repoRoot, normalize(trimmed));

  if (candidate === repoRoot) {
    return {
      ok: false,
      error: `Claim path must not be the repository root: ${rawPath}`,
    };
  }
  if (!candidate.startsWith(repoRoot + sep)) {
    return {
      ok: false,
      error: `Claim path escapes the repository root: ${rawPath}`,
    };
  }

  const realRepoRoot = await realpath(repoRoot).catch(() => repoRoot);

  // Resolve symlinks along the deepest existing ancestor of the candidate
  // path (the candidate itself need not exist yet).
  let ancestor = candidate;
  let realAncestor = ancestor;
  while (true) {
    try {
      realAncestor = await realpath(ancestor);
      break;
    } catch {
      const parent = dirname(ancestor);
      if (parent === ancestor) {
        realAncestor = ancestor;
        break;
      }
      ancestor = parent;
    }
  }

  if (realAncestor !== realRepoRoot && !realAncestor.startsWith(realRepoRoot + sep)) {
    return {
      ok: false,
      error: `Claim path escapes the repository root via a symlink: ${rawPath}`,
    };
  }

  const relativePath = relative(repoRoot, candidate).split(sep).join("/");

  // A directory scope is either stated explicitly (trailing slash) or
  // discovered by checking the filesystem; a path that does not exist yet
  // (e.g. a file to be created) defaults to file scope.
  let scope: ClaimScope = "file";
  if (explicitDirectory) {
    scope = "directory";
  } else {
    try {
      const candidateStat = await stat(candidate);
      if (candidateStat.isDirectory()) {
        scope = "directory";
      }
    } catch {
      // Path does not exist yet; keep the file-scope default.
    }
  }

  return { ok: true, relativePath, scope };
}

export interface ClaimScopeInput {
  path: string;
  scope: ClaimScope;
}

/**
 * True if `descendantPath` is `ancestorDirPath` itself or nested beneath it.
 * Both paths must already be normalized, repository-relative, forward-slash
 * paths (as returned by `resolveClaimPath`).
 */
function isPathOrDescendant(descendantPath: string, ancestorDirPath: string): boolean {
  return (
    descendantPath === ancestorDirPath ||
    descendantPath.startsWith(`${ancestorDirPath}/`)
  );
}

/**
 * Determines whether two claim scopes intersect: identical paths always
 * overlap, and a directory claim overlaps any file or directory claim
 * nested beneath it (in either direction).
 */
export function claimsOverlap(a: ClaimScopeInput, b: ClaimScopeInput): boolean {
  if (a.path === b.path) {
    return true;
  }
  if (a.scope === "directory" && isPathOrDescendant(b.path, a.path)) {
    return true;
  }
  if (b.scope === "directory" && isPathOrDescendant(a.path, b.path)) {
    return true;
  }
  return false;
}

export interface ClaimOverlap {
  claimedPath: string;
  claimedScope: ClaimScope;
  otherChangeSetId: string;
  otherActor: string;
  otherPath: string;
  otherScope: ClaimScope;
}

export interface OtherChangeSetClaims {
  id: string;
  actor: string;
  claims: ClaimScopeInput[];
}

/**
 * Finds every existing claim, across the given other change sets, that
 * intersects `claim`. Callers are expected to have already excluded the
 * change set being claimed for (self-overlaps are not meaningful) and any
 * closed change sets (submitted/abandoned) they want ignored.
 */
export function findClaimOverlaps(
  claim: ClaimScopeInput,
  otherChangeSets: OtherChangeSetClaims[],
): ClaimOverlap[] {
  const overlaps: ClaimOverlap[] = [];
  for (const other of otherChangeSets) {
    for (const otherClaim of other.claims) {
      if (claimsOverlap(claim, otherClaim)) {
        overlaps.push({
          claimedPath: claim.path,
          claimedScope: claim.scope,
          otherChangeSetId: other.id,
          otherActor: other.actor,
          otherPath: otherClaim.path,
          otherScope: otherClaim.scope,
        });
      }
    }
  }
  return overlaps;
}
