import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { claimPaths } from "../src/commands/claim-paths.js";
import { beginChange } from "../src/commands/begin-change.js";
import { loadChangeSets } from "../src/store.js";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd });
  return stdout;
}

describe("claimPaths", () => {
  let workDir: string;
  let repoPath: string;
  let changeSetId: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "cscs-claim-paths-test-"));
    repoPath = join(workDir, "repo");
    await execFileAsync("git", ["init", repoPath]);
    await git(repoPath, ["config", "user.email", "test@example.com"]);
    await git(repoPath, ["config", "user.name", "Test"]);
    await writeFile(join(repoPath, "README.md"), "hello\n");
    await git(repoPath, ["add", "README.md"]);
    await git(repoPath, ["commit", "-m", "initial commit"]);
    await execFileAsync("jj", ["git", "init", "--colocate", repoPath]);

    const begun = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });
    changeSetId = begun.changeSet!.id;
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("claims one or more repository-relative paths for a change set", async () => {
    const result = await claimPaths({
      repoPath,
      id: changeSetId,
      paths: ["src/index.ts", "src/utils/"],
    });

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.claimed?.map((c) => c.path)).toEqual([
      "src/index.ts",
      "src/utils",
    ]);
    expect(result.claimed?.every((c) => c.claimedAt)).toBe(true);
  });

  it("persists claimed paths so they are visible in change-set state", async () => {
    await claimPaths({
      repoPath,
      id: changeSetId,
      paths: ["src/index.ts"],
    });

    const changeSets = await loadChangeSets(repoPath);
    expect(changeSets[0].claims).toEqual([
      { path: "src/index.ts", claimedAt: expect.any(String) },
    ]);
  });

  it("accumulates claims across multiple calls", async () => {
    await claimPaths({ repoPath, id: changeSetId, paths: ["a.ts"] });
    const second = await claimPaths({
      repoPath,
      id: changeSetId,
      paths: ["b.ts"],
    });

    expect(second.changeSet?.claims.map((c) => c.path)).toEqual([
      "a.ts",
      "b.ts",
    ]);
  });

  it("rejects a path containing .. that escapes the repository root", async () => {
    const result = await claimPaths({
      repoPath,
      id: changeSetId,
      paths: ["../outside.ts"],
    });

    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => /escapes the repository root/.test(e))).toBe(
      true,
    );

    const changeSets = await loadChangeSets(repoPath);
    expect(changeSets[0].claims).toEqual([]);
  });

  it("rejects an absolute path", async () => {
    const result = await claimPaths({
      repoPath,
      id: changeSetId,
      paths: ["/etc/passwd"],
    });

    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => /absolute/.test(e))).toBe(true);
  });

  it("rejects a path that escapes the repository root via a symlink", async () => {
    const outsideDir = join(workDir, "outside");
    await mkdir(outsideDir);
    await symlink(outsideDir, join(repoPath, "escape-link"));

    const result = await claimPaths({
      repoPath,
      id: changeSetId,
      paths: ["escape-link/secret.ts"],
    });

    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => /symlink/.test(e))).toBe(true);
  });

  it("rejects claiming the repository root itself", async () => {
    const result = await claimPaths({
      repoPath,
      id: changeSetId,
      paths: ["."],
    });

    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => /repository root/.test(e))).toBe(true);
  });

  it("fails when the change set does not exist", async () => {
    const result = await claimPaths({
      repoPath,
      id: "nonexistent-id",
      paths: ["src/index.ts"],
    });

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/No change set found/);
  });

  it("fails when no paths are provided", async () => {
    const result = await claimPaths({
      repoPath,
      id: changeSetId,
      paths: [],
    });

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/At least one path/);
  });
});
