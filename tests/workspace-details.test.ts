import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { beginChange } from "../src/commands/begin-change.js";
import { getWorkspaceDetails } from "../src/commands/workspace-details.js";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd });
  return stdout;
}

describe("getWorkspaceDetails", () => {
  let workDir: string;
  let repoPath: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "cscs-workspace-details-test-"));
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

  it("returns structured workspace details including live current change/commit ids", async () => {
    const begun = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });
    expect(begun.ok).toBe(true);

    const result = await getWorkspaceDetails({
      repoPath,
      id: begun.changeSet!.id,
    });

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.workspace).toEqual({
      name: begun.changeSet!.workspace.name,
      path: begun.changeSet!.workspace.path,
      baseRevision: begun.changeSet!.workspace.baseRevision,
      currentChangeId: expect.stringMatching(/^[a-z]+$/),
      currentCommitId: expect.stringMatching(/^[0-9a-f]+$/),
    });
  });

  it("reflects a new working-copy commit after a change in that workspace", async () => {
    const begun = await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });

    const before = await getWorkspaceDetails({
      repoPath,
      id: begun.changeSet!.id,
    });

    await writeFile(
      join(begun.changeSet!.workspace.path, "new-file.txt"),
      "content\n",
    );
    await execFileAsync("jj", ["commit", "-m", "add new file"], {
      cwd: begun.changeSet!.workspace.path,
    });

    const after = await getWorkspaceDetails({
      repoPath,
      id: begun.changeSet!.id,
    });

    expect(after.ok).toBe(true);
    expect(after.workspace!.currentCommitId).not.toBe(
      before.workspace!.currentCommitId,
    );
  });

  it("returns a clear error with known ids when the change set does not exist", async () => {
    await beginChange({
      repoPath,
      actor: "agent-a",
      intent: "Refactor the auth module",
    });

    const result = await getWorkspaceDetails({
      repoPath,
      id: "nonexistent-id",
    });

    expect(result.ok).toBe(false);
    expect(result.workspace).toBeUndefined();
    expect(result.errors[0]).toMatch(/No change set found/);
  });

  it("fails when the path does not exist", async () => {
    const result = await getWorkspaceDetails({
      repoPath: join(workDir, "does-not-exist"),
      id: "some-id",
    });

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/does not exist/);
  });
});
