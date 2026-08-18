import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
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
