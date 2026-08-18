import { describe, expect, it } from "vitest";

import { claimsOverlap, findClaimOverlaps } from "../src/claims.js";

describe("claimsOverlap", () => {
  it("treats identical paths as overlapping regardless of scope", () => {
    expect(
      claimsOverlap(
        { path: "src/index.ts", scope: "file" },
        { path: "src/index.ts", scope: "file" },
      ),
    ).toBe(true);
  });

  it("treats a file claim as overlapping an ancestor directory claim", () => {
    expect(
      claimsOverlap(
        { path: "src/utils/helpers.ts", scope: "file" },
        { path: "src/utils", scope: "directory" },
      ),
    ).toBe(true);
  });

  it("treats a directory claim as overlapping a nested file claim regardless of argument order", () => {
    expect(
      claimsOverlap(
        { path: "src/utils", scope: "directory" },
        { path: "src/utils/nested/helpers.ts", scope: "file" },
      ),
    ).toBe(true);
  });

  it("treats two directory claims as overlapping when one is nested in the other", () => {
    expect(
      claimsOverlap(
        { path: "src/utils", scope: "directory" },
        { path: "src/utils/nested", scope: "directory" },
      ),
    ).toBe(true);
  });

  it("does not treat sibling paths with a shared prefix as overlapping", () => {
    expect(
      claimsOverlap(
        { path: "src/utils", scope: "directory" },
        { path: "src/utilsz/file.ts", scope: "file" },
      ),
    ).toBe(false);
  });

  it("does not treat unrelated files as overlapping", () => {
    expect(
      claimsOverlap(
        { path: "src/a.ts", scope: "file" },
        { path: "src/b.ts", scope: "file" },
      ),
    ).toBe(false);
  });
});

describe("findClaimOverlaps", () => {
  it("returns an overlap record naming the other change set and the intersecting scope", () => {
    const overlaps = findClaimOverlaps(
      { path: "src/index.ts", scope: "file" },
      [
        {
          id: "cs-2",
          actor: "agent-b",
          claims: [{ path: "src/index.ts", scope: "file" }],
        },
      ],
    );

    expect(overlaps).toEqual([
      {
        claimedPath: "src/index.ts",
        claimedScope: "file",
        otherChangeSetId: "cs-2",
        otherActor: "agent-b",
        otherPath: "src/index.ts",
        otherScope: "file",
      },
    ]);
  });

  it("returns one record per intersecting claim across multiple other change sets", () => {
    const overlaps = findClaimOverlaps(
      { path: "src/utils", scope: "directory" },
      [
        {
          id: "cs-2",
          actor: "agent-b",
          claims: [{ path: "src/utils/helpers.ts", scope: "file" }],
        },
        {
          id: "cs-3",
          actor: "agent-c",
          claims: [{ path: "src/other.ts", scope: "file" }],
        },
      ],
    );

    expect(overlaps).toEqual([
      {
        claimedPath: "src/utils",
        claimedScope: "directory",
        otherChangeSetId: "cs-2",
        otherActor: "agent-b",
        otherPath: "src/utils/helpers.ts",
        otherScope: "file",
      },
    ]);
  });

  it("returns no overlaps when nothing intersects", () => {
    const overlaps = findClaimOverlaps(
      { path: "src/a.ts", scope: "file" },
      [{ id: "cs-2", actor: "agent-b", claims: [{ path: "src/b.ts", scope: "file" }] }],
    );

    expect(overlaps).toEqual([]);
  });
});
