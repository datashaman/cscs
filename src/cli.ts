#!/usr/bin/env node
import { Command } from "commander";

import { initRepo } from "./commands/init.js";
import { resetRepo } from "./commands/reset.js";

const program = new Command();

program
  .name("cscs")
  .description("Agent-Native Change-Set Source Control POC");

program
  .command("init")
  .description(
    "Initialize the POC against an existing local Git repository",
  )
  .argument("<path>", "path to an existing local Git repository")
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
  .argument("<path>", "path to the local Git repository the POC was initialized against")
  .action(async (path: string) => {
    const result = await resetRepo({ repoPath: path });
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) {
      process.exitCode = 1;
    }
  });

program.parseAsync(process.argv);
