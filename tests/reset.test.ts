import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { initRepo } from "../src/commands/init.js";
import { resetRepo } from "../src/commands/reset.js";
import { beginChange } from "../src/commands/begin-change.js";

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

  it("removes a populated state store and workspace without touching source files", async () => {
    const repoPath = join(workDir, "repo");
    await execFileAsync("git", ["init", repoPath]);
    await git(repoPath, ["config", "user.email", "test@example.com"]);
    await git(repoPath, ["config", "user.name", "Test"]);
    await writeFile(join(repoPath, "README.md"), "hello\n");
    await git(repoPath, ["add", "README.md"]);
    await git(repoPath, ["commit", "-m", "initial commit"]);

    const initResult = await initRepo({ repoPath });
    expect(initResult.ok).toBe(true);

    const begun = await beginChange({
      repoPath,
      actor: "reset-test-agent",
      intent: "Prove reset removes an isolated workspace",
    });
    expect(begun.ok).toBe(true);
    await writeFile(join(repoPath, ".cscs", "prototype.sqlite"), "db bytes");
    await writeFile(join(repoPath, "untracked-source.txt"), "keep me\n");

    expect((await stat(join(repoPath, ".cscs", "changes.json"))).isFile()).toBe(true);
    expect((await stat(join(repoPath, ".cscs", "prototype.sqlite"))).isFile()).toBe(true);
    expect((await stat(begun.changeSet!.workspace.path)).isDirectory()).toBe(true);

    const logBefore = await git(repoPath, ["log", "--oneline"]);
    const trackedTreeBefore = await git(repoPath, ["ls-files", "--stage"]);
    const initialCommit = (await git(repoPath, ["rev-parse", "HEAD"])).trim();
    await git(repoPath, ["branch", "cscs/changes/exported", initialCommit]);

    const result = await resetRepo({ repoPath });

    expect(result.ok).toBe(true);
    expect(result.removed).toBe(true);
    expect(result.stateDir).toBe(join(repoPath, ".cscs"));

    await expect(stat(result.stateDir)).rejects.toThrow();

    const jjStat = await stat(join(repoPath, ".jj"));
    expect(jjStat.isDirectory()).toBe(true);

    const logAfter = await git(repoPath, ["log", "--oneline"]);
    const trackedTreeAfter = await git(repoPath, ["ls-files", "--stage"]);
    expect(logAfter).toBe(logBefore);
    expect(trackedTreeAfter).toBe(trackedTreeBefore);

    expect(await readFile(join(repoPath, "README.md"), "utf8")).toBe("hello\n");
    expect(await readFile(join(repoPath, "untracked-source.txt"), "utf8")).toBe(
      "keep me\n",
    );

    expect(
      (await git(repoPath, ["rev-parse", "cscs/changes/exported"])).trim(),
    ).toBe(initialCommit);

    await writeFile(join(repoPath, "continued-with-git.txt"), "still usable\n");
    await git(repoPath, ["add", "continued-with-git.txt"]);
    await git(repoPath, ["commit", "-m", "continue after reset"]);

    expect(await git(repoPath, ["log", "-1", "--format=%s"])).toBe(
      "continue after reset\n",
    );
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
