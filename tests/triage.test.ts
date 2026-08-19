import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { beginChange } from "../src/commands/begin-change.js";
import { checkpointChange } from "../src/commands/checkpoint-change.js";
import { attachEvidence } from "../src/commands/attach-evidence.js";
import { addRepoToRegistry } from "../src/registry.js";
import { triageQueue } from "../src/commands/triage.js";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd });
  return stdout;
}

async function initRepo(repoPath: string): Promise<void> {
  await execFileAsync("git", ["init", repoPath]);
  await git(repoPath, ["config", "user.email", "test@example.com"]);
  await git(repoPath, ["config", "user.name", "Test"]);
  await writeFile(join(repoPath, "README.md"), "hello\n");
  await git(repoPath, ["add", "README.md"]);
  await git(repoPath, ["commit", "-m", "initial commit"]);
  await execFileAsync("jj", ["git", "init", "--colocate", repoPath]);
}

describe("triageQueue", () => {
  let workDir: string;
  let registryPath: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "cscs-triage-test-"));
    registryPath = join(workDir, "registry.json");
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("aggregates change sets across tracked repos, blocking ones first", async () => {
    const repoA = join(workDir, "petal-and-wick");
    const repoB = join(workDir, "tutoring-app");
    await initRepo(repoA);
    await initRepo(repoB);
    await addRepoToRegistry(repoA, registryPath);
    await addRepoToRegistry(repoB, registryPath);

    // repoA: a stuck change with no evidence — blocking.
    const stuck = await beginChange({
      repoPath: repoA,
      actor: "noob-agent",
      intent: "Add checkout flow",
    });
    await checkpointChange({
      repoPath: repoA,
      id: stuck.changeSet!.id,
      summary: "First pass at checkout",
    });

    // repoB: a clean, submission-eligible change.
    const clean = await beginChange({
      repoPath: repoB,
      actor: "noob-agent",
      intent: "Add tutor search page",
    });
    const checkpoint = await checkpointChange({
      repoPath: repoB,
      id: clean.changeSet!.id,
      summary: "Add search page",
    });
    await attachEvidence({
      repoPath: repoB,
      id: clean.changeSet!.id,
      checkpointId: checkpoint.checkpoint!.id,
      type: "test",
      label: "search tests",
      outcome: "passed",
      method: "npm test",
    });

    const result = await triageQueue({ registryPath });

    expect(result.ok).toBe(true);
    expect(result.entries).toHaveLength(2);
    expect(result.entries[0].id).toBe(stuck.changeSet!.id);
    expect(result.entries[0].repoPath).toBe(repoA);
    expect(result.entries[0].submission.eligible).toBe(false);
    expect(result.entries[1].id).toBe(clean.changeSet!.id);
    expect(result.entries[1].repoPath).toBe(repoB);
    expect(result.entries[1].submission.eligible).toBe(true);
  });

  it("reports untracked/unreachable repos without failing the whole queue", async () => {
    await addRepoToRegistry(join(workDir, "does-not-exist"), registryPath);

    const result = await triageQueue({ registryPath });

    expect(result.ok).toBe(true);
    expect(result.entries).toEqual([]);
    expect(result.unreachableRepos).toEqual([join(workDir, "does-not-exist")]);
  });

  it("returns an empty queue when nothing is tracked", async () => {
    const result = await triageQueue({ registryPath });

    expect(result).toEqual({ ok: true, entries: [], unreachableRepos: [], errors: [] });
  });
});
