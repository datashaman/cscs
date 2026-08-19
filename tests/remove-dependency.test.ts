import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { addDependencyCommand } from "../src/commands/add-dependency.js";
import { removeDependencyCommand } from "../src/commands/remove-dependency.js";
import { beginChange } from "../src/commands/begin-change.js";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd });
  return stdout;
}

describe("removeDependencyCommand", () => {
  let workDir: string;
  let repoPath: string;
  let stuckId: string;
  let fixId: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "cscs-remove-dependency-test-"));
    repoPath = join(workDir, "repo");
    await execFileAsync("git", ["init", repoPath]);
    await git(repoPath, ["config", "user.email", "test@example.com"]);
    await git(repoPath, ["config", "user.name", "Test"]);
    await writeFile(join(repoPath, "README.md"), "hello\n");
    await git(repoPath, ["add", "README.md"]);
    await git(repoPath, ["commit", "-m", "initial commit"]);
    await execFileAsync("jj", ["git", "init", "--colocate", repoPath]);

    const stuck = await beginChange({
      repoPath,
      actor: "noob-agent",
      intent: "Add checkout flow",
    });
    stuckId = stuck.changeSet!.id;

    const fix = await beginChange({
      repoPath,
      actor: "expert",
      intent: "Unblock the checkout flow's payment bug",
    });
    fixId = fix.changeSet!.id;

    await addDependencyCommand({ repoPath, id: fixId, dependsOn: stuckId });
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("removes a previously declared dependency", async () => {
    const result = await removeDependencyCommand({
      repoPath,
      id: fixId,
      dependsOn: stuckId,
    });

    expect(result.ok).toBe(true);
    expect(result.changeSet!.dependencies).toEqual([]);
  });

  it("allows re-adding a dependency after it was removed", async () => {
    await removeDependencyCommand({ repoPath, id: fixId, dependsOn: stuckId });
    const result = await addDependencyCommand({
      repoPath,
      id: fixId,
      dependsOn: stuckId,
    });

    expect(result.ok).toBe(true);
    expect(result.changeSet!.dependencies).toEqual([stuckId]);
  });

  it("rejects removing a dependency that was never declared", async () => {
    const result = await removeDependencyCommand({
      repoPath,
      id: stuckId,
      dependsOn: fixId,
    });

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("does not depend on");
  });

  it("rejects an unknown id", async () => {
    const result = await removeDependencyCommand({
      repoPath,
      id: "does-not-exist",
      dependsOn: stuckId,
    });

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("No change set found with id does-not-exist");
  });
});
