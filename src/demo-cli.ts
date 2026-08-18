#!/usr/bin/env node
import { runTwoAgentDemo } from "./demo.js";

runTwoAgentDemo().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Demo failed: ${message}`);
  process.exitCode = 1;
});
