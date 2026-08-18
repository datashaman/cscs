import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { beginChange } from "../src/commands/begin-change.js";
import { loadChangeSets } from "../src/store.js";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd });
  return stdout;
}

describe("beginChange", () => {
  let workDir: string;
  let repoPath: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "cscs-begin-change-test-"));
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

  it("begins a change set with an actor and an intent", async () => {
    const result = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.changeSet).toBeDefined();
    expect(result.changeSet?.actor).toBe("agent-a");
    expect(result.changeSet?.intent).toBe("Refactor the auth module");
    expect(result.changeSet?.id).toBeTruthy();
    expect(() => new Date(result.changeSet!.createdAt).toISOString()).not.toThrow();
  });

  it("creates an isolated Jujutsu workspace for the change set", async () => {
    const result = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });

    expect(result.ok).toBe(true);
    expect(result.changeSet?.workspace.name).toBe(result.changeSet?.id);
    expect(result.changeSet?.workspace.path).toBe(
      join(repoPath, ".cscs", "workspaces", result.changeSet!.id),
    );

    const workspaceStat = await stat(result.changeSet!.workspace.path);
    expect(workspaceStat.isDirectory()).toBe(true);

    const { stdout } = await execFileAsync("jj", ["workspace", "list"], {
      cwd: repoPath,
    });
    expect(stdout).toContain(`${result.changeSet!.id}:`);
  });

  it("creates the workspace from an explicit base revision", async () => {
    const { stdout: rootChangeId } = await execFileAsync(
      "jj",
      ["log", "--no-graph", "-r", "root()", "-T", "change_id"],
      { cwd: repoPath },
    );

    const result = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
      baseRevision: rootChangeId.trim(),
    });

    expect(result.ok).toBe(true);
    expect(result.changeSet?.workspace.baseRevision).toBe(rootChangeId.trim());

    const { stdout: parentChangeId } = await execFileAsync(
      "jj",
      ["log", "--no-graph", "-r", "@-", "-T", "change_id"],
      { cwd: result.changeSet!.workspace.path },
    );
    expect(parentChangeId.trim()).toBe(rootChangeId.trim());
  });

  it("keeps concurrent workspaces isolated from one another", async () => {
    const first = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "First change",
    });
    const second = await beginChange({
      repoPath,
      actor: "agent-b",
      intent: "Second change",
    });

    expect(first.changeSet?.workspace.path).not.toBe(
      second.changeSet?.workspace.path,
    );

    await writeFile(
      join(first.changeSet!.workspace.path, "agent-a-only.txt"),
      "from agent a\n",
    );

    const secondFiles = await execFileAsync(
      "git",
      ["status", "--porcelain"],
      { cwd: second.changeSet!.workspace.path },
    );
    expect(secondFiles.stdout).not.toContain("agent-a-only.txt");
  });

  it("produces a recoverable error and leaves no orphaned workspace when the base revision is invalid", async () => {
    const result = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
      baseRevision: "nonexistent-revision-xyz",
    });

    expect(result.ok).toBe(false);
    expect(result.changeSet).toBeUndefined();
    expect(result.errors[0]).toMatch(/workspace/i);

    const changeSets = await loadChangeSets(repoPath);
    expect(changeSets).toHaveLength(0);

    const { stdout } = await execFileAsync("jj", ["workspace", "list"], {
      cwd: repoPath,
    });
    expect(stdout).not.toContain("nonexistent");
  });

  it("persists the change set so it can be reloaded", async () => {
    const result = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });

    const changeSets = await loadChangeSets(repoPath);
    expect(changeSets).toHaveLength(1);
    expect(changeSets[0]).toEqual(result.changeSet);
  });

  it("assigns unique, stable ids across multiple change sets", async () => {
    const first = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "First change",
    });
    const second = await beginChange({
      repoPath,
      actor: "agent-b",
      intent: "Second change",
    });

    expect(first.changeSet?.id).not.toBe(second.changeSet?.id);

    const changeSets = await loadChangeSets(repoPath);
    expect(changeSets).toHaveLength(2);
    expect(changeSets.map((c) => c.id)).toEqual([
      first.changeSet?.id,
      second.changeSet?.id,
    ]);
  });

  it("rejects an empty intent with a clear error", async () => {
    const result = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "   ",
    });

    expect(result.ok).toBe(false);
    expect(result.changeSet).toBeUndefined();
    expect(result.errors.some((e) => /intent/i.test(e))).toBe(true);

    const changeSets = await loadChangeSets(repoPath);
    expect(changeSets).toHaveLength(0);
  });

  it("rejects a missing actor with a clear error", async () => {
    const result = await beginChange({
      repoPath,
      actor: "",
      intent: "Refactor the auth module",
    });

    expect(result.ok).toBe(false);
    expect(result.changeSet).toBeUndefined();
    expect(result.errors.some((e) => /actor/i.test(e))).toBe(true);
  });

  it("fails when the path does not exist", async () => {
    const missingPath = join(workDir, "does-not-exist");

    const result = await beginChange({
      repoPath: missingPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/does not exist/);
  });
});
