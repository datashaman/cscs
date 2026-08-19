import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import {
  coordinationService,
  type CoordinationState,
  type CoordinationService,
} from "./coordination-service.js";
import type { ChangeSetRecord } from "./store.js";
import { EVIDENCE_OUTCOMES, EVIDENCE_TYPES } from "./store.js";

const repoPath = z.string().trim().min(1).describe(
  "Absolute or relative path to the initialized local repository.",
);
const changeSetId = z.string().trim().min(1).describe(
  "Stable change-set ID returned by begin_change.",
);
const checkpointId = z.string().trim().min(1).describe(
  "Checkpoint ID returned by checkpoint_change.",
);

interface CommandResult {
  ok: boolean;
  repoPath: string;
  id?: string;
  changeSet?: ChangeSetRecord;
  errors: string[];
}

interface RecoveryGuidance {
  guidance: string;
  validChangeSetIds: string[];
  validCheckpointIds: string[];
}

function recoveryGuidance(
  state: CoordinationState | undefined,
  changeSetId?: string,
): RecoveryGuidance {
  const selected =
    state?.activeChanges.find((change) => change.id === changeSetId) ??
    state?.selectedChange;
  return {
    guidance:
      "Call inspect_change_state with the same repoPath to discover valid " +
      "change-set and checkpoint IDs, correct the reported error, then retry " +
      "the mutation.",
    validChangeSetIds: state?.activeChanges.map((change) => change.id) ?? [],
    validCheckpointIds:
      selected?.checkpointHistory.map((checkpoint) => checkpoint.id) ?? [],
  };
}

function jsonResult<T extends { ok: boolean; errors?: string[] }>(result: T): {
  content: [{ type: "text"; text: string }];
  isError: boolean;
} {
  return {
    content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    isError: !result.ok,
  };
}

async function mutationResult(
  service: CoordinationService,
  operation: () => Promise<CommandResult>,
  repoPath: string,
  requestedChangeSetId?: string,
): Promise<ReturnType<typeof jsonResult>> {
  try {
    const result = await operation();
    const changeSetId = result.changeSet?.id ?? result.id ?? requestedChangeSetId;
    const stateSummary = await service.inspect(result.repoPath, changeSetId);
    const response = {
      ...result,
      // `null` is explicit when begin_change failed before creating anything.
      changeSetId: changeSetId || null,
      stateSummary,
      ...(!result.ok
        ? { recovery: recoveryGuidance(stateSummary, changeSetId) }
        : {}),
    };
    return jsonResult(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    let stateSummary: CoordinationState | undefined;
    try {
      stateSummary = await service.inspect(repoPath, requestedChangeSetId);
    } catch {
      // Recovery still explains how to re-discover state if inspection itself
      // is unavailable, so an unexpected adapter error remains actionable.
    }
    return jsonResult({
      ok: false,
      repoPath,
      changeSetId: requestedChangeSetId || null,
      stateSummary: stateSummary ?? null,
      errors: [`MCP operation failed: ${message}`],
      recovery: recoveryGuidance(stateSummary, requestedChangeSetId),
    });
  }
}

async function inspectionResult(
  service: CoordinationService,
  repoPath: string,
  selectedChangeSetId?: string,
): Promise<ReturnType<typeof jsonResult>> {
  try {
    const result = await service.inspect(repoPath, selectedChangeSetId);
    return jsonResult({
      ...result,
      ...(!result.ok
        ? { recovery: recoveryGuidance(result, selectedChangeSetId) }
        : {}),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonResult({
      ok: false,
      repoPath,
      errors: [`MCP inspection failed: ${message}`],
      recovery: recoveryGuidance(undefined, selectedChangeSetId),
    });
  }
}

/** Creates the local MCP server with the complete, deliberately fixed tool set. */
export function createMcpServer(
  service: CoordinationService = coordinationService,
): McpServer {
  const server = new McpServer({ name: "cscs", version: "0.1.0" });

  server.registerTool(
    "inspect_change_state",
    {
      title: "Inspect Change State",
      description:
        "Inspect repository-level coordination state, optionally selecting one change set.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: z.object({
        repoPath,
        changeSetId: changeSetId.optional().describe(
          "Optional change-set ID to select in the returned state.",
        ),
      }).strict(),
    },
    async ({ repoPath, changeSetId }) =>
      inspectionResult(service, repoPath, changeSetId),
  );

  server.registerTool(
    "begin_change",
    {
      title: "Begin Change",
      description:
        "Create a change set and its isolated Jujutsu workspace for a named actor and intent.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: z.object({
        repoPath,
        actor: z.string().trim().min(1).describe("Agent or developer identifier."),
        intent: z.string().trim().min(1).describe(
          "Concise description of the intended change.",
        ),
        baseRevision: z.string().trim().min(1).optional().describe(
          "Optional Jujutsu revision on which to base the workspace.",
        ),
      }).strict(),
    },
    async (input) =>
      mutationResult(service, () => service.begin(input), input.repoPath),
  );

  server.registerTool(
    "claim_paths",
    {
      title: "Claim Paths",
      description:
        "Add repository-relative path claims to a change set and report advisory overlaps.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: z.object({
        repoPath,
        id: changeSetId,
        paths: z.array(z.string().trim().min(1)).min(1).describe(
          "One or more repository-relative file or directory paths.",
        ),
      }).strict(),
    },
    async (input) =>
      mutationResult(
        service,
        () => service.claim(input),
        input.repoPath,
        input.id,
      ),
  );

  server.registerTool(
    "checkpoint_change",
    {
      title: "Checkpoint Change",
      description:
        "Snapshot a change set workspace and register its current Jujutsu revision.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: z.object({
        repoPath,
        id: changeSetId,
        summary: z.string().trim().min(1).describe(
          "Human-readable summary of work captured by the checkpoint.",
        ),
      }).strict(),
    },
    async (input) =>
      mutationResult(
        service,
        () => service.checkpoint(input),
        input.repoPath,
        input.id,
      ),
  );

  server.registerTool(
    "attach_evidence",
    {
      title: "Attach Evidence",
      description:
        "Attach typed validation evidence and its outcome to a specific checkpoint.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: z.object({
        repoPath,
        id: changeSetId,
        checkpointId,
        type: z.enum(EVIDENCE_TYPES).describe("Kind of validation performed."),
        label: z.string().trim().min(1).describe("Concise evidence label."),
        outcome: z.enum(EVIDENCE_OUTCOMES).describe(
          "Whether the validation passed or failed.",
        ),
        method: z.string().trim().min(1).describe(
          "Command or method used to produce the evidence.",
        ),
        output: z.string().optional().describe(
          "Optional concise output captured from the validation.",
        ),
      }).strict(),
    },
    async (input) =>
      mutationResult(
        service,
        () => service.attachEvidence(input),
        input.repoPath,
        input.id,
      ),
  );

  server.registerTool(
    "add_dependency",
    {
      title: "Add Dependency",
      description:
        "Declare that a change set depends on another change set (e.g. a fix that unblocks a stuck change).",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: z.object({
        repoPath,
        id: changeSetId.describe("The change set that has the dependency."),
        dependsOn: changeSetId.describe(
          "The change-set ID being depended on.",
        ),
      }).strict(),
    },
    async (input) =>
      mutationResult(
        service,
        () => service.addDependency(input),
        input.repoPath,
        input.id,
      ),
  );

  server.registerTool(
    "remove_dependency",
    {
      title: "Remove Dependency",
      description:
        "Undo a previously declared dependency between two change sets.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: z.object({
        repoPath,
        id: changeSetId.describe("The change set the dependency was declared on."),
        dependsOn: changeSetId.describe(
          "The depended-on change-set ID to remove.",
        ),
      }).strict(),
    },
    async (input) =>
      mutationResult(
        service,
        () => service.removeDependency(input),
        input.repoPath,
        input.id,
      ),
  );

  server.registerTool(
    "submit_change",
    {
      title: "Submit Change",
      description:
        "Evaluate submission gates and export the latest eligible checkpoint as a Git-compatible reference.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: z.object({ repoPath, id: changeSetId }).strict(),
    },
    async ({ repoPath, id }) =>
      mutationResult(
        service,
        () => service.submit(repoPath, id),
        repoPath,
        id,
      ),
  );

  return server;
}
