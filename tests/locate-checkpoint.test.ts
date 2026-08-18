import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { beginChange } from "../src/commands/begin-change.js";
import { checkpointChange } from "../src/commands/checkpoint-change.js";
import { locateCheckpoint } from "../src/commands/locate-checkpoint.js";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd });
  return stdout;
}

describe("locateCheckpoint", () => {
  let workDir: string;
  let repoPath: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "cscs-locate-checkpoint-test-"));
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

  it("re-locates the checkpoint's current commit id when the recorded commit id still matches", async () => {
    const begun = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });

    const checkpoint = await checkpointChange({
      repoPath,
      id: begun.changeSet!.id,
      summary: "Initial checkpoint",
    });

    const result = await locateCheckpoint({
      repoPath,
      id: begun.changeSet!.id,
      checkpointId: checkpoint.checkpoint!.id,
    });

    expect(result.ok).toBe(true);
    expect(result.currentCommitId).toBe(checkpoint.checkpoint!.commitId);
    expect(result.rewritten).toBe(false);
  });

  it("still re-locates the snapshot by change id after Jujutsu rewrites the underlying commit", async () => {
    const begun = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });

    const checkpoint = await checkpointChange({
      repoPath,
      id: begun.changeSet!.id,
      summary: "Initial checkpoint",
    });
    const recordedCommitId = checkpoint.checkpoint!.commitId;
    const changeId = checkpoint.checkpoint!.changeId;

    // Rewrite the commit's description via its stable change id. This
    // produces a new commit id for the same change id, simulating a
    // Jujutsu rewrite (describe/amend/rebase) after the checkpoint.
    await execFileAsync(
      "jj",
      ["describe", "-r", changeId, "-m", "rewritten description"],
      { cwd: repoPath },
    );

    const result = await locateCheckpoint({
      repoPath,
      id: begun.changeSet!.id,
      checkpointId: checkpoint.checkpoint!.id,
    });

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.currentCommitId).toBeDefined();
    expect(result.currentCommitId).not.toBe(recordedCommitId);
    expect(result.rewritten).toBe(true);
    expect(result.checkpoint!.commitId).toBe(recordedCommitId);
  });

  it("returns a clear error with known checkpoint ids when the checkpoint does not exist", async () => {
    const begun = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });

    await checkpointChange({
      repoPath,
      id: begun.changeSet!.id,
      summary: "Initial checkpoint",
    });

    const result = await locateCheckpoint({
      repoPath,
      id: begun.changeSet!.id,
      checkpointId: "nonexistent-checkpoint-id",
    });

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/No checkpoint found/);
  });

  it("returns a clear error with known change-set ids when the change set does not exist", async () => {
    const result = await locateCheckpoint({
      repoPath,
      id: "nonexistent-id",
      checkpointId: "some-checkpoint-id",
    });

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/No change set found/);
  });

  it("fails when the path does not exist", async () => {
    const result = await locateCheckpoint({
      repoPath: join(workDir, "does-not-exist"),
      id: "some-id",
      checkpointId: "some-checkpoint-id",
    });

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/does not exist/);
  });
});
