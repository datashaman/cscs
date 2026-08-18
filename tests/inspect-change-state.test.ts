import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { attachEvidence } from "../src/commands/attach-evidence.js";
import { claimPaths } from "../src/commands/claim-paths.js";
import { beginChange } from "../src/commands/begin-change.js";
import { checkpointChange } from "../src/commands/checkpoint-change.js";
import {
  formatChangeState,
  inspectChangeState,
} from "../src/commands/inspect-change-state.js";
import { coordinationService } from "../src/coordination-service.js";
import { loadChangeSets, saveChangeSets } from "../src/store.js";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd });
  return stdout;
}

describe("inspectChangeState", () => {
  let workDir: string;
  let repoPath: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "cscs-inspect-change-state-test-"));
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

  it("returns an empty list when no change sets exist yet", async () => {
    const result = await inspectChangeState({ repoPath });

    expect(result.ok).toBe(true);
    expect(result.changeSets).toEqual([]);
    expect(result.summaries).toEqual([]);
  });

  it("returns all active change sets and their claims", async () => {
    const a = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });
    await claimPaths({
      repoPath,
      id: a.changeSet!.id,
      paths: ["src/auth.ts"],
    });

    const b = await beginChange({
      repoPath,
      actor: "agent-b",
      intent: "Fix a bug in billing",
    });
    await claimPaths({
      repoPath,
      id: b.changeSet!.id,
      paths: ["src/billing/"],
    });

    const result = await inspectChangeState({ repoPath });

    expect(result.ok).toBe(true);
    expect(result.changeSets).toHaveLength(2);

    const found = result.changeSets.find((c) => c.id === a.changeSet!.id);
    expect(found?.actor).toBe("agent-a");
    expect(found?.intent).toBe("Refactor the auth module");
    expect(found?.claims).toEqual([
      { path: "src/auth.ts", scope: "file", claimedAt: expect.any(String) },
    ]);

    const foundB = result.changeSets.find((c) => c.id === b.changeSet!.id);
    expect(foundB?.claims).toEqual([
      { path: "src/billing", scope: "directory", claimedAt: expect.any(String) },
    ]);
  });

  it("returns overlap records naming both change sets and the exact overlapping scope", async () => {
    const a = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor auth",
    });
    await claimPaths({ repoPath, id: a.changeSet!.id, paths: ["src/auth/"] });

    const b = await beginChange({
      repoPath,
      actor: "agent-b",
      intent: "Fix a bug in auth",
    });
    await claimPaths({
      repoPath,
      id: b.changeSet!.id,
      paths: ["src/auth/login.ts"],
    });

    const result = await inspectChangeState({ repoPath });

    expect(result.overlaps).toEqual([
      {
        changeSetAId: a.changeSet!.id,
        changeSetAActor: "agent-a",
        changeSetAPath: "src/auth",
        changeSetAScope: "directory",
        changeSetBId: b.changeSet!.id,
        changeSetBActor: "agent-b",
        changeSetBPath: "src/auth/login.ts",
        changeSetBScope: "file",
        overlapPath: "src/auth/login.ts",
        overlapScope: "file",
      },
    ]);
  });

  it("returns no overlap records when no claims intersect, independent of selection", async () => {
    const a = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor auth",
    });
    await claimPaths({ repoPath, id: a.changeSet!.id, paths: ["src/a.ts"] });

    const b = await beginChange({
      repoPath,
      actor: "agent-b",
      intent: "Fix billing",
    });
    await claimPaths({ repoPath, id: b.changeSet!.id, paths: ["src/b.ts"] });

    const result = await inspectChangeState({ repoPath });

    expect(result.overlaps).toEqual([]);
  });

  it("returns one structured reviewer summary with intent, claims, checkpoint history, evidence, dependencies, and conflicts", async () => {
    const dependency = await beginChange({
      repoPath,
      actor: "agent-foundation",
      intent: "Prepare the auth foundation",
    });
    const reviewed = await beginChange({
      repoPath,
      actor: "agent-review",
      intent: "Ship the reviewed auth change",
    });
    const reviewedId = reviewed.changeSet!.id;

    await claimPaths({ repoPath, id: dependency.changeSet!.id, paths: ["src/auth/"] });
    await claimPaths({ repoPath, id: reviewedId, paths: ["src/auth/login.ts"] });
    const checkpoint = await checkpointChange({
      repoPath,
      id: reviewedId,
      summary: "Implemented the login flow",
    });
    await attachEvidence({
      repoPath,
      id: reviewedId,
      checkpointId: checkpoint.checkpoint!.id,
      type: "test",
      label: "auth tests",
      outcome: "passed",
      method: "npm test -- auth",
      output: "12 passed",
    });

    const stored = await loadChangeSets(repoPath);
    stored.find((changeSet) => changeSet.id === reviewedId)!.dependencies = [
      dependency.changeSet!.id,
    ];
    await saveChangeSets(repoPath, stored);

    const result = await inspectChangeState({ repoPath });
    const summary = result.summaries.find((item) => item.id === reviewedId)!;

    expect(summary.intent).toBe("Ship the reviewed auth change");
    expect(summary.claims).toEqual([
      expect.objectContaining({ path: "src/auth/login.ts", scope: "file" }),
    ]);
    expect(summary.checkpointHistory).toEqual([
      expect.objectContaining({
        id: checkpoint.checkpoint!.id,
        summary: "Implemented the login flow",
      }),
    ]);
    expect(summary.evidence).toEqual([
      expect.objectContaining({
        label: "auth tests",
        outcome: "passed",
        freshness: "passing-current",
      }),
    ]);
    expect(summary.dependencies).toEqual([dependency.changeSet!.id]);
    expect(summary.conflicts).toEqual([
      expect.objectContaining({
        overlapPath: "src/auth/login.ts",
        overlapScope: "file",
      }),
    ]);

    const terminal = formatChangeState(result);
    expect(terminal).toContain("Intent: Ship the reviewed auth change");
    expect(terminal).toContain("Implemented the login flow");
    expect(terminal).toContain("[passing-current] test/auth tests: passed");
    expect(terminal).toContain(`Dependencies:\n    - ${dependency.changeSet!.id}`);
    expect(terminal).toContain("Conflicts:");
    expect(terminal).toContain("overlap: src/auth/login.ts [file]");

    const coordinated = await coordinationService.inspect(repoPath, reviewedId);
    expect(coordinated.selectedChangeId).toBe(reviewedId);
    expect(coordinated.selectedChange?.latestCheckpoint?.id).toBe(
      checkpoint.checkpoint!.id,
    );
    expect(coordinated.selectedChange?.evidence[0].freshness).toBe(
      "passing-current",
    );
    expect(coordinated.selectedChange?.submission.eligible).toBe(true);
    expect(coordinated.selectedChange?.submission.conditions).toEqual([
      expect.objectContaining({
        severity: "advisory",
        code: "unresolved-overlap",
      }),
    ]);
  });

  it("fails with a clear error when the path does not exist", async () => {
    const result = await inspectChangeState({
      repoPath: join(workDir, "does-not-exist"),
    });

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/does not exist/);
  });
});

describe("formatChangeState", () => {
  let workDir: string;
  let repoPath: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "cscs-format-change-state-test-"));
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

  it("renders a human-readable message when there are no active change sets", async () => {
    const result = await inspectChangeState({ repoPath });
    expect(formatChangeState(result)).toBe("No active change sets.");
  });

  it("renders each change set's actor, intent, and claims", async () => {
    const begun = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });
    await claimPaths({
      repoPath,
      id: begun.changeSet!.id,
      paths: ["src/auth.ts"],
    });

    const result = await inspectChangeState({ repoPath });
    const text = formatChangeState(result);

    expect(text).toContain(begun.changeSet!.id);
    expect(text).toContain("agent-a");
    expect(text).toContain("Refactor the auth module");
    expect(text).toContain("src/auth.ts [file]");
  });

  it("renders the error when the underlying result is not ok", () => {
    const text = formatChangeState({
      ok: false,
      repoPath: "/nonexistent",
      changeSets: [],
      overlaps: [],
      summaries: [],
      errors: ["Path does not exist: /nonexistent"],
    });
    expect(text).toBe("Error: Path does not exist: /nonexistent");
  });

  it("renders overlap records with both change sets and the overlapping scope", async () => {
    const a = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor auth",
    });
    await claimPaths({ repoPath, id: a.changeSet!.id, paths: ["src/auth/"] });

    const b = await beginChange({
      repoPath,
      actor: "agent-b",
      intent: "Fix a bug in auth",
    });
    await claimPaths({
      repoPath,
      id: b.changeSet!.id,
      paths: ["src/auth/login.ts"],
    });

    const result = await inspectChangeState({ repoPath });
    const text = formatChangeState(result);

    expect(text).toContain(a.changeSet!.id);
    expect(text).toContain(b.changeSet!.id);
    expect(text).toContain("src/auth/login.ts [file]");
  });

  it("renders a plain message when there are no overlaps", async () => {
    const begun = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });
    await claimPaths({
      repoPath,
      id: begun.changeSet!.id,
      paths: ["src/auth.ts"],
    });

    const result = await inspectChangeState({ repoPath });
    const text = formatChangeState(result);
    expect(text).toContain("Overlaps: none");
    expect(text).toContain("Dependencies: none");
    expect(text).toContain("Conflicts: none");
  });

  it("renders 'Checkpoints: none' for a change set with no checkpoints", async () => {
    await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });

    const result = await inspectChangeState({ repoPath });
    const text = formatChangeState(result);
    expect(text).toContain("Checkpoints: none");
  });

  it("renders the checkpoint timeline in chronological (capture) order with timestamps and summaries", async () => {
    const begun = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });
    const id = begun.changeSet!.id;

    const first = await checkpointChange({
      repoPath,
      id,
      summary: "Extracted the token validator",
    });
    const second = await checkpointChange({
      repoPath,
      id,
      summary: "Wired the validator into the login flow",
    });

    const result = await inspectChangeState({ repoPath });
    const text = formatChangeState(result);

    expect(text).toContain("Checkpoints:");
    expect(text).toContain(
      `${first.checkpoint!.createdAt} [${first.checkpoint!.id}] Extracted the token validator`,
    );
    expect(text).toContain(
      `${second.checkpoint!.createdAt} [${second.checkpoint!.id}] Wired the validator into the login flow`,
    );
    expect(text.indexOf(first.checkpoint!.id)).toBeLessThan(
      text.indexOf(second.checkpoint!.id),
    );
  });

  it("renders 'Evidence: none' for a change set with no evidence", async () => {
    await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });

    const result = await inspectChangeState({ repoPath });
    const text = formatChangeState(result);
    expect(text).toContain("Evidence: none");
  });

  it("distinguishes passing-current, failed, and stale evidence", async () => {
    const begun = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });
    const id = begun.changeSet!.id;

    const first = await checkpointChange({
      repoPath,
      id,
      summary: "First pass",
    });
    await attachEvidence({
      repoPath,
      id,
      checkpointId: first.checkpoint!.id,
      type: "test",
      label: "unit tests (stale)",
      outcome: "passed",
      method: "npm test",
    });

    const second = await checkpointChange({
      repoPath,
      id,
      summary: "Second pass",
    });
    await attachEvidence({
      repoPath,
      id,
      checkpointId: second.checkpoint!.id,
      type: "lint",
      label: "eslint",
      outcome: "failed",
      method: "npm run lint",
    });
    await attachEvidence({
      repoPath,
      id,
      checkpointId: second.checkpoint!.id,
      type: "test",
      label: "unit tests (current)",
      outcome: "passed",
      method: "npm test",
    });

    const result = await inspectChangeState({ repoPath });
    const text = formatChangeState(result);

    expect(text).toContain("[stale] test/unit tests (stale): passed");
    expect(text).toContain("[failed] lint/eslint: failed");
    expect(text).toContain("[passing-current] test/unit tests (current): passed");
  });
});
