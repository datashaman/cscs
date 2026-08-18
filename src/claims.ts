import { realpath } from "node:fs/promises";
import { dirname, isAbsolute, normalize, relative, resolve, sep } from "node:path";

export interface ClaimPathResolution {
  ok: boolean;
  relativePath?: string;
  error?: string;
}

/**
 * Resolves and validates a single repository-relative claim path against a
 * repository root, rejecting anything that would let a claim escape the
 * repository (absolute paths, `..` traversal, or a symlink that resolves
 * outside the repository).
 */
export async function resolveClaimPath(
  repoPath: string,
  rawPath: string,
): Promise<ClaimPathResolution> {
  const trimmed = rawPath?.trim() ?? "";
  if (!trimmed) {
    return { ok: false, error: "Claim path must not be empty." };
  }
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
  return { ok: true, relativePath };
}
