import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { trackRepo } from "../src/commands/track-repo.js";
import { beginChange } from "../src/commands/begin-change.js";
import { loadRegistry } from "../src/registry.js";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd });
  return stdout;
}

describe("trackRepo", () => {
  let workDir: string;
  let registryPath: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "cscs-track-repo-test-"));
    registryPath = join(workDir, "registry.json");
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("tracks a cscs-initialized repo", async () => {
    const repoPath = join(workDir, "repo");
    await execFileAsync("git", ["init", repoPath]);
    await git(repoPath, ["config", "user.email", "test@example.com"]);
    await git(repoPath, ["config", "user.name", "Test"]);
    await writeFile(join(repoPath, "README.md"), "hello\n");
    await git(repoPath, ["add", "README.md"]);
    await git(repoPath, ["commit", "-m", "initial commit"]);
    await execFileAsync("jj", ["git", "init", "--colocate", repoPath]);
    // `.cscs/` is created as a side effect of a real lifecycle action, same
    // as it would be by `cscs init` in normal use.
    await beginChange({ repoPath, actor: "agent", intent: "Do something" });

    const result = await trackRepo({ repoPath, registryPath });

    expect(result.ok).toBe(true);
    const registry = await loadRegistry(registryPath);
    expect(registry.repos).toEqual([repoPath]);
  });

  it("rejects a directory that has never been cscs-initialized", async () => {
    const repoPath = join(workDir, "not-initialized");
    await mkdir(repoPath, { recursive: true });

    const result = await trackRepo({ repoPath, registryPath });

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("has not been initialized for cscs");
    const registry = await loadRegistry(registryPath);
    expect(registry.repos).toEqual([]);
  });

  it("rejects a path that does not exist", async () => {
    const result = await trackRepo({
      repoPath: join(workDir, "missing"),
      registryPath,
    });

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("does not exist");
  });
});
