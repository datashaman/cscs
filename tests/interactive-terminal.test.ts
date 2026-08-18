import { EventEmitter } from "node:events";

import { describe, expect, it, vi } from "vitest";

import type {
  CoordinatedChange,
  CoordinationService,
  CoordinationState,
} from "../src/coordination-service.js";
import {
  formatInteractiveState,
  runInteractiveTerminal,
  type TerminalInput,
} from "../src/interactive-terminal.js";

function change(id: string, intent: string): CoordinatedChange {
  return {
    id,
    actor: `actor-${id}`,
    intent,
    createdAt: "2026-08-18T08:00:00.000Z",
    workspace: { name: id, path: `/repo/.cscs/workspaces/${id}` },
    claims: [
      {
        path: `src/${id}.ts`,
        scope: "file",
        claimedAt: "2026-08-18T08:01:00.000Z",
      },
    ],
    checkpointHistory: [
      {
        id: `checkpoint-${id}`,
        changeId: `change-${id}`,
        commitId: `commit-${id}`,
        summary: `Checkpoint for ${id}`,
        createdAt: "2026-08-18T08:02:00.000Z",
      },
    ],
    latestCheckpoint: {
      id: `checkpoint-${id}`,
      changeId: `change-${id}`,
      commitId: `commit-${id}`,
      summary: `Checkpoint for ${id}`,
      createdAt: "2026-08-18T08:02:00.000Z",
    },
    evidence: [
      {
        id: `evidence-${id}`,
        checkpointId: `checkpoint-${id}`,
        type: "test",
        label: `tests-${id}`,
        outcome: "passed",
        method: "npm test",
        output: "passed",
        createdAt: "2026-08-18T08:03:00.000Z",
        freshness: "passing-current",
      },
    ],
    dependencies: [],
    conflicts: [],
    submission: { eligible: true, conditions: [] },
  };
}

function state(selectedId = "a"): CoordinationState {
  const activeChanges = [change("a", "Improve auth"), change("b", "Fix billing")];
  return {
    ok: true,
    repoPath: "/repo",
    selectedChangeId: selectedId,
    selectedChange: activeChanges.find((item) => item.id === selectedId),
    activeChanges,
    overlaps: [
      {
        changeSetAId: "a",
        changeSetAActor: "actor-a",
        changeSetAPath: "src/shared.ts",
        changeSetAScope: "file",
        changeSetBId: "b",
        changeSetBActor: "actor-b",
        changeSetBPath: "src/shared.ts",
        changeSetBScope: "file",
        overlapPath: "src/shared.ts",
        overlapScope: "file",
      },
    ],
    errors: [],
  };
}

describe("interactive terminal", () => {
  it("renders every required part of the coordination state", () => {
    const blocked = state();
    blocked.activeChanges[1].submission = {
      eligible: false,
      conditions: [
        {
          severity: "blocking",
          code: "no-passing-evidence",
          message: "Fresh passing evidence is required.",
        },
      ],
    };

    const text = formatInteractiveState(blocked);

    expect(text).toContain("Selected change: a (actor-a) — Improve auth");
    expect(text).toContain("a (actor-a)");
    expect(text).toContain("b (actor-b)");
    expect(text).toContain("Claims: src/a.ts [file]");
    expect(text).toContain("scope: src/shared.ts [file]");
    expect(text).toContain("Latest checkpoint: Checkpoint for a");
    expect(text).toContain("tests-a=passing-current (passed)");
    expect(text).toContain("Submission eligibility: ELIGIBLE");
    expect(text).toContain("Submission eligibility: BLOCKED");
    expect(text).toContain("[BLOCKING] Fresh passing evidence is required.");
    expect(text).toContain("Keyboard actions:");
  });

  it("clears and re-renders through only the coordination service after actions", async () => {
    const emitter = new EventEmitter();
    const input = Object.assign(emitter, {
      isTTY: true,
      setRawMode: vi.fn(),
      resume: vi.fn(),
    }) as unknown as TerminalInput;
    const writes: string[] = [];
    const service: Pick<CoordinationService, "inspect" | "submit"> = {
      inspect: vi.fn(async (_repoPath, selectedId) => state(selectedId ?? "a")),
      submit: vi.fn(async (repoPath, id) => ({
        ok: true,
        repoPath,
        id,
        overlaps: [],
        conditions: [],
        exportedRef: `refs/heads/cscs/changes/${id}`,
        errors: [],
      })),
    };

    const running = runInteractiveTerminal({
      repoPath: "/repo",
      service,
      input,
      output: { write: (chunk) => writes.push(chunk) },
    });
    await new Promise((resolve) => setImmediate(resolve));
    emitter.emit("data", "j");
    await new Promise((resolve) => setImmediate(resolve));
    emitter.emit("data", "r");
    await new Promise((resolve) => setImmediate(resolve));
    emitter.emit("data", "s");
    await new Promise((resolve) => setImmediate(resolve));
    emitter.emit("data", "q");
    await running;

    expect(service.inspect).toHaveBeenNthCalledWith(1, "/repo");
    expect(service.inspect).toHaveBeenNthCalledWith(2, "/repo", "b");
    expect(service.submit).toHaveBeenCalledWith("/repo", "b");
    expect(writes).toHaveLength(4);
    expect(writes.every((write) => write.startsWith("\u001b[2J\u001b[H"))).toBe(
      true,
    );
    expect(writes.at(-1)).toContain("Last action: submission approved");
    expect(input.setRawMode).toHaveBeenNthCalledWith(1, true);
    expect(input.setRawMode).toHaveBeenLastCalledWith(false);
  });
});
