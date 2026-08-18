import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { beginChange } from "../src/commands/begin-change.js";
import { showChange } from "../src/commands/show-change.js";
import { addChangeSet, getChangeSetById } from "../src/store.js";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd });
  return stdout;
}

describe("showChange / stable change-set ids", () => {
  let workDir: string;
  let repoPath: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "cscs-show-change-test-"));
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

  it("looks up a change set by the id returned at creation", async () => {
    const created = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });
    expect(created.ok).toBe(true);

    const result = await showChange({ repoPath, id: created.changeSet!.id });

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.changeSet).toEqual(created.changeSet);
  });

  it("returns a clear error and known ids when the id is not found", async () => {
    const created = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });

    const result = await showChange({ repoPath, id: "does-not-exist" });

    expect(result.ok).toBe(false);
    expect(result.changeSet).toBeUndefined();
    expect(result.errors[0]).toContain("does-not-exist");
    expect(result.errors[0]).toContain(created.changeSet!.id);
  });

  it("rejects an empty id with a clear error", async () => {
    const result = await showChange({ repoPath, id: "  " });

    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => /id is required/i.test(e))).toBe(true);
  });

  it("fails when the path does not exist", async () => {
    const missingPath = join(workDir, "does-not-exist");

    const result = await showChange({ repoPath: missingPath, id: "some-id" });

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/does not exist/);
  });

  it("rejects adding a change set whose id already exists", async () => {
    const created = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "First change",
    });

    await expect(
      addChangeSet(repoPath, {
        id: created.changeSet!.id,
        actor: "agent-b",
        intent: "Duplicate id change",
        createdAt: new Date().toISOString(),
        workspace: { name: "duplicate", path: "/tmp/duplicate" },
        claims: [],
        checkpoints: [],
      }),
    ).rejects.toThrow(/already exists/);
  });

  it("supports direct lookup via getChangeSetById", async () => {
    const created = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });

    const found = await getChangeSetById(repoPath, created.changeSet!.id);
    expect(found).toEqual(created.changeSet);

    const missing = await getChangeSetById(repoPath, "nope");
    expect(missing).toBeUndefined();
  });
});
