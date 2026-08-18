import { describe, expect, it } from "vitest";

import { runPreflightChecks, type CommandRunner } from "../src/preflight.js";

describe("runPreflightChecks", () => {
  it("reports ok when node, git, and jujutsu are all available", async () => {
    const runner: CommandRunner = async (command) => ({
      stdout: `${command} version 1.0.0`,
    });

    const result = await runPreflightChecks(runner);

    expect(result.ok).toBe(true);
    expect(result.checks.map((c) => c.tool)).toEqual(["node", "git", "jujutsu"]);
    expect(result.checks.every((c) => c.ok)).toBe(true);
  });

  it("reports failure with setup guidance when a tool is missing", async () => {
    const runner: CommandRunner = async (command) => {
      if (command === "jj") {
        throw Object.assign(new Error("command not found"), { code: "ENOENT" });
      }
      return { stdout: `${command} version 1.0.0` };
    };

    const result = await runPreflightChecks(runner);

    expect(result.ok).toBe(false);
    const jjCheck = result.checks.find((c) => c.tool === "jujutsu");
    expect(jjCheck?.ok).toBe(false);
    expect(jjCheck?.guidance).toMatch(/jj was not found on PATH/);
    expect(jjCheck?.guidance).toMatch(/https:\/\/github\.com\/jj-vcs\/jj/);
  });

  it("reports failure with setup guidance when git is missing", async () => {
    const runner: CommandRunner = async (command) => {
      if (command === "git") {
        throw Object.assign(new Error("command not found"), { code: "ENOENT" });
      }
      return { stdout: `${command} version 1.0.0` };
    };

    const result = await runPreflightChecks(runner);

    expect(result.ok).toBe(false);
    const gitCheck = result.checks.find((c) => c.tool === "git");
    expect(gitCheck?.ok).toBe(false);
    expect(gitCheck?.guidance).toMatch(/git was not found on PATH/);
  });
});
