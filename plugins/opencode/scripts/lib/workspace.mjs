import { execFileSync } from "node:child_process";

/**
 * Resolve the workspace root (git root or cwd).
 */
export function resolveWorkspaceRoot(cwd) {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 10_000,
    }).trim();
  } catch {
    return cwd;
  }
}
