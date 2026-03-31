import { execFileSync, spawn } from "node:child_process";

/**
 * Check if opencode CLI is available and get its version.
 */
export function getOpencodeAvailability(cwd) {
  try {
    const result = execFileSync("opencode", ["--version"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 10_000,
    }).trim();
    return { available: true, version: result };
  } catch {
    return { available: false, version: null };
  }
}

/**
 * Check if opencode is authenticated / configured.
 * OpenCode uses provider API keys (env vars or /connect).
 * We consider it ready if the binary exists.
 */
export function getOpencodeAuthStatus(cwd) {
  const availability = getOpencodeAvailability(cwd);
  if (!availability.available) {
    return { available: false, configured: false };
  }
  return { available: true, configured: true };
}

// Default timeout: 10 minutes
const DEFAULT_TIMEOUT_MS = 600_000;

/**
 * Run an opencode prompt in non-interactive mode via `opencode run`.
 *
 * @param {string} cwd - working directory
 * @param {object} options
 * @param {string} options.prompt - the prompt to send
 * @param {string} [options.model] - model in provider/model format
 * @param {string} [options.variant] - reasoning effort variant
 * @param {string} [options.agent] - agent to use
 * @param {string} [options.format] - output format (default, json)
 * @param {string[]} [options.files] - files to attach
 * @param {boolean} [options.continueSession] - resume last session
 * @param {string} [options.sessionId] - specific session to resume
 * @param {string} [options.title] - session title
 * @param {string} [options.dir] - working directory override
 * @param {number} [options.timeoutMs] - timeout in milliseconds
 * @param {function} [options.onProgress] - progress callback
 * @returns {Promise<{status: number, stdout: string, stderr: string}>}
 */
export function runOpencodePrompt(cwd, options = {}) {
  return new Promise((resolve) => {
    const args = ["run"];

    if (options.model) {
      args.push("--model", options.model);
    }

    if (options.variant) {
      args.push("--variant", options.variant);
    }

    if (options.agent) {
      args.push("--agent", options.agent);
    }

    if (options.format) {
      args.push("--format", options.format);
    }

    if (options.continueSession) {
      args.push("--continue");
    }

    if (options.sessionId) {
      args.push("--session", options.sessionId);
    }

    if (options.title) {
      args.push("--title", options.title);
    }

    if (options.dir) {
      args.push("--dir", options.dir);
    }

    if (options.files && options.files.length > 0) {
      for (const file of options.files) {
        args.push("--file", file);
      }
    }

    // Prompt is the positional argument(s)
    if (options.prompt) {
      args.push(options.prompt);
    }

    let settled = false;
    const child = spawn("opencode", args, {
      cwd,
      env: { ...process.env },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill("SIGTERM");
        resolve({
          status: 1,
          stdout: stdout.trim(),
          stderr: `Timed out after ${timeoutMs}ms`,
        });
      }
    }, timeoutMs);

    function safeProgress(event) {
      try {
        options.onProgress?.(event);
      } catch {
        // progress callback errors must not crash the run
      }
    }

    child.stdout.on("data", (data) => {
      const chunk = data.toString();
      stdout += chunk;
      safeProgress({ type: "stdout", data: chunk });
    });

    child.stderr.on("data", (data) => {
      const chunk = data.toString();
      stderr += chunk;
      safeProgress({ type: "stderr", data: chunk });
    });

    child.on("close", (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({
          status: code ?? 0,
          stdout: stdout.trim(),
          stderr: stderr.trim(),
        });
      }
    });

    child.on("error", (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({
          status: 1,
          stdout: "",
          stderr: err.message,
        });
      }
    });
  });
}

/**
 * Run opencode for a code review task.
 */
export async function runOpencodeReview(cwd, options = {}) {
  const result = await runOpencodePrompt(cwd, {
    prompt: options.prompt,
    model: options.model,
    variant: options.variant,
    onProgress: options.onProgress,
  });

  return {
    status: result.status,
    reviewText: result.stdout,
    stderr: result.stderr,
  };
}

/**
 * Run opencode for a general task (delegate).
 */
export async function runOpencodeTask(cwd, options = {}) {
  const result = await runOpencodePrompt(cwd, {
    prompt: options.prompt,
    model: options.model,
    variant: options.variant,
    agent: options.agent,
    continueSession: options.continueSession,
    sessionId: options.sessionId,
    title: options.title,
    onProgress: options.onProgress,
  });

  return {
    status: result.status,
    output: result.stdout,
    stderr: result.stderr,
  };
}
