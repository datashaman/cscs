import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Tests shell out to real `git`/`jj` subprocesses; under full-suite
    // parallelism those spawns can occasionally exceed vitest's 5s default,
    // causing spurious timeouts unrelated to the code under test.
    testTimeout: 20000,
  },
});
