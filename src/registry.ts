import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

/**
 * Tracks which repositories a human expert wants to see in `cscs triage`,
 * spanning many independently `cscs init`-ed repos. Deliberately lives
 * outside any single repo's `.cscs/` directory — it is not that repo's
 * disposable state, and removing one repo's `.cscs/` must never affect it.
 */
export interface Registry {
  repos: string[];
}

/**
 * Defaults to `~/.cscs/registry.json`. Every function here accepts an
 * optional path override so tests can point at a temp file instead of the
 * real home directory — never call these without one from a test.
 */
export function getRegistryPath(override?: string): string {
  return override ?? join(homedir(), ".cscs", "registry.json");
}

export async function loadRegistry(override?: string): Promise<Registry> {
  try {
    const raw = await readFile(getRegistryPath(override), "utf8");
    const parsed = JSON.parse(raw) as Partial<Registry>;
    return { repos: parsed.repos ?? [] };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return { repos: [] };
    }
    throw err;
  }
}

export async function saveRegistry(
  registry: Registry,
  override?: string,
): Promise<void> {
  const path = getRegistryPath(override);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(registry, null, 2)}\n`, "utf8");
}

/** Idempotent: tracking an already-tracked repo is a no-op, not an error. */
export async function addRepoToRegistry(
  repoPath: string,
  override?: string,
): Promise<Registry> {
  const resolved = resolve(repoPath);
  const registry = await loadRegistry(override);
  if (!registry.repos.includes(resolved)) {
    registry.repos = [...registry.repos, resolved];
    await saveRegistry(registry, override);
  }
  return registry;
}

/** Idempotent: untracking an already-absent repo is a no-op, not an error. */
export async function removeRepoFromRegistry(
  repoPath: string,
  override?: string,
): Promise<Registry> {
  const resolved = resolve(repoPath);
  const registry = await loadRegistry(override);
  const next = registry.repos.filter((r) => r !== resolved);
  if (next.length !== registry.repos.length) {
    await saveRegistry({ repos: next }, override);
  }
  return { repos: next };
}
