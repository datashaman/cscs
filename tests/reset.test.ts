import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { initRepo } from "../src/commands/init.js";
import { resetRepo } from "../src/commands/reset.js";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd });
  return stdout;
}

describe("resetRepo", () => {
  let workDir: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "cscs-reset-test-"));
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("removes the prototype-owned state directory left by init", async () => {
    const repoPath = join(workDir, "repo");
    await execFileAsync("git", ["init", repoPath]);
    await git(repoPath, ["config", "user.email", "test@example.com"]);
    await git(repoPath, ["config", "user.name", "Test"]);
    await writeFile(join(repoPath, "README.md"), "hello\n");
    await git(repoPath, ["add", "README.md"]);
    await git(repoPath, ["commit", "-m", "initial commit"]);

    const initResult = await initRepo({ repoPath });
    expect(initResult.ok).toBe(true);

    const logBefore = await git(repoPath, ["log", "--oneline"]);
    const statusBefore = await git(repoPath, ["status", "--porcelain"]);

    const result = await resetRepo({ repoPath });

    expect(result.ok).toBe(true);
    expect(result.removed).toBe(true);
    expect(result.stateDir).toBe(join(repoPath, ".cscs"));

    await expect(stat(result.stateDir)).rejects.toThrow();

    const jjStat = await stat(join(repoPath, ".jj"));
    expect(jjStat.isDirectory()).toBe(true);

    const logAfter = await git(repoPath, ["log", "--oneline"]);
    const statusAfter = await git(repoPath, ["status", "--porcelain"]);
    expect(logAfter).toBe(logBefore);
    expect(statusAfter).toBe(statusBefore);

    const readme = await stat(join(repoPath, "README.md"));
    expect(readme.isFile()).toBe(true);
  });

  it("succeeds without error when there is no state directory to remove", async () => {
    const repoPath = join(workDir, "repo");
    await execFileAsync("git", ["init", repoPath]);

    const result = await resetRepo({ repoPath });

    expect(result.ok).toBe(true);
    expect(result.removed).toBe(false);
    expect(result.errors).toEqual([]);
  });

  it("fails when the path does not exist", async () => {
    const missingPath = join(workDir, "does-not-exist");

    const result = await resetRepo({ repoPath: missingPath });

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/does not exist/);
  });
});
