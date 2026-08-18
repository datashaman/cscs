import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type PreflightTool = "node" | "git" | "jujutsu";

export interface PreflightCheckResult {
  tool: PreflightTool;
  ok: boolean;
  version?: string;
  guidance?: string;
}

export interface PreflightResult {
  ok: boolean;
  checks: PreflightCheckResult[];
}

export type CommandRunner = (
  command: string,
  args: string[],
) => Promise<{ stdout: string }>;

const defaultRunner: CommandRunner = async (command, args) => {
  const { stdout } = await execFileAsync(command, args);
  return { stdout };
};

const SETUP_GUIDANCE: Record<PreflightTool, string> = {
  node: "Install Node.js (>= 18) from https://nodejs.org/ or via a version manager such as nvm.",
  git: "Install Git from https://git-scm.com/downloads or via your system package manager.",
  jujutsu:
    "Install Jujutsu (jj) from https://github.com/jj-vcs/jj#installation or via your system package manager (e.g. `brew install jj`).",
};

const MIN_NODE_MAJOR_VERSION = 18;

function parseNodeMajorVersion(version: string): number | undefined {
  const match = /^v?(\d+)\./.exec(version);
  return match ? Number(match[1]) : undefined;
}

async function checkNode(): Promise<PreflightCheckResult> {
  const version = process.version;
  const major = parseNodeMajorVersion(version);
  if (major !== undefined && major >= MIN_NODE_MAJOR_VERSION) {
    return { tool: "node", ok: true, version };
  }
  return {
    tool: "node",
    ok: false,
    version,
    guidance: `Node.js ${MIN_NODE_MAJOR_VERSION}+ is required (found ${version}). ${SETUP_GUIDANCE.node}`,
  };
}

async function checkCliTool(
  tool: PreflightTool,
  command: string,
  runner: CommandRunner,
): Promise<PreflightCheckResult> {
  try {
    const { stdout } = await runner(command, ["--version"]);
    return { tool, ok: true, version: stdout.trim() };
  } catch {
    return {
      tool,
      ok: false,
      guidance: `${command} was not found on PATH. ${SETUP_GUIDANCE[tool]}`,
    };
  }
}

export async function runPreflightChecks(
  runner: CommandRunner = defaultRunner,
): Promise<PreflightResult> {
  const checks = await Promise.all([
    checkNode(),
    checkCliTool("git", "git", runner),
    checkCliTool("jujutsu", "jj", runner),
  ]);

  return {
    ok: checks.every((check) => check.ok),
    checks,
  };
}
