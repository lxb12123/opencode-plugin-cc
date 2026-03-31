import { listJobs, readJobFile } from "./state.mjs";
import { resolveWorkspaceRoot } from "./workspace.mjs";

const DEFAULT_RECENT_JOBS_LIMIT = 10;

/**
 * Sort jobs newest first by createdAt.
 */
export function sortJobsNewestFirst(jobs) {
  return [...jobs].sort((a, b) => {
    const ta = a.createdAt ?? "";
    const tb = b.createdAt ?? "";
    return tb.localeCompare(ta);
  });
}

/**
 * Read a stored job file.
 */
export function readStoredJob(workspaceRoot, jobId) {
  return readJobFile(workspaceRoot, jobId);
}

/**
 * Build a status snapshot for a single job.
 */
export function buildSingleJobSnapshot(cwd, reference) {
  const workspaceRoot = resolveWorkspaceRoot(cwd);
  const jobs = listJobs(workspaceRoot);
  const job = jobs.find((j) => j.id === reference);

  if (!job) {
    throw new Error(`Job not found: ${reference}`);
  }

  return { workspaceRoot, job };
}

/**
 * Build a full status snapshot.
 */
export function buildStatusSnapshot(cwd, options = {}) {
  const workspaceRoot = resolveWorkspaceRoot(cwd);
  let jobs = sortJobsNewestFirst(listJobs(workspaceRoot));

  if (!options.all) {
    jobs = jobs.slice(0, DEFAULT_RECENT_JOBS_LIMIT);
  }

  return { workspaceRoot, jobs };
}

/**
 * Resolve a job that can be cancelled.
 */
export function resolveCancelableJob(cwd, reference) {
  const workspaceRoot = resolveWorkspaceRoot(cwd);
  const jobs = listJobs(workspaceRoot);

  if (reference) {
    const job = jobs.find((j) => j.id === reference);
    if (!job) {
      throw new Error(`Job not found: ${reference}`);
    }
    if (job.status !== "running" && job.status !== "queued") {
      throw new Error(`Job ${reference} is not running (status: ${job.status}).`);
    }
    return { workspaceRoot, job };
  }

  // Find the most recent running/queued job
  const active = sortJobsNewestFirst(jobs).find(
    (j) => j.status === "running" || j.status === "queued"
  );
  if (!active) {
    throw new Error("No active job to cancel.");
  }
  return { workspaceRoot, job: active };
}

/**
 * Resolve a job to show results for.
 */
export function resolveResultJob(cwd, reference) {
  const workspaceRoot = resolveWorkspaceRoot(cwd);
  const jobs = listJobs(workspaceRoot);

  if (reference) {
    const job = jobs.find((j) => j.id === reference);
    if (!job) {
      throw new Error(`Job not found: ${reference}`);
    }
    return { workspaceRoot, job };
  }

  // Find the most recent completed job
  const completed = sortJobsNewestFirst(jobs).find(
    (j) => j.status === "completed" || j.status === "failed"
  );
  if (!completed) {
    throw new Error("No completed job found. Run a review or task first.");
  }
  return { workspaceRoot, job: completed };
}
