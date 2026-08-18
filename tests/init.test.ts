import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { initRepo } from "../src/commands/init.js";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd });
  return stdout;
}

describe("initRepo", () => {
  let workDir: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "cscs-init-test-"));
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("succeeds against an existing local Git repository", async () => {
    const repoPath = join(workDir, "repo");
    await execFileAsync("git", ["init", repoPath]);
    await git(repoPath, ["config", "user.email", "test@example.com"]);
    await git(repoPath, ["config", "user.name", "Test"]);
    await writeFile(join(repoPath, "README.md"), "hello\n");
    await git(repoPath, ["add", "README.md"]);
    await git(repoPath, ["commit", "-m", "initial commit"]);

    const logBefore = await git(repoPath, ["log", "--oneline"]);
    const statusBefore = await git(repoPath, ["status", "--porcelain"]);

    const result = await initRepo({ repoPath });

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.repoPath).toBe(repoPath);
    expect(result.preflight.ok).toBe(true);

    const logAfter = await git(repoPath, ["log", "--oneline"]);
    const statusAfter = await git(repoPath, ["status", "--porcelain"]);

    expect(logAfter).toBe(logBefore);
    expect(statusAfter).toBe(statusBefore);
    expect(statusAfter.trim()).toBe("");
  });

  it("creates a colocated Jujutsu repository when none exists", async () => {
    const repoPath = join(workDir, "repo");
    await execFileAsync("git", ["init", repoPath]);
    await git(repoPath, ["config", "user.email", "test@example.com"]);
    await git(repoPath, ["config", "user.name", "Test"]);
    await writeFile(join(repoPath, "README.md"), "hello\n");
    await git(repoPath, ["add", "README.md"]);
    await git(repoPath, ["commit", "-m", "initial commit"]);

    const logBefore = await git(repoPath, ["log", "--oneline"]);

    const result = await initRepo({ repoPath });

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.jujutsu).toEqual({ colocated: true, created: true });

    const jjStat = await stat(join(repoPath, ".jj"));
    expect(jjStat.isDirectory()).toBe(true);

    const logAfter = await git(repoPath, ["log", "--oneline"]);
    expect(logAfter).toBe(logBefore);
  });

  it("creates a prototype-owned state directory", async () => {
    const repoPath = join(workDir, "repo");
    await execFileAsync("git", ["init", repoPath]);
    await git(repoPath, ["config", "user.email", "test@example.com"]);
    await git(repoPath, ["config", "user.name", "Test"]);
    await writeFile(join(repoPath, "README.md"), "hello\n");
    await git(repoPath, ["add", "README.md"]);
    await git(repoPath, ["commit", "-m", "initial commit"]);

    const result = await initRepo({ repoPath });

    expect(result.ok).toBe(true);
    expect(result.stateDir).toBe(join(repoPath, ".cscs"));

    const stateDirStat = await stat(result.stateDir!);
    expect(stateDirStat.isDirectory()).toBe(true);
  });

  it("recognizes and reuses an existing colocated Jujutsu repository without error", async () => {
    const repoPath = join(workDir, "repo");
    await execFileAsync("git", ["init", repoPath]);
    await git(repoPath, ["config", "user.email", "test@example.com"]);
    await git(repoPath, ["config", "user.name", "Test"]);
    await writeFile(join(repoPath, "README.md"), "hello\n");
    await git(repoPath, ["add", "README.md"]);
    await git(repoPath, ["commit", "-m", "initial commit"]);
    await execFileAsync("jj", ["git", "init", "--colocate", repoPath]);

    const result = await initRepo({ repoPath });

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.jujutsu).toEqual({ colocated: true, created: false });
  });

  it("fails when the path is not a Git repository", async () => {
    const nonRepoPath = join(workDir, "not-a-repo");
    await execFileAsync("mkdir", [nonRepoPath]);

    const result = await initRepo({ repoPath: nonRepoPath });

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/not an existing local Git repository/);
  });

  it("fails when the path does not exist", async () => {
    const missingPath = join(workDir, "does-not-exist");

    const result = await initRepo({ repoPath: missingPath });

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/does not exist/);
  });
});
