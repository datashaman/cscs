import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Tests shell out to real `git`/`jj` subprocesses; under full-suite
    // parallelism those spawns can occasionally exceed vitest's 5s default,
    // causing spurious timeouts unrelated to the code under test.
    testTimeout: 20000,
    // `.cscs/workspaces/<id>/` is a full checkout of this repo (including
    // tests/) created by `begin-change` for isolated change-set work — the
    // default include glob picks up its bundled tests too unless excluded.
    exclude: ["**/node_modules/**", "**/dist/**", "**/.cscs/**"],
  },
});
