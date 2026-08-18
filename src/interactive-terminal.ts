import type { CoordinationService, CoordinationState } from "./coordination-service.js";
import { coordinationService } from "./coordination-service.js";

const CLEAR_SCREEN = "\u001b[2J\u001b[H";

export interface TerminalInput {
  isTTY?: boolean;
  setRawMode?(mode: boolean): void;
  resume(): void;
  on(event: "data", listener: (chunk: Buffer | string) => void): void;
  off(event: "data", listener: (chunk: Buffer | string) => void): void;
}

export interface TerminalOutput {
  write(chunk: string): unknown;
}

export interface InteractiveTerminalOptions {
  repoPath: string;
  service?: Pick<CoordinationService, "inspect" | "submit">;
  input?: TerminalInput;
  output?: TerminalOutput;
}

export function formatInteractiveState(
  state: CoordinationState,
  notice?: string,
): string {
  const lines = ["Change-set coordination", `Repository: ${state.repoPath}`];
  if (notice) lines.push(`Last action: ${notice}`);

  if (!state.ok) {
    lines.push("", `Error: ${state.errors.join(" ")}`);
  } else if (state.activeChanges.length === 0) {
    lines.push("", "Selected change: none", "", "Active changes: none");
  } else {
    const selected = state.selectedChange!;
    lines.push(
      "",
      `Selected change: ${selected.id} (${selected.actor}) — ${selected.intent}`,
      "",
      "Active changes:",
    );
    for (const change of state.activeChanges) {
      const marker = change.id === state.selectedChangeId ? ">" : " ";
      lines.push(`${marker} ${change.id} (${change.actor})`);
      lines.push(`    Intent: ${change.intent}`);
      lines.push(
        `    Claims: ${
          change.claims.length === 0
            ? "none"
            : change.claims
                .map((claim) => `${claim.path} [${claim.scope}]`)
                .join(", ")
        }`,
      );
      lines.push(
        `    Latest checkpoint: ${
          change.latestCheckpoint
            ? `${change.latestCheckpoint.summary} [${change.latestCheckpoint.id}] at ${change.latestCheckpoint.createdAt}`
            : "none"
        }`,
      );
      lines.push(
        `    Evidence freshness: ${
          change.evidence.length === 0
            ? "none"
            : change.evidence
                .map(
                  (evidence) =>
                    `${evidence.label}=${evidence.freshness} (${evidence.outcome})`,
                )
                .join(", ")
        }`,
      );
      lines.push(
        `    Submission eligibility: ${
          change.submission.eligible ? "ELIGIBLE" : "BLOCKED"
        }`,
      );
      for (const condition of change.submission.conditions) {
        lines.push(
          `      [${condition.severity.toUpperCase()}] ${condition.message}`,
        );
      }
    }

    lines.push("", "Overlaps:");
    if (state.overlaps.length === 0) {
      lines.push("  none");
    } else {
      for (const overlap of state.overlaps) {
        lines.push(
          `  ${overlap.changeSetAId} @ ${overlap.changeSetAPath} <-> ` +
            `${overlap.changeSetBId} @ ${overlap.changeSetBPath} ` +
            `(scope: ${overlap.overlapPath} [${overlap.overlapScope}])`,
        );
      }
    }
  }

  lines.push(
    "",
    "Keyboard actions: [↑/k] previous  [↓/j] next  [s] submit selected  [r] refresh  [q] quit",
  );
  return lines.join("\n");
}

/**
 * Thin interactive adapter: it owns only keyboard selection and rendering;
 * every state read and lifecycle mutation goes through CoordinationService.
 */
export async function runInteractiveTerminal(
  options: InteractiveTerminalOptions,
): Promise<void> {
  const service = options.service ?? coordinationService;
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  let state = await service.inspect(options.repoPath);

  const render = (notice?: string) => {
    output.write(CLEAR_SCREEN + formatInteractiveState(state, notice) + "\n");
  };
  render();

  if (input.isTTY) input.setRawMode?.(true);
  input.resume();

  await new Promise<void>((resolve) => {
    let handling = Promise.resolve();

    const finish = () => {
      input.off("data", onData);
      if (input.isTTY) input.setRawMode?.(false);
      resolve();
    };

    const act = async (key: string) => {
      if (key === "q" || key === "\u0003") {
        finish();
        return;
      }

      let selectedId = state.selectedChangeId;
      const index = state.activeChanges.findIndex(
        (change) => change.id === selectedId,
      );
      const previous = key === "k" || key === "\u001b[A";
      const next = key === "j" || key === "\u001b[B";
      if (previous && state.activeChanges.length) {
        selectedId = state.activeChanges[
          (index - 1 + state.activeChanges.length) % state.activeChanges.length
        ].id;
      } else if (next && state.activeChanges.length) {
        selectedId = state.activeChanges[
          (index + 1) % state.activeChanges.length
        ].id;
      }

      if (key === "s") {
        if (!selectedId) {
          state = await service.inspect(options.repoPath);
          render("submission unavailable: no change selected");
          return;
        }
        const result = await service.submit(options.repoPath, selectedId);
        state = await service.inspect(options.repoPath, selectedId);
        render(result.ok ? "submission approved" : "submission rejected");
        return;
      }
      if (!previous && !next && key !== "r") {
        return;
      }

      state = await service.inspect(options.repoPath, selectedId);
      render(
        key === "r"
          ? "refreshed"
          : state.activeChanges.length
            ? "selection changed"
            : "no changes to select",
      );
    };

    const onData = (chunk: Buffer | string) => {
      const key = chunk.toString();
      handling = handling.then(() => act(key));
    };
    input.on("data", onData);
  });
}
