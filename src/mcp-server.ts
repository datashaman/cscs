import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import {
  coordinationService,
  type CoordinationService,
} from "./coordination-service.js";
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

function jsonResult(result: { ok: boolean }): {
  content: [{ type: "text"; text: string }];
  isError: boolean;
} {
  return {
    content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    isError: !result.ok,
  };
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
      jsonResult(await service.inspect(repoPath, changeSetId)),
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
    async (input) => jsonResult(await service.begin(input)),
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
    async (input) => jsonResult(await service.claim(input)),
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
    async (input) => jsonResult(await service.checkpoint(input)),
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
    async (input) => jsonResult(await service.attachEvidence(input)),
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
    async ({ repoPath, id }) => jsonResult(await service.submit(repoPath, id)),
  );

  return server;
}
