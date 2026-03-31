import { execFileSync } from "node:child_process";

/**
 * Check whether a binary is available on the system.
 */
export function binaryAvailable(name, testArgs = ["--version"], options = {}) {
  try {
    const result = execFileSync(name, testArgs, {
      cwd: options.cwd ?? process.cwd(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 10_000,
    });
    return { available: true, version: result.trim() };
  } catch {
    return { available: false, version: null };
  }
}

/**
 * Terminate a process by PID.
 */
export function terminateProcessTree(pid) {
  if (!Number.isFinite(pid) || pid <= 0) return;
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      process.kill(pid, "SIGTERM");
    }
  } catch {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // already dead
    }
  }
}
