import { execFile } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import type { ClaimOverlap, OverlapRecord } from "./claims.js";
import { initRepo } from "./commands/init.js";
import type { SubmitChangeResult } from "./commands/submit-change.js";
import {
  coordinationService,
  type CoordinationState,
} from "./coordination-service.js";

const execFileAsync = promisify(execFile);

const AGENT_A_INTENT = "Add passwordless authentication.";
const AGENT_B_INTENT = "Refresh the session UI.";

export interface TwoAgentDemoResult {
  agentAChangeSetId: string;
  agentBChangeSetId: string;
  overlap: ClaimOverlap;
  rejectedSubmission: SubmitChangeResult;
  successfulSubmission: SubmitChangeResult;
  finalState: CoordinationState;
}

export interface TwoAgentDemoOptions {
  output?: (line: string) => void;
}

function requireResult<T>(
  label: string,
  result: { ok: boolean; errors: string[] },
  value: T | undefined,
): T {
  if (!result.ok || value === undefined) {
    throw new Error(`${label} failed: ${result.errors.join(" ") || "missing result"}`);
  }
  return value;
}

export function assertExpectedOverlap(
  overlaps: ClaimOverlap[] | undefined,
  agentAChangeSetId: string,
): ClaimOverlap {
  const overlap = overlaps?.find(
    (item) =>
      item.otherChangeSetId === agentAChangeSetId &&
      item.claimedPath === "src/auth/session.ts" &&
      item.otherPath === "src/auth",
  );
  if (!overlap) {
    throw new Error(
      "Demo assertion failed: Agent B's authentication-file claim did not overlap Agent A's authentication-directory claim.",
    );
  }
  return overlap;
}

function assertRepositoryOverlap(
  overlaps: OverlapRecord[],
  agentAChangeSetId: string,
  agentBChangeSetId: string,
): void {
  const found = overlaps.some(
    (item) =>
      item.changeSetAId === agentAChangeSetId &&
      item.changeSetBId === agentBChangeSetId &&
      item.overlapPath === "src/auth/session.ts",
  );
  if (!found) {
    throw new Error(
      "Demo assertion failed: the final repository state did not retain the expected Agent A/Agent B overlap.",
    );
  }
}

function assertMissingEvidenceRejection(result: SubmitChangeResult): void {
  const missingEvidence = result.conditions.find(
    (condition) =>
      condition.severity === "blocking" &&
      condition.code === "no-passing-evidence",
  );
  if (
    result.ok ||
    !missingEvidence ||
    !result.errors.includes(missingEvidence.message)
  ) {
    throw new Error(
      "Demo assertion failed: the evidence-free submission was not rejected for missing passing evidence.",
    );
  }
}

function assertSuccessfulResubmission(result: SubmitChangeResult): void {
  const hasBlockingCondition = result.conditions.some(
    (condition) => condition.severity === "blocking",
  );
  if (!result.ok || !result.exportedRef || hasBlockingCondition) {
    throw new Error(
      "Demo assertion failed: submission did not succeed after passing evidence was attached.",
    );
  }
}

async function createDemoRepository(repoPath: string): Promise<void> {
  await execFileAsync("git", ["init", "--initial-branch=main", repoPath]);
  await execFileAsync("git", ["config", "user.email", "demo@example.com"], {
    cwd: repoPath,
  });
  await execFileAsync("git", ["config", "user.name", "CSCS Demo"], {
    cwd: repoPath,
  });
  await mkdir(join(repoPath, "src", "auth"), { recursive: true });
  await mkdir(join(repoPath, "src", "ui"), { recursive: true });
  await writeFile(join(repoPath, ".gitignore"), ".cscs/\n", "utf8");
  await writeFile(
    join(repoPath, "src", "auth", "session.ts"),
    "export const authenticate = () => 'password';\n",
    "utf8",
  );
  await writeFile(
    join(repoPath, "src", "ui", "session.ts"),
    "export const sessionLabel = 'Session';\n",
    "utf8",
  );
  await execFileAsync("git", ["add", ".gitignore", "src"], { cwd: repoPath });
  await execFileAsync("git", ["commit", "-m", "Initial demo repository"], {
    cwd: repoPath,
  });
}

/** Runs the scripted two-agent scenario against a disposable real repository. */
export async function runTwoAgentDemo(
  options: TwoAgentDemoOptions = {},
): Promise<TwoAgentDemoResult> {
  const output = options.output ?? console.log;
  const demoRoot = await mkdtemp(join(tmpdir(), "cscs-two-agent-demo-"));
  const repoPath = join(demoRoot, "repo");

  try {
    output("CSCS deterministic two-agent demonstration");
    await createDemoRepository(repoPath);
    const initialized = await initRepo({ repoPath });
    requireResult("Repository initialization", initialized, initialized.stateDir);
    output("[1/10] Initialized a disposable Git/Jujutsu repository.");

    const begunA = await coordinationService.begin({
      repoPath,
      actor: "Agent A",
      intent: AGENT_A_INTENT,
    });
    const agentA = requireResult("Agent A begin", begunA, begunA.changeSet);
    output(`[2/10] Agent A began: ${AGENT_A_INTENT}`);

    const claimA = await coordinationService.claim({
      repoPath,
      id: agentA.id,
      paths: ["src/auth/"],
    });
    requireResult("Agent A claim", claimA, claimA.claimed);
    await writeFile(
      join(agentA.workspace.path, "src", "auth", "passwordless.ts"),
      "export const passwordless = true;\n",
      "utf8",
    );
    const checkpointAResult = await coordinationService.checkpoint({
      repoPath,
      id: agentA.id,
      summary: "Add passwordless authentication scaffold",
    });
    requireResult(
      "Agent A checkpoint",
      checkpointAResult,
      checkpointAResult.checkpoint,
    );
    output("[3/10] Agent A claimed src/auth/ and checkpointed its work.");

    const begunB = await coordinationService.begin({
      repoPath,
      actor: "Agent B",
      intent: AGENT_B_INTENT,
    });
    const agentB = requireResult("Agent B begin", begunB, begunB.changeSet);
    if (agentA.workspace.path === agentB.workspace.path) {
      throw new Error(
        "Demo assertion failed: Agents A and B did not receive isolated workspaces.",
      );
    }
    output(`[4/10] Agent B began in a separate workspace: ${AGENT_B_INTENT}`);

    const claimB = await coordinationService.claim({
      repoPath,
      id: agentB.id,
      paths: ["src/auth/session.ts", "src/ui/"],
    });
    requireResult("Agent B claim", claimB, claimB.claimed);
    const overlap = assertExpectedOverlap(claimB.overlaps, agentA.id);
    output(
      "[5/10] Agent B's independent src/ui/ claim succeeded alongside Agent A.",
    );
    output(
      "[6/10] OVERLAP DETECTED: src/auth/session.ts intersects Agent A's src/auth/ claim (advisory; claim permitted).",
    );

    await writeFile(
      join(agentB.workspace.path, "src", "ui", "session.ts"),
      "export const sessionLabel = 'Active session';\n",
      "utf8",
    );
    const checkpointBResult = await coordinationService.checkpoint({
      repoPath,
      id: agentB.id,
      summary: "Refresh the session UI",
    });
    const checkpointB = requireResult(
      "Agent B checkpoint",
      checkpointBResult,
      checkpointBResult.checkpoint,
    );

    const rejectedSubmission = await coordinationService.submit(
      repoPath,
      agentB.id,
    );
    assertMissingEvidenceRejection(rejectedSubmission);
    output(
      "[7/10] SUBMISSION REJECTED: Agent B has no passing evidence attached to the latest checkpoint.",
    );

    const evidenceResult = await coordinationService.attachEvidence({
      repoPath,
      id: agentB.id,
      checkpointId: checkpointB.id,
      type: "test",
      label: "Session UI tests",
      outcome: "passed",
      method: "npm test",
      output: "Session UI tests passed.",
    });
    requireResult(
      "Agent B evidence attachment",
      evidenceResult,
      evidenceResult.evidence,
    );
    output(
      "[8/10] Agent B attached passing test evidence to the latest checkpoint.",
    );

    const successfulSubmission = await coordinationService.submit(
      repoPath,
      agentB.id,
    );
    assertSuccessfulResubmission(successfulSubmission);
    output(
      "[9/10] RESUBMISSION APPROVED: the evidenced checkpoint was exported as a Git-compatible reference.",
    );

    const finalState = await coordinationService.inspect(repoPath);
    requireResult("Final state inspection", finalState, finalState.activeChanges);
    assertRepositoryOverlap(finalState.overlaps, agentA.id, agentB.id);
    output(
      "[10/10] Final state retained both active changes and their advisory overlap.",
    );
    output(
      "Demo passed: advisory overlap and blocked-then-remediated submission verified.",
    );

    return {
      agentAChangeSetId: agentA.id,
      agentBChangeSetId: agentB.id,
      overlap,
      rejectedSubmission,
      successfulSubmission,
      finalState,
    };
  } finally {
    await rm(demoRoot, { recursive: true, force: true });
  }
}
