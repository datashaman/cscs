import { describe, expect, it, vi } from "vitest";

import {
  exportGitReference,
  type JujutsuCommandRunner,
} from "../src/jujutsu.js";

describe("exportGitReference", () => {
  it("selects bookmark syntax for Jujutsu 0.22 and newer", async () => {
    const runner = vi.fn<JujutsuCommandRunner>(async (_command, args) => ({
      stdout: args[0] === "--version" ? "jj 0.44.0\n" : "",
    }));

    const result = await exportGitReference(
      "/repo",
      "change-123",
      "change-id",
      runner,
    );

    expect(result).toEqual({
      ref: "refs/heads/cscs/changes/change-123",
    });
    expect(runner).toHaveBeenNthCalledWith(
      2,
      "jj",
      [
        "bookmark",
        "set",
        "cscs/changes/change-123",
        "--revision",
        "change-id",
        "--allow-backwards",
      ],
      { cwd: "/repo" },
    );
    expect(runner).toHaveBeenNthCalledWith(3, "jj", ["git", "export"], {
      cwd: "/repo",
    });
  });

  it("selects legacy branch syntax for Jujutsu older than 0.22", async () => {
    const runner = vi.fn<JujutsuCommandRunner>(async (_command, args) => ({
      stdout: args[0] === "--version" ? "jj 0.21.0\n" : "",
    }));

    await exportGitReference("/repo", "change-123", "change-id", runner);

    expect(runner.mock.calls[1][1][0]).toBe("branch");
  });

  it("fails safely when the installed version cannot be parsed", async () => {
    const runner = vi.fn<JujutsuCommandRunner>(async () => ({
      stdout: "unknown development build",
    }));

    const result = await exportGitReference(
      "/repo",
      "change-123",
      "change-id",
      runner,
    );

    expect(result.error).toMatch(/determine the installed Jujutsu version/i);
    expect(runner).toHaveBeenCalledTimes(1);
  });

  it("reports a repository-adapter error when Jujutsu export fails", async () => {
    const runner = vi.fn<JujutsuCommandRunner>(async (_command, args) => {
      if (args[0] === "--version") {
        return { stdout: "jj 0.44.0\n" };
      }
      throw new Error("simulated command failure");
    });

    const result = await exportGitReference(
      "/repo",
      "change-123",
      "change-id",
      runner,
    );

    expect(result.error).toMatch(/failed to export change set change-123/i);
    expect(result.ref).toBeUndefined();
  });
});
