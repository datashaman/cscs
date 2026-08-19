import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  addRepoToRegistry,
  getRegistryPath,
  loadRegistry,
  removeRepoFromRegistry,
} from "../src/registry.js";

describe("registry", () => {
  let workDir: string;
  let registryPath: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "cscs-registry-test-"));
    registryPath = join(workDir, "registry.json");
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("never resolves to a real path when no override is given at the call site under test", () => {
    // This test's own assertions all pass an explicit override; this case
    // just documents the default so a future edit can't silently drop it.
    expect(getRegistryPath()).not.toBe(registryPath);
    expect(getRegistryPath(registryPath)).toBe(registryPath);
  });

  it("returns an empty registry when no file exists yet", async () => {
    const registry = await loadRegistry(registryPath);
    expect(registry).toEqual({ repos: [] });
  });

  it("tracks a repo and persists it", async () => {
    await addRepoToRegistry("/some/repo", registryPath);
    const registry = await loadRegistry(registryPath);
    expect(registry.repos).toEqual(["/some/repo"]);

    const raw = await readFile(registryPath, "utf8");
    expect(JSON.parse(raw)).toEqual({ repos: ["/some/repo"] });
  });

  it("is idempotent when tracking the same repo twice", async () => {
    await addRepoToRegistry("/some/repo", registryPath);
    await addRepoToRegistry("/some/repo", registryPath);
    const registry = await loadRegistry(registryPath);
    expect(registry.repos).toEqual(["/some/repo"]);
  });

  it("resolves relative paths before storing", async () => {
    await addRepoToRegistry("./repo", registryPath);
    const registry = await loadRegistry(registryPath);
    expect(registry.repos[0]).toBe(join(process.cwd(), "repo"));
  });

  it("untracks a repo", async () => {
    await addRepoToRegistry("/some/repo", registryPath);
    await addRepoToRegistry("/other/repo", registryPath);
    await removeRepoFromRegistry("/some/repo", registryPath);
    const registry = await loadRegistry(registryPath);
    expect(registry.repos).toEqual(["/other/repo"]);
  });

  it("is idempotent when untracking a repo that isn't tracked", async () => {
    const registry = await removeRepoFromRegistry("/never/tracked", registryPath);
    expect(registry.repos).toEqual([]);
  });
});
