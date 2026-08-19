#!/usr/bin/env node
import { Command } from "commander";

import { initRepo } from "./commands/init.js";
import { resetRepo } from "./commands/reset.js";
import { beginChange } from "./commands/begin-change.js";
import { formatShowChange, showChange } from "./commands/show-change.js";
import { getWorkspaceDetails } from "./commands/workspace-details.js";
import { claimPaths } from "./commands/claim-paths.js";
import { checkpointChange } from "./commands/checkpoint-change.js";
import { locateCheckpoint } from "./commands/locate-checkpoint.js";
import { attachEvidence } from "./commands/attach-evidence.js";
import { addDependencyCommand } from "./commands/add-dependency.js";
import { removeDependencyCommand } from "./commands/remove-dependency.js";
import { trackRepo } from "./commands/track-repo.js";
import { untrackRepo } from "./commands/untrack-repo.js";
import { formatTriageQueue, triageQueue } from "./commands/triage.js";
import {
  formatSubmitChange,
  submitChange,
} from "./commands/submit-change.js";
import { EVIDENCE_TYPES } from "./store.js";
import {
  formatChangeState,
  inspectChangeState,
} from "./commands/inspect-change-state.js";
import { runInteractiveTerminal } from "./interactive-terminal.js";

const program = new Command();

program
  .name("cscs")
  .description("Agent-Native Change-Set Source Control POC");

program
  .command("init")
  .description(
    "Initialize the POC against an existing local Git repository",
  )
  .argument(
    "[path]",
    "path to an existing local Git repository",
    ".",
  )
  .action(async (path: string) => {
    const result = await initRepo({ repoPath: path });
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) {
      process.exitCode = 1;
    }
  });

program
  .command("reset")
  .description(
    "Remove all prototype-owned state for the POC, leaving the source repository untouched",
  )
  .argument(
    "[path]",
    "path to the local Git repository the POC was initialized against",
    ".",
  )
  .action(async (path: string) => {
    const result = await resetRepo({ repoPath: path });
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) {
      process.exitCode = 1;
    }
  });

program
  .command("begin-change")
  .description("Begin a new change set with an actor and an intent")
  .argument(
    "<path>",
    "path to the local Git repository the POC was initialized against",
  )
  .requiredOption(
    "--actor <actor>",
    "identifier of the agent or developer beginning the change",
  )
  .requiredOption(
    "--intent <intent>",
    "concise description of what this change set is trying to accomplish",
  )
  .option(
    "--base-revision <revision>",
    "Jujutsu revision to create the change set's isolated workspace from (defaults to the repository's current default-workspace revision)",
  )
  .action(
    async (
      path: string,
      opts: { actor: string; intent: string; baseRevision?: string },
    ) => {
      const result = await beginChange({
        repoPath: path,
        actor: opts.actor,
        intent: opts.intent,
        baseRevision: opts.baseRevision,
      });
      console.log(JSON.stringify(result, null, 2));
      if (!result.ok) {
        process.exitCode = 1;
      }
    },
  );

program
  .command("show-change")
  .description("Look up a change set by its stable id")
  .argument(
    "<path>",
    "path to the local Git repository the POC was initialized against",
  )
  .argument("<id>", "the change-set id to look up")
  .option(
    "--json",
    "output structured JSON instead of the human-readable view",
  )
  .action(async (path: string, id: string, opts: { json?: boolean }) => {
    const result = await showChange({ repoPath: path, id });
    console.log(
      opts.json ? JSON.stringify(result, null, 2) : formatShowChange(result),
    );
    if (!result.ok) {
      process.exitCode = 1;
    }
  });

program
  .command("workspace")
  .description(
    "Show structured workspace details for a change set: name, path, base revision, and the current change/commit ids",
  )
  .argument(
    "<path>",
    "path to the local Git repository the POC was initialized against",
  )
  .argument("<id>", "the change-set id whose workspace to inspect")
  .action(async (path: string, id: string) => {
    const result = await getWorkspaceDetails({ repoPath: path, id });
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) {
      process.exitCode = 1;
    }
  });

program
  .command("claim-paths")
  .description(
    "Claim one or more repository-relative paths for a change set",
  )
  .argument(
    "<path>",
    "path to the local Git repository the POC was initialized against",
  )
  .argument("<id>", "the change-set id claiming the paths")
  .argument("<claimPaths...>", "repository-relative paths to claim")
  .action(async (path: string, id: string, claimPaths_: string[]) => {
    const result = await claimPaths({
      repoPath: path,
      id,
      paths: claimPaths_,
    });
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) {
      process.exitCode = 1;
    }
  });

program
  .command("inspect")
  .description(
    "Inspect all active change sets and their claims across the repository",
  )
  .argument(
    "[path]",
    "path to the local Git repository the POC was initialized against",
    ".",
  )
  .option(
    "--json",
    "output structured JSON instead of the human-readable view",
  )
  .action(async (path: string, opts: { json?: boolean }) => {
    const result = await inspectChangeState({ repoPath: path });
    console.log(
      opts.json ? JSON.stringify(result, null, 2) : formatChangeState(result),
    );
    if (!result.ok) {
      process.exitCode = 1;
    }
  });

program
  .command("checkpoint")
  .description(
    "Capture the current workspace state as a checkpoint, recording its Jujutsu change and commit ids",
  )
  .argument(
    "<path>",
    "path to the local Git repository the POC was initialized against",
  )
  .argument("<id>", "the change-set id to checkpoint")
  .requiredOption(
    "--summary <summary>",
    "human-readable summary of the work accomplished in this checkpoint",
  )
  .action(async (path: string, id: string, opts: { summary: string }) => {
    const result = await checkpointChange({
      repoPath: path,
      id,
      summary: opts.summary,
    });
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) {
      process.exitCode = 1;
    }
  });

program
  .command("locate-checkpoint")
  .description(
    "Re-locate a checkpoint's exact snapshot via its Jujutsu change id, even if the underlying commit has since been rewritten",
  )
  .argument(
    "<path>",
    "path to the local Git repository the POC was initialized against",
  )
  .argument("<id>", "the change-set id the checkpoint belongs to")
  .argument("<checkpointId>", "the checkpoint id to locate")
  .action(async (path: string, id: string, checkpointId: string) => {
    const result = await locateCheckpoint({ repoPath: path, id, checkpointId });
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) {
      process.exitCode = 1;
    }
  });

program
  .command("attach-evidence")
  .description(
    "Attach validation evidence (test, lint, build, security, screenshot, or manual) to a specific checkpoint",
  )
  .argument(
    "<path>",
    "path to the local Git repository the POC was initialized against",
  )
  .argument("<id>", "the change-set id the evidence belongs to")
  .argument("<checkpointId>", "the checkpoint id this evidence validates")
  .requiredOption(
    "--type <type>",
    `evidence type (one of: ${EVIDENCE_TYPES.join(", ")})`,
  )
  .requiredOption("--label <label>", "short label describing the evidence")
  .requiredOption(
    "--outcome <outcome>",
    "the outcome of this validation (e.g. passed, failed)",
  )
  .requiredOption(
    "--method <method>",
    "the method or command used to produce this evidence",
  )
  .option("--output <output>", "concise output captured from the method/command")
  .action(
    async (
      path: string,
      id: string,
      checkpointId: string,
      opts: {
        type: string;
        label: string;
        outcome: string;
        method: string;
        output?: string;
      },
    ) => {
      const result = await attachEvidence({
        repoPath: path,
        id,
        checkpointId,
        type: opts.type,
        label: opts.label,
        outcome: opts.outcome,
        method: opts.method,
        output: opts.output,
      });
      console.log(JSON.stringify(result, null, 2));
      if (!result.ok) {
        process.exitCode = 1;
      }
    },
  );

program
  .command("add-dependency")
  .description(
    "Declare that a change set depends on another change set (e.g. an expert's fix depends on the change set it's unblocking)",
  )
  .argument(
    "<path>",
    "path to the local Git repository the POC was initialized against",
  )
  .argument("<id>", "the change-set id that has the dependency")
  .argument("<dependsOn>", "the change-set id being depended on")
  .action(async (path: string, id: string, dependsOn: string) => {
    const result = await addDependencyCommand({ repoPath: path, id, dependsOn });
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) {
      process.exitCode = 1;
    }
  });

program
  .command("remove-dependency")
  .description(
    "Undo a previously declared dependency between two change sets",
  )
  .argument(
    "<path>",
    "path to the local Git repository the POC was initialized against",
  )
  .argument("<id>", "the change-set id the dependency was declared on")
  .argument("<dependsOn>", "the depended-on change-set id to remove")
  .action(async (path: string, id: string, dependsOn: string) => {
    const result = await removeDependencyCommand({ repoPath: path, id, dependsOn });
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) {
      process.exitCode = 1;
    }
  });

program
  .command("track-repo")
  .description(
    "Register a cscs-initialized repository so it appears in `cscs triage`",
  )
  .argument("<path>", "path to a repository already initialized with cscs init")
  .action(async (path: string) => {
    const result = await trackRepo({ repoPath: path });
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) {
      process.exitCode = 1;
    }
  });

program
  .command("untrack-repo")
  .description("Remove a repository from the triage registry")
  .argument("<path>", "path to a previously tracked repository")
  .action(async (path: string) => {
    const result = await untrackRepo({ repoPath: path });
    console.log(JSON.stringify(result, null, 2));
  });

program
  .command("triage")
  .description(
    "Show one aggregated, priority-sorted queue of change sets across every tracked repository",
  )
  .option(
    "--json",
    "output structured JSON instead of the human-readable view",
  )
  .action(async (opts: { json?: boolean }) => {
    const result = await triageQueue();
    console.log(opts.json ? JSON.stringify(result, null, 2) : formatTriageQueue(result));
    if (!result.ok) {
      process.exitCode = 1;
    }
  });

program
  .command("terminal")
  .description("Launch the interactive full-state coordination terminal")
  .argument(
    "[path]",
    "path to the local Git repository the POC was initialized against",
    ".",
  )
  .action(async (path: string) => {
    await runInteractiveTerminal({ repoPath: path });
  });

program
  .command("submit-change")
  .description(
    "Submit a change set for review, gated on having at least one checkpoint",
  )
  .argument(
    "<path>",
    "path to the local Git repository the POC was initialized against",
  )
  .argument("<id>", "the change-set id to submit")
  .option("--json", "print structured JSON instead of human-readable output")
  .action(async (path: string, id: string, opts: { json?: boolean }) => {
    const result = await submitChange({ repoPath: path, id });
    console.log(
      opts.json
        ? JSON.stringify(result, null, 2)
        : formatSubmitChange(result),
    );
    if (!result.ok) {
      process.exitCode = 1;
    }
  });

program.parseAsync(process.argv);
