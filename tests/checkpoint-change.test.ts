import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { beginChange } from "../src/commands/begin-change.js";
import { checkpointChange } from "../src/commands/checkpoint-change.js";
import { loadChangeSets } from "../src/store.js";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd });
  return stdout;
}

describe("checkpointChange", () => {
  let workDir: string;
  let repoPath: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "cscs-checkpoint-change-test-"));
    repoPath = join(workDir, "repo");
    await execFileAsync("git", ["init", repoPath]);
    await git(repoPath, ["config", "user.email", "test@example.com"]);
    await git(repoPath, ["config", "user.name", "Test"]);
    await writeFile(join(repoPath, "README.md"), "hello\n");
    await git(repoPath, ["add", "README.md"]);
    await git(repoPath, ["commit", "-m", "initial commit"]);
    await execFileAsync("jj", ["git", "init", "--colocate", repoPath]);
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("captures the current workspace state without any manual staging", async () => {
    const begun = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });
    expect(begun.ok).toBe(true);

    await writeFile(
      join(begun.changeSet!.workspace.path, "new-file.txt"),
      "content\n",
    );

    const result = await checkpointChange({
      repoPath,
      id: begun.changeSet!.id,
      summary: "Added new-file.txt",
    });

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.checkpoint).toBeDefined();
    expect(result.checkpoint!.changeId).toMatch(/^[a-z]+$/);
    expect(result.checkpoint!.commitId).toMatch(/^[0-9a-f]+$/);
    expect(result.checkpoint!.summary).toBe("Added new-file.txt");
    expect(() =>
      new Date(result.checkpoint!.createdAt).toISOString(),
    ).not.toThrow();

    const { stdout } = await execFileAsync(
      "jj",
      ["log", "--no-graph", "-r", "@", "-T", "commit_id"],
      { cwd: begun.changeSet!.workspace.path },
    );
    expect(stdout.trim()).toBe(result.checkpoint!.commitId);
  });

  it("records the checkpoint's Jujutsu change and commit ids on the change set", async () => {
    const begun = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });

    const result = await checkpointChange({
      repoPath,
      id: begun.changeSet!.id,
      summary: "Initial checkpoint",
    });

    expect(result.changeSet?.checkpoints).toHaveLength(1);
    expect(result.changeSet?.checkpoints[0]).toEqual(result.checkpoint);

    const persisted = await loadChangeSets(repoPath);
    expect(persisted[0].checkpoints).toEqual([result.checkpoint]);
  });

  it("captures a new commit id after a subsequent edit and checkpoint", async () => {
    const begun = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });

    const first = await checkpointChange({
      repoPath,
      id: begun.changeSet!.id,
      summary: "First checkpoint",
    });

    await writeFile(
      join(begun.changeSet!.workspace.path, "another-file.txt"),
      "more content\n",
    );

    const second = await checkpointChange({
      repoPath,
      id: begun.changeSet!.id,
      summary: "Second checkpoint",
    });

    expect(second.ok).toBe(true);
    expect(second.checkpoint!.commitId).not.toBe(first.checkpoint!.commitId);

    const persisted = await loadChangeSets(repoPath);
    expect(persisted[0].checkpoints).toHaveLength(2);
  });

  it("returns a clear error with known ids when the change set does not exist", async () => {
    await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });

    const result = await checkpointChange({
      repoPath,
      id: "nonexistent-id",
      summary: "Some summary",
    });

    expect(result.ok).toBe(false);
    expect(result.checkpoint).toBeUndefined();
    expect(result.errors[0]).toMatch(/No change set found/);
  });

  it("fails when the path does not exist", async () => {
    const result = await checkpointChange({
      repoPath: join(workDir, "does-not-exist"),
      id: "some-id",
      summary: "Some summary",
    });

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/does not exist/);
  });

  it("rejects a checkpoint with no summary", async () => {
    const begun = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });

    const result = await checkpointChange({
      repoPath,
      id: begun.changeSet!.id,
      summary: "   ",
    });

    expect(result.ok).toBe(false);
    expect(result.checkpoint).toBeUndefined();
    expect(result.errors[0]).toMatch(/summary is required/);

    const persisted = await loadChangeSets(repoPath);
    expect(persisted[0].checkpoints).toEqual([]);
  });
});
