import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { addRepoToRegistry, loadRegistry } from "../src/registry.js";
import { untrackRepo } from "../src/commands/untrack-repo.js";

describe("untrackRepo", () => {
  let workDir: string;
  let registryPath: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "cscs-untrack-repo-test-"));
    registryPath = join(workDir, "registry.json");
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("removes a tracked repo", async () => {
    await addRepoToRegistry("/some/repo", registryPath);
    await addRepoToRegistry("/other/repo", registryPath);

    const result = await untrackRepo({ repoPath: "/some/repo", registryPath });

    expect(result.ok).toBe(true);
    const registry = await loadRegistry(registryPath);
    expect(registry.repos).toEqual(["/other/repo"]);
  });

  it("succeeds even for a repo that was deleted from disk (never tracked)", async () => {
    const result = await untrackRepo({
      repoPath: join(workDir, "long-gone"),
      registryPath,
    });

    expect(result.ok).toBe(true);
  });
});
