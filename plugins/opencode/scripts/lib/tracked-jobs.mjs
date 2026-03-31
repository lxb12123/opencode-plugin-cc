import fs from "node:fs";
import path from "node:path";
import { getStateDir, upsertJob, writeJobFile } from "./state.mjs";

export const SESSION_ID_ENV = "CLAUDE_SESSION_ID";

export function nowIso() {
  return new Date().toISOString();
}

/**
 * Create a log file for a job.
 */
export function createJobLogFile(workspaceRoot, jobId, title) {
  const dir = getStateDir(workspaceRoot);
  fs.mkdirSync(dir, { recursive: true });
  const logPath = path.join(dir, `${jobId}.log`);
  fs.writeFileSync(logPath, `# ${title ?? jobId}\n# Started: ${nowIso()}\n\n`);
  return logPath;
}

/**
 * Append a line to a log file.
 */
export function appendLogLine(logFile, line) {
  if (!logFile) return;
  try {
    fs.appendFileSync(logFile, `[${nowIso()}] ${line}\n`);
  } catch {
    // best effort
  }
}

/**
 * Create a job record object.
 */
export function createJobRecord({ id, kind, kindLabel, title, workspaceRoot, jobClass, summary }) {
  return {
    id,
    kind,
    kindLabel: kindLabel ?? kind,
    title,
    workspaceRoot,
    jobClass,
    summary,
    status: "running",
    phase: "running",
    pid: process.pid,
    sessionId: process.env[SESSION_ID_ENV] ?? null,
    createdAt: nowIso(),
    completedAt: null,
    errorMessage: null,
    logFile: null,
    threadId: null,
    turnId: null,
  };
}

/**
 * Create a progress reporter that writes to stderr and a log file.
 */
export function createProgressReporter(options = {}) {
  return (event) => {
    if (event.type === "stderr" && options.stderr) {
      process.stderr.write(event.data);
    }
    if (options.logFile) {
      appendLogLine(options.logFile, event.data.replace(/\n/g, " ").trim());
    }
    options.onEvent?.(event);
  };
}

/**
 * Create a job progress updater that updates the job index.
 */
export function createJobProgressUpdater(workspaceRoot, jobId) {
  return (event) => {
    if (event.type === "phase") {
      upsertJob(workspaceRoot, { id: jobId, phase: event.data });
    }
  };
}

/**
 * Run a tracked job with proper lifecycle management.
 */
export async function runTrackedJob(job, runner, options = {}) {
  const logFile = options.logFile ?? job.logFile;

  // Mark as running
  upsertJob(job.workspaceRoot, {
    id: job.id,
    status: "running",
    phase: "running",
    pid: process.pid,
    logFile,
  });
  writeJobFile(job.workspaceRoot, job.id, { ...job, status: "running", logFile });

  try {
    const result = await runner();
    const completedAt = nowIso();

    const completedJob = {
      ...job,
      status: "completed",
      phase: "completed",
      completedAt,
      logFile,
      ...result,
    };

    upsertJob(job.workspaceRoot, {
      id: job.id,
      status: "completed",
      phase: "completed",
      pid: null,
      completedAt,
      threadId: result.threadId ?? null,
      turnId: result.turnId ?? null,
    });
    writeJobFile(job.workspaceRoot, job.id, completedJob);
    appendLogLine(logFile, "Job completed.");

    return {
      exitStatus: result.exitStatus ?? 0,
      payload: result.payload ?? {},
      rendered: result.rendered ?? "",
      ...result,
    };
  } catch (error) {
    const completedAt = nowIso();
    const errorMessage = error instanceof Error ? error.message : String(error);

    upsertJob(job.workspaceRoot, {
      id: job.id,
      status: "failed",
      phase: "failed",
      pid: null,
      completedAt,
      errorMessage,
    });
    writeJobFile(job.workspaceRoot, job.id, {
      ...job,
      status: "failed",
      phase: "failed",
      completedAt,
      errorMessage,
      logFile,
    });
    appendLogLine(logFile, `Job failed: ${errorMessage}`);

    return {
      exitStatus: 1,
      payload: { error: errorMessage },
      rendered: `Error: ${errorMessage}\n`,
    };
  }
}
