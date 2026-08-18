import { describe, expect, it } from "vitest";

import { assertExpectedOverlap, runTwoAgentDemo } from "../src/demo.js";

describe("deterministic two-agent demonstration", () => {
  it("asserts overlap, blocked submission, and successful remediation", async () => {
    const lines: string[] = [];
    const result = await runTwoAgentDemo({ output: (line) => lines.push(line) });

    expect(result.finalState.activeChanges).toHaveLength(2);
    expect(result.overlap.claimedPath).toBe("src/auth/session.ts");
    expect(result.overlap.otherPath).toBe("src/auth");
    expect(result.rejectedSubmission.ok).toBe(false);
    expect(result.rejectedSubmission.conditions).toContainEqual(
      expect.objectContaining({
        severity: "blocking",
        code: "no-passing-evidence",
      }),
    );
    expect(result.rejectedSubmission.errors[0]).toContain(
      "has no evidence attached",
    );
    expect(result.successfulSubmission.ok).toBe(true);
    expect(result.successfulSubmission.exportedRef).toMatch(
      /^refs\/heads\/cscs\/changes\//,
    );
    expect(lines).toContain(
      "[6/10] OVERLAP DETECTED: src/auth/session.ts intersects Agent A's src/auth/ claim (advisory; claim permitted).",
    );
    expect(lines).toContain(
      "[7/10] SUBMISSION REJECTED: Agent B has no passing evidence attached to the latest checkpoint.",
    );
    expect(lines).toContain(
      "[9/10] RESUBMISSION APPROVED: the evidenced checkpoint was exported as a Git-compatible reference.",
    );
    expect(lines.at(-1)).toBe(
      "Demo passed: advisory overlap and blocked-then-remediated submission verified.",
    );
  });

  it("fails fast when the expected overlap is absent", () => {
    expect(() => assertExpectedOverlap([], "agent-a-id")).toThrow(
      /Demo assertion failed.*did not overlap/,
    );
  });
});
