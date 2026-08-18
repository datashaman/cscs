import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { attachEvidence } from "../src/commands/attach-evidence.js";
import { beginChange } from "../src/commands/begin-change.js";
import { checkpointChange } from "../src/commands/checkpoint-change.js";
import { claimPaths } from "../src/commands/claim-paths.js";
import {
  formatSubmitChange,
  submitChange,
} from "../src/commands/submit-change.js";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd });
  return stdout;
}

describe("submitChange", () => {
  let workDir: string;
  let repoPath: string;
  let changeId: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "cscs-submit-change-test-"));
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
    changeId = begun.changeSet!.id;
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("rejects submission when the change set has zero checkpoints", async () => {
    const beforeHead = await git(repoPath, ["rev-parse", "HEAD"]);

    const result = await submitChange({ repoPath, id: changeId });

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/no checkpoints/i);
    expect(result.conditions).toEqual([
      expect.objectContaining({
        severity: "blocking",
        code: "no-checkpoints",
      }),
    ]);
    expect(formatSubmitChange(result)).toMatch(/\[BLOCKING\]/);

    // No Git-compatible export occurred: HEAD is unchanged.
    const afterHead = await git(repoPath, ["rev-parse", "HEAD"]);
    expect(afterHead).toBe(beforeHead);
  });

  it("rejects submission when no evidence has been attached", async () => {
    const checkpoint = await checkpointChange({
      repoPath,
      id: changeId,
      summary: "Initial checkpoint",
    });
    expect(checkpoint.ok).toBe(true);

    const result = await submitChange({ repoPath, id: changeId });

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/no evidence/i);
  });

  it("rejects submission when the only evidence attached to the latest checkpoint failed", async () => {
    const checkpoint = await checkpointChange({
      repoPath,
      id: changeId,
      summary: "Initial checkpoint",
    });
    await attachEvidence({
      repoPath,
      id: changeId,
      checkpointId: checkpoint.checkpoint!.id,
      type: "test",
      label: "unit tests",
      outcome: "failed",
      method: "npm test",
    });

    const result = await submitChange({ repoPath, id: changeId });

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/no passing evidence/i);
    expect(result.errors.join(" ")).toMatch(/1 failed/);
  });

  it("rejects submission when passing evidence is attached to a superseded checkpoint (stale)", async () => {
    const firstCheckpoint = await checkpointChange({
      repoPath,
      id: changeId,
      summary: "Initial checkpoint",
    });
    await attachEvidence({
      repoPath,
      id: changeId,
      checkpointId: firstCheckpoint.checkpoint!.id,
      type: "test",
      label: "unit tests",
      outcome: "passed",
      method: "npm test",
    });

    // A newer checkpoint supersedes the evidence above, marking it stale.
    await checkpointChange({
      repoPath,
      id: changeId,
      summary: "More work",
    });

    const result = await submitChange({ repoPath, id: changeId });

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/no passing evidence/i);
    expect(result.errors.join(" ")).toMatch(/1 stale/);
  });

  it("succeeds once passing evidence is attached to the latest checkpoint", async () => {
    const workspacePath = join(repoPath, ".cscs", "workspaces", changeId);
    await writeFile(join(workspacePath, "submitted.txt"), "exported through jj\n");
    const checkpoint = await checkpointChange({
      repoPath,
      id: changeId,
      summary: "Initial checkpoint",
    });
    await attachEvidence({
      repoPath,
      id: changeId,
      checkpointId: checkpoint.checkpoint!.id,
      type: "test",
      label: "unit tests",
      outcome: "passed",
      method: "npm test",
    });

    const result = await submitChange({ repoPath, id: changeId });

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.overlaps).toEqual([]);
    expect(result.conditions).toEqual([]);
    expect(formatSubmitChange(result)).toMatch(/APPROVED/);
    expect(result.changeSet?.id).toBe(changeId);
    expect(result.summary).toEqual(
      expect.objectContaining({
        id: changeId,
        intent: "Refactor the auth module",
        claims: [],
        checkpointHistory: [checkpoint.checkpoint],
        dependencies: [],
        conflicts: [],
      }),
    );
    expect(result.summary?.evidence).toEqual([
      expect.objectContaining({ freshness: "passing-current" }),
    ]);
    expect(formatSubmitChange(result)).toContain("Review summary:");
    expect(result.exportedRef).toBe(`refs/heads/cscs/changes/${changeId}`);
    expect(formatSubmitChange(result)).toContain(
      `Git reference: refs/heads/cscs/changes/${changeId}`,
    );

    // The exported snapshot is discoverable and inspectable with plain Git.
    const gitLog = await git(repoPath, [
      "log",
      "-1",
      "--format=%H",
      `cscs/changes/${changeId}`,
    ]);
    expect(gitLog.trim()).toBeTruthy();
    const exportedFile = await git(repoPath, [
      "show",
      `cscs/changes/${changeId}:submitted.txt`,
    ]);
    expect(exportedFile).toBe("exported through jj\n");
  });

  it("reports an active overlap involving the change set without blocking submission", async () => {
    const other = await beginChange({
      repoPath,
      actor: "agent-b",
      intent: "Also touch the auth module",
    });

    await claimPaths({ repoPath, id: changeId, paths: ["src/auth.ts"] });
    await claimPaths({ repoPath, id: other.changeSet!.id, paths: ["src/auth.ts"] });

    const checkpoint = await checkpointChange({
      repoPath,
      id: changeId,
      summary: "Initial checkpoint",
    });
    await attachEvidence({
      repoPath,
      id: changeId,
      checkpointId: checkpoint.checkpoint!.id,
      type: "test",
      label: "unit tests",
      outcome: "passed",
      method: "npm test",
    });

    const result = await submitChange({ repoPath, id: changeId });

    expect(result.ok).toBe(true);
    expect(result.overlaps).toHaveLength(1);
    expect(
      [result.overlaps[0].changeSetAId, result.overlaps[0].changeSetBId],
    ).toContain(changeId);
    expect(
      [result.overlaps[0].changeSetAId, result.overlaps[0].changeSetBId],
    ).toContain(other.changeSet!.id);
    expect(result.overlaps[0].overlapPath).toBe("src/auth.ts");
    expect(result.conditions).toEqual([
      expect.objectContaining({
        severity: "advisory",
        code: "unresolved-overlap",
      }),
    ]);
    expect(result.summary?.conflicts).toEqual(result.overlaps);
    expect(formatSubmitChange(result)).toMatch(/\[ADVISORY\]/);
  });

  it("reports an overlap even when submission is rejected by an earlier gate", async () => {
    const other = await beginChange({
      repoPath,
      actor: "agent-b",
      intent: "Also touch the auth module",
    });

    await claimPaths({ repoPath, id: changeId, paths: ["src/auth.ts"] });
    await claimPaths({ repoPath, id: other.changeSet!.id, paths: ["src/auth.ts"] });

    const result = await submitChange({ repoPath, id: changeId });

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/no checkpoints/i);
    expect(result.overlaps).toHaveLength(1);
    expect(result.conditions).toEqual([
      expect.objectContaining({ severity: "blocking", code: "no-checkpoints" }),
      expect.objectContaining({
        severity: "advisory",
        code: "unresolved-overlap",
      }),
    ]);
  });

  it("fails with a clear, recoverable error for an unknown change-set id", async () => {
    const result = await submitChange({ repoPath, id: "does-not-exist" });

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/No change set found/);
  });
});
