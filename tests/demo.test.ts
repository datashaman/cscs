import { describe, expect, it } from "vitest";

import { assertExpectedOverlap, runTwoAgentDemo } from "../src/demo.js";

describe("deterministic two-agent demonstration", () => {
  it("runs the real scenario and asserts the expected overlap", async () => {
    const lines: string[] = [];
    const result = await runTwoAgentDemo({ output: (line) => lines.push(line) });

    expect(result.finalState.activeChanges).toHaveLength(2);
    expect(result.overlap.claimedPath).toBe("src/auth/session.ts");
    expect(result.overlap.otherPath).toBe("src/auth");
    expect(lines).toContain(
      "[6/7] OVERLAP DETECTED: src/auth/session.ts intersects Agent A's src/auth/ claim (advisory; claim permitted).",
    );
    expect(lines.at(-1)).toBe(
      "Demo passed: isolated parallel work and advisory overlap detection verified.",
    );
  });

  it("fails fast when the expected overlap is absent", () => {
    expect(() => assertExpectedOverlap([], "agent-a-id")).toThrow(
      /Demo assertion failed.*did not overlap/,
    );
  });
});
