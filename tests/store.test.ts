import { describe, expect, it } from "vitest";

import {
  classifyEvidenceFreshness,
  getLatestCheckpoint,
  getPassingCurrentEvidence,
  isEvidenceStale,
  type ChangeSetRecord,
  type CheckpointRecord,
  type EvidenceRecord,
} from "../src/store.js";

function makeCheckpoint(overrides: Partial<CheckpointRecord>): CheckpointRecord {
  return {
    id: "checkpoint-1",
    changeId: "change-1",
    commitId: "commit-1",
    summary: "did some work",
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeEvidence(overrides: Partial<EvidenceRecord>): EvidenceRecord {
  return {
    id: "evidence-1",
    checkpointId: "checkpoint-1",
    type: "test",
    label: "unit tests",
    outcome: "passed",
    method: "npm test",
    output: "",
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeChangeSet(
  checkpoints: CheckpointRecord[],
  evidence: EvidenceRecord[] = [],
): ChangeSetRecord {
  return {
    id: "cs-1",
    actor: "agent-a",
    intent: "do the thing",
    createdAt: new Date().toISOString(),
    workspace: { name: "cs-1", path: "/tmp/cs-1" },
    claims: [],
    checkpoints,
    evidence,
    dependencies: [],
  };
}

describe("getLatestCheckpoint", () => {
  it("returns undefined when there are no checkpoints", () => {
    expect(getLatestCheckpoint(makeChangeSet([]))).toBeUndefined();
  });

  it("returns the last checkpoint in append order", () => {
    const first = makeCheckpoint({ id: "checkpoint-1" });
    const second = makeCheckpoint({ id: "checkpoint-2" });
    expect(getLatestCheckpoint(makeChangeSet([first, second]))).toBe(second);
  });
});

describe("isEvidenceStale", () => {
  it("is stale when there are no checkpoints at all", () => {
    const evidence = makeEvidence({ checkpointId: "checkpoint-1" });
    expect(isEvidenceStale(makeChangeSet([], [evidence]), evidence)).toBe(
      true,
    );
  });

  it("is not stale when attached to the latest checkpoint", () => {
    const checkpoint = makeCheckpoint({ id: "checkpoint-1" });
    const evidence = makeEvidence({ checkpointId: "checkpoint-1" });
    expect(
      isEvidenceStale(makeChangeSet([checkpoint], [evidence]), evidence),
    ).toBe(false);
  });

  it("becomes stale once a newer checkpoint is captured", () => {
    const first = makeCheckpoint({ id: "checkpoint-1" });
    const second = makeCheckpoint({ id: "checkpoint-2" });
    const evidence = makeEvidence({ checkpointId: "checkpoint-1" });
    expect(
      isEvidenceStale(makeChangeSet([first, second], [evidence]), evidence),
    ).toBe(true);
  });
});

describe("classifyEvidenceFreshness", () => {
  it("classifies passing evidence attached to the latest checkpoint as passing-current", () => {
    const checkpoint = makeCheckpoint({ id: "checkpoint-1" });
    const evidence = makeEvidence({
      checkpointId: "checkpoint-1",
      outcome: "passed",
    });
    expect(
      classifyEvidenceFreshness(makeChangeSet([checkpoint], [evidence]), evidence),
    ).toBe("passing-current");
  });

  it("classifies failed evidence attached to the latest checkpoint as failed", () => {
    const checkpoint = makeCheckpoint({ id: "checkpoint-1" });
    const evidence = makeEvidence({
      checkpointId: "checkpoint-1",
      outcome: "failed",
    });
    expect(
      classifyEvidenceFreshness(makeChangeSet([checkpoint], [evidence]), evidence),
    ).toBe("failed");
  });

  it("classifies evidence attached to a superseded checkpoint as stale, even if passing", () => {
    const first = makeCheckpoint({ id: "checkpoint-1" });
    const second = makeCheckpoint({ id: "checkpoint-2" });
    const evidence = makeEvidence({
      checkpointId: "checkpoint-1",
      outcome: "passed",
    });
    expect(
      classifyEvidenceFreshness(makeChangeSet([first, second], [evidence]), evidence),
    ).toBe("stale");
  });

  it("classifies stale over failed when both apply", () => {
    const first = makeCheckpoint({ id: "checkpoint-1" });
    const second = makeCheckpoint({ id: "checkpoint-2" });
    const evidence = makeEvidence({
      checkpointId: "checkpoint-1",
      outcome: "failed",
    });
    expect(
      classifyEvidenceFreshness(makeChangeSet([first, second], [evidence]), evidence),
    ).toBe("stale");
  });
});

describe("getPassingCurrentEvidence", () => {
  it("returns only evidence that is both passing and attached to the latest checkpoint", () => {
    const first = makeCheckpoint({ id: "checkpoint-1" });
    const second = makeCheckpoint({ id: "checkpoint-2" });
    const stalePass = makeEvidence({
      id: "evidence-stale",
      checkpointId: "checkpoint-1",
      outcome: "passed",
    });
    const currentFail = makeEvidence({
      id: "evidence-fail",
      checkpointId: "checkpoint-2",
      outcome: "failed",
    });
    const currentPass = makeEvidence({
      id: "evidence-pass",
      checkpointId: "checkpoint-2",
      outcome: "passed",
    });
    const changeSet = makeChangeSet(
      [first, second],
      [stalePass, currentFail, currentPass],
    );

    expect(getPassingCurrentEvidence(changeSet)).toEqual([currentPass]);
  });

  it("returns an empty array when there is no passing-current evidence", () => {
    const checkpoint = makeCheckpoint({ id: "checkpoint-1" });
    const evidence = makeEvidence({
      checkpointId: "checkpoint-1",
      outcome: "failed",
    });
    expect(
      getPassingCurrentEvidence(makeChangeSet([checkpoint], [evidence])),
    ).toEqual([]);
  });
});
