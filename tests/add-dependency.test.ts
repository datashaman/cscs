import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { addDependencyCommand } from "../src/commands/add-dependency.js";
import { beginChange } from "../src/commands/begin-change.js";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd });
  return stdout;
}

describe("addDependencyCommand", () => {
  let workDir: string;
  let repoPath: string;
  let stuckId: string;
  let fixId: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "cscs-add-dependency-test-"));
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
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("declares and persists a dependency between two change sets", async () => {
    const result = await addDependencyCommand({
      repoPath,
      id: fixId,
      dependsOn: stuckId,
    });

    expect(result.ok).toBe(true);
    expect(result.changeSet!.dependencies).toEqual([stuckId]);
  });

  it("rejects a change set depending on itself", async () => {
    const result = await addDependencyCommand({
      repoPath,
      id: fixId,
      dependsOn: fixId,
    });

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("cannot depend on itself");
  });

  it("rejects an unknown id", async () => {
    const result = await addDependencyCommand({
      repoPath,
      id: "does-not-exist",
      dependsOn: stuckId,
    });

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("No change set found with id does-not-exist");
  });

  it("rejects an unknown dependsOn id", async () => {
    const result = await addDependencyCommand({
      repoPath,
      id: fixId,
      dependsOn: "does-not-exist",
    });

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("No change set found with id does-not-exist");
  });

  it("rejects declaring the same dependency twice", async () => {
    await addDependencyCommand({ repoPath, id: fixId, dependsOn: stuckId });
    const result = await addDependencyCommand({
      repoPath,
      id: fixId,
      dependsOn: stuckId,
    });

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("already depends on");
  });
});
