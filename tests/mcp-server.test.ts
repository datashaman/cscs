import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CoordinationService } from "../src/coordination-service.js";
import { createMcpServer } from "../src/mcp-server.js";

const TOOL_NAMES = [
  "inspect_change_state",
  "begin_change",
  "claim_paths",
  "checkpoint_change",
  "attach_evidence",
  "add_dependency",
  "remove_dependency",
  "submit_change",
] as const;

function createService(): CoordinationService {
  return {
    inspect: vi.fn(async (repoPath, selectedChangeId) => ({
      ok: true,
      repoPath,
      selectedChangeId,
      activeChanges: [],
      overlaps: [],
      errors: [],
    })),
    begin: vi.fn(async ({ repoPath }) => ({ ok: true, repoPath, errors: [] })),
    claim: vi.fn(async ({ repoPath, id }) => ({
      ok: true,
      repoPath,
      id,
      errors: [],
    })),
    checkpoint: vi.fn(async ({ repoPath, id }) => ({
      ok: true,
      repoPath,
      id,
      errors: [],
    })),
    attachEvidence: vi.fn(async ({ repoPath, id, checkpointId }) => ({
      ok: true,
      repoPath,
      id,
      checkpointId,
      errors: [],
    })),
    submit: vi.fn(async (repoPath, id) => ({
      ok: true,
      repoPath,
      id,
      overlaps: [],
      conditions: [],
      errors: [],
    })),
    addDependency: vi.fn(async ({ repoPath, id, dependsOn }) => ({
      ok: true,
      repoPath,
      id,
      dependsOn,
      errors: [],
    })),
    removeDependency: vi.fn(async ({ repoPath, id, dependsOn }) => ({
      ok: true,
      repoPath,
      id,
      dependsOn,
      errors: [],
    })),
  };
}

describe("MCP server", () => {
  const connected: Array<{ client: Client; server: ReturnType<typeof createMcpServer> }> = [];

  afterEach(async () => {
    await Promise.all(connected.splice(0).map(({ client, server }) =>
      Promise.all([client.close(), server.close()]),
    ));
  });

  async function connect(service = createService()) {
    const server = createMcpServer(service);
    const client = new Client({ name: "test-client", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);
    connected.push({ client, server });
    return { client, service };
  }

  it("exposes exactly the eight dedicated lifecycle tools with metadata", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name)).toEqual(TOOL_NAMES);
    for (const tool of tools) {
      expect(tool.title).toBeTruthy();
      expect(tool.description).toBeTruthy();
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.inputSchema.additionalProperties).toBe(false);
    }
  });

  it("publishes tight required fields and evidence enums", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));

    expect(byName.inspect_change_state.inputSchema.required).toEqual(["repoPath"]);
    expect(byName.begin_change.inputSchema.required).toEqual([
      "repoPath",
      "actor",
      "intent",
    ]);
    expect(byName.claim_paths.inputSchema.required).toEqual([
      "repoPath",
      "id",
      "paths",
    ]);
    expect(byName.checkpoint_change.inputSchema.required).toEqual([
      "repoPath",
      "id",
      "summary",
    ]);
    expect(byName.attach_evidence.inputSchema.required).toEqual([
      "repoPath",
      "id",
      "checkpointId",
      "type",
      "label",
      "outcome",
      "method",
    ]);
    expect(byName.add_dependency.inputSchema.required).toEqual([
      "repoPath",
      "id",
      "dependsOn",
    ]);
    expect(byName.remove_dependency.inputSchema.required).toEqual([
      "repoPath",
      "id",
      "dependsOn",
    ]);
    expect(byName.submit_change.inputSchema.required).toEqual(["repoPath", "id"]);

    const evidenceProperties = byName.attach_evidence.inputSchema.properties as Record<
      string,
      { enum?: string[] }
    >;
    expect(evidenceProperties.type.enum).toEqual([
      "test",
      "lint",
      "build",
      "security",
      "screenshot",
      "manual",
    ]);
    expect(evidenceProperties.outcome.enum).toEqual(["passed", "failed"]);
  });

  it("annotates read-only and mutating operations for host permissions", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));

    expect(byName.inspect_change_state.annotations).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });

    for (const name of [
      "begin_change",
      "claim_paths",
      "checkpoint_change",
      "attach_evidence",
      "add_dependency",
      "remove_dependency",
    ]) {
      expect(byName[name].annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      });
    }

    expect(byName.submit_change.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    });
  });

  it("validates input before dispatch and returns mutation IDs plus updated state as JSON text", async () => {
    const service = createService();
    const { client } = await connect(service);

    const invalid = await client.callTool({
      name: "claim_paths",
      arguments: { repoPath: "/repo", id: "change-1", paths: [] },
    });
    expect(invalid.isError).toBe(true);
    expect(service.claim).not.toHaveBeenCalled();

    const valid = await client.callTool({
      name: "claim_paths",
      arguments: { repoPath: "/repo", id: "change-1", paths: ["src/"] },
    });
    expect(valid.isError).not.toBe(true);
    expect(service.claim).toHaveBeenCalledWith({
      repoPath: "/repo",
      id: "change-1",
      paths: ["src/"],
    });
    expect(valid.content).toHaveLength(1);
    const content = (valid.content as Array<{ type: string; text: string }>)[0];
    expect(content.type).toBe("text");
    const result = JSON.parse(content.type === "text" ? content.text : "") as {
      changeSetId: string;
      stateSummary: { selectedChangeId?: string };
    };
    expect(result.changeSetId).toBe("change-1");
    expect(result.stateSummary.selectedChangeId).toBe("change-1");
    expect(service.inspect).toHaveBeenCalledWith("/repo", "change-1");
  });

  it.each([
    ["claim_paths", { repoPath: "/repo", id: "change-1", paths: ["src/"] }],
    ["checkpoint_change", { repoPath: "/repo", id: "change-1", summary: "saved" }],
    ["attach_evidence", {
      repoPath: "/repo",
      id: "change-1",
      checkpointId: "checkpoint-1",
      type: "test",
      label: "unit",
      outcome: "passed",
      method: "npm test",
    }],
    ["add_dependency", { repoPath: "/repo", id: "change-1", dependsOn: "change-0" }],
    ["remove_dependency", { repoPath: "/repo", id: "change-1", dependsOn: "change-0" }],
    ["submit_change", { repoPath: "/repo", id: "change-1" }],
  ])("returns the affected ID and state summary from %s", async (name, args) => {
    const { client } = await connect();
    const response = await client.callTool({ name, arguments: args });
    const content = (response.content as Array<{ type: string; text: string }>)[0];
    const result = JSON.parse(content.type === "text" ? content.text : "") as {
      changeSetId: string;
      stateSummary: { selectedChangeId?: string };
    };

    expect(result.changeSetId).toBe("change-1");
    expect(result.stateSummary.selectedChangeId).toBe("change-1");
  });

  it("returns the newly created ID and state summary from begin_change", async () => {
    const service = createService();
    vi.mocked(service.begin).mockResolvedValue({
      ok: true,
      repoPath: "/repo",
      changeSet: { id: "new-change" } as never,
      errors: [],
    });
    const { client } = await connect(service);
    const response = await client.callTool({
      name: "begin_change",
      arguments: { repoPath: "/repo", actor: "agent", intent: "implement" },
    });
    const content = (response.content as Array<{ type: string; text: string }>)[0];
    const result = JSON.parse(content.type === "text" ? content.text : "") as {
      changeSetId: string;
      stateSummary: { selectedChangeId?: string };
    };

    expect(result.changeSetId).toBe("new-change");
    expect(result.stateSummary.selectedChangeId).toBe("new-change");
    expect(service.inspect).toHaveBeenCalledWith("/repo", "new-change");
  });

  it("returns recovery guidance and discoverable IDs for command errors", async () => {
    const service = createService();
    vi.mocked(service.claim).mockResolvedValue({
      ok: false,
      repoPath: "/repo",
      id: "missing",
      errors: ["No change set found with id missing."],
    });
    vi.mocked(service.inspect).mockResolvedValue({
      ok: true,
      repoPath: "/repo",
      selectedChangeId: "change-1",
      activeChanges: [{ id: "change-1", checkpointHistory: [{ id: "checkpoint-1" }] }] as never,
      overlaps: [],
      errors: [],
    });
    const { client } = await connect(service);
    const response = await client.callTool({
      name: "claim_paths",
      arguments: { repoPath: "/repo", id: "missing", paths: ["src/"] },
    });
    const content = (response.content as Array<{ type: string; text: string }>)[0];
    const result = JSON.parse(content.type === "text" ? content.text : "") as {
      recovery: {
        guidance: string;
        validChangeSetIds: string[];
      };
    };

    expect(response.isError).toBe(true);
    expect(result.recovery.guidance).toContain("inspect_change_state");
    expect(result.recovery.validChangeSetIds).toEqual(["change-1"]);
  });
});
