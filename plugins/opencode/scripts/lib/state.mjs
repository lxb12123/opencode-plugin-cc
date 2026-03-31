import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
const STATE_DIR_NAME = ".opencode-companion";
const JOB_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

/**
 * Validate a job ID to prevent path traversal.
 */
function validateJobId(jobId) {
  if (!jobId || !JOB_ID_RE.test(jobId)) {
    throw new Error(`Invalid job ID: ${jobId}`);
  }
}

/**
 * Get the state directory for a workspace.
 */
export function getStateDir(workspaceRoot) {
  return path.join(workspaceRoot, STATE_DIR_NAME);
}

function ensureStateDir(workspaceRoot) {
  const dir = getStateDir(workspaceRoot);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function jobsFilePath(workspaceRoot) {
  return path.join(ensureStateDir(workspaceRoot), "jobs.json");
}

function jobFilePath(workspaceRoot, jobId) {
  validateJobId(jobId);
  return path.join(ensureStateDir(workspaceRoot), `job-${jobId}.json`);
}

function configFilePath(workspaceRoot) {
  return path.join(ensureStateDir(workspaceRoot), "config.json");
}

/**
 * Write JSON atomically: write to a temp file then rename.
 */
function writeJsonAtomic(filePath, data) {
  const tmp = `${filePath}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, filePath);
}

/**
 * Generate a unique job ID with a prefix.
 */
export function generateJobId(prefix = "job") {
  const rand = crypto.randomBytes(4).toString("hex");
  return `${prefix}-${rand}`;
}

/**
 * Read the jobs index.
 */
export function listJobs(workspaceRoot) {
  const fp = jobsFilePath(workspaceRoot);
  try {
    return JSON.parse(fs.readFileSync(fp, "utf8"));
  } catch {
    return [];
  }
}

/**
 * Upsert a job in the jobs index.
 */
export function upsertJob(workspaceRoot, job) {
  const jobs = listJobs(workspaceRoot);
  const idx = jobs.findIndex((j) => j.id === job.id);
  if (idx >= 0) {
    jobs[idx] = { ...jobs[idx], ...job };
  } else {
    jobs.push(job);
  }
  writeJsonAtomic(jobsFilePath(workspaceRoot), jobs);
}

/**
 * Write a full job file.
 */
export function writeJobFile(workspaceRoot, jobId, data) {
  ensureStateDir(workspaceRoot);
  writeJsonAtomic(jobFilePath(workspaceRoot, jobId), data);
}

/**
 * Read a full job file.
 */
export function readJobFile(workspaceRoot, jobId) {
  try {
    validateJobId(jobId);
    return JSON.parse(fs.readFileSync(jobFilePath(workspaceRoot, jobId), "utf8"));
  } catch {
    return null;
  }
}

/**
 * Read plugin config for a workspace.
 */
export function getConfig(workspaceRoot) {
  try {
    return JSON.parse(fs.readFileSync(configFilePath(workspaceRoot), "utf8"));
  } catch {
    return {};
  }
}

/**
 * Set a config key for a workspace.
 */
export function setConfig(workspaceRoot, key, value) {
  const config = getConfig(workspaceRoot);
  config[key] = value;
  ensureStateDir(workspaceRoot);
  writeJsonAtomic(configFilePath(workspaceRoot), config);
}
