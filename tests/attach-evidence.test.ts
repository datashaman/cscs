import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { beginChange } from "../src/commands/begin-change.js";
import { checkpointChange } from "../src/commands/checkpoint-change.js";
import { attachEvidence } from "../src/commands/attach-evidence.js";
import { loadChangeSets } from "../src/store.js";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd });
  return stdout;
}

describe("attachEvidence", () => {
  let workDir: string;
  let repoPath: string;
  let changeId: string;
  let checkpointId: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "cscs-attach-evidence-test-"));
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

    const checkpoint = await checkpointChange({
      repoPath,
      id: changeId,
      summary: "Initial checkpoint",
    });
    checkpointId = checkpoint.checkpoint!.id;
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("attaches evidence linked to a specific checkpoint", async () => {
    const result = await attachEvidence({
      repoPath,
      id: changeId,
      checkpointId,
      type: "test",
      label: "unit tests",
      outcome: "passed",
      method: "npm test",
      output: "32 passed, 0 failed",
    });

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.evidence).toMatchObject({
      checkpointId,
      type: "test",
      label: "unit tests",
      outcome: "passed",
      method: "npm test",
      output: "32 passed, 0 failed",
    });
    expect(() =>
      new Date(result.evidence!.createdAt).toISOString(),
    ).not.toThrow();

    const persisted = await loadChangeSets(repoPath);
    expect(persisted[0].evidence).toEqual([result.evidence]);
  });

  it("defaults output to an empty string when omitted", async () => {
    const result = await attachEvidence({
      repoPath,
      id: changeId,
      checkpointId,
      type: "lint",
      label: "eslint",
      outcome: "passed",
      method: "npm run lint",
    });

    expect(result.ok).toBe(true);
    expect(result.evidence!.output).toBe("");
  });

  it.each(["test", "lint", "build", "security", "screenshot", "manual"])(
    "accepts the %s evidence type",
    async (type) => {
      const result = await attachEvidence({
        repoPath,
        id: changeId,
        checkpointId,
        type,
        label: "some evidence",
        outcome: "passed",
        method: "some command",
      });

      expect(result.ok).toBe(true);
      expect(result.evidence!.type).toBe(type);
    },
  );

  it("rejects an evidence type outside the fixed set", async () => {
    const result = await attachEvidence({
      repoPath,
      id: changeId,
      checkpointId,
      type: "vibes",
      label: "some evidence",
      outcome: "passed",
      method: "some command",
    });

    expect(result.ok).toBe(false);
    expect(result.evidence).toBeUndefined();
    expect(result.errors[0]).toMatch(/must be one of/);

    const persisted = await loadChangeSets(repoPath);
    expect(persisted[0].evidence).toEqual([]);
  });

  it("rejects evidence with no label", async () => {
    const result = await attachEvidence({
      repoPath,
      id: changeId,
      checkpointId,
      type: "test",
      label: "   ",
      outcome: "passed",
      method: "npm test",
    });

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/label is required/);
  });

  it("rejects evidence with no outcome", async () => {
    const result = await attachEvidence({
      repoPath,
      id: changeId,
      checkpointId,
      type: "test",
      label: "unit tests",
      outcome: "   ",
      method: "npm test",
    });

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/outcome must be one of/);
  });

  it("rejects an evidence outcome outside passed/failed", async () => {
    const result = await attachEvidence({
      repoPath,
      id: changeId,
      checkpointId,
      type: "test",
      label: "unit tests",
      outcome: "success",
      method: "npm test",
    });

    expect(result.ok).toBe(false);
    expect(result.evidence).toBeUndefined();
    expect(result.errors[0]).toMatch(/outcome must be one of/);

    const persisted = await loadChangeSets(repoPath);
    expect(persisted[0].evidence).toEqual([]);
  });

  it.each(["passed", "failed"])("accepts the %s outcome", async (outcome) => {
    const result = await attachEvidence({
      repoPath,
      id: changeId,
      checkpointId,
      type: "test",
      label: "unit tests",
      outcome,
      method: "npm test",
    });

    expect(result.ok).toBe(true);
    expect(result.evidence!.outcome).toBe(outcome);
  });

  it("rejects evidence with no method", async () => {
    const result = await attachEvidence({
      repoPath,
      id: changeId,
      checkpointId,
      type: "test",
      label: "unit tests",
      outcome: "passed",
      method: "   ",
    });

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/method\/command is required/);
  });

  it("returns a clear error with known checkpoint ids when the checkpoint does not exist", async () => {
    const result = await attachEvidence({
      repoPath,
      id: changeId,
      checkpointId: "nonexistent-checkpoint",
      type: "test",
      label: "unit tests",
      outcome: "passed",
      method: "npm test",
    });

    expect(result.ok).toBe(false);
    expect(result.evidence).toBeUndefined();
    expect(result.errors[0]).toMatch(/No checkpoint found/);
    expect(result.errors[0]).toContain(checkpointId);
  });

  it("returns a clear error with known change-set ids when the change set does not exist", async () => {
    const result = await attachEvidence({
      repoPath,
      id: "nonexistent-change",
      checkpointId,
      type: "test",
      label: "unit tests",
      outcome: "passed",
      method: "npm test",
    });

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/No change set found/);
  });

  it("fails when the path does not exist", async () => {
    const result = await attachEvidence({
      repoPath: join(workDir, "does-not-exist"),
      id: changeId,
      checkpointId,
      type: "test",
      label: "unit tests",
      outcome: "passed",
      method: "npm test",
    });

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/does not exist/);
  });
});
