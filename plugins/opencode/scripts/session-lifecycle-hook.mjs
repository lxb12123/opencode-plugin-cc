#!/usr/bin/env node

/**
 * Session lifecycle hook for OpenCode Companion.
 * Cleans up any orphaned background jobs when a session ends.
 */

import process from "node:process";
import { resolveWorkspaceRoot } from "./lib/workspace.mjs";
import { listJobs, upsertJob } from "./lib/state.mjs";
import { terminateProcessTree } from "./lib/process.mjs";
import { nowIso, SESSION_ID_ENV } from "./lib/tracked-jobs.mjs";

const event = process.argv[2];

if (event === "SessionEnd") {
  const cwd = process.cwd();
  const workspaceRoot = resolveWorkspaceRoot(cwd);
  const sessionId = process.env[SESSION_ID_ENV] ?? null;
  const jobs = listJobs(workspaceRoot);

  for (const job of jobs) {
    if (
      (job.status === "running" || job.status === "queued") &&
      (!sessionId || job.sessionId === sessionId)
    ) {
      terminateProcessTree(job.pid ?? Number.NaN);
      upsertJob(workspaceRoot, {
        id: job.id,
        status: "cancelled",
        phase: "cancelled",
        pid: null,
        completedAt: nowIso(),
        errorMessage: "Session ended.",
      });
    }
  }
}
