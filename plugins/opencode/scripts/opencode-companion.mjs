#!/usr/bin/env node

import { spawn } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { parseArgs, splitRawArgumentString } from "./lib/args.mjs";
import { getOpencodeAvailability, getOpencodeAuthStatus, runOpencodeReview, runOpencodeTask } from "./lib/opencode.mjs";
import { ensureGitRepository, resolveReviewTarget, collectReviewContext } from "./lib/git.mjs";
import { binaryAvailable, terminateProcessTree } from "./lib/process.mjs";
import {
  generateJobId,
  listJobs,
  upsertJob,
  writeJobFile,
} from "./lib/state.mjs";
import {
  buildSingleJobSnapshot,
  buildStatusSnapshot,
  readStoredJob,
  resolveCancelableJob,
  resolveResultJob,
} from "./lib/job-control.mjs";
import {
  appendLogLine,
  createJobLogFile,
  createJobRecord,
  createProgressReporter,
  createJobProgressUpdater,
  nowIso,
  runTrackedJob,
  SESSION_ID_ENV,
} from "./lib/tracked-jobs.mjs";
import { resolveWorkspaceRoot } from "./lib/workspace.mjs";
import {
  renderReviewResult,
  renderTaskResult,
  renderSetupReport,
  renderStatusReport,
  renderJobStatusReport,
  renderStoredJobResult,
  renderCancelReport,
} from "./lib/render.mjs";

const ROOT_DIR = path.resolve(fileURLToPath(new URL("..", import.meta.url)));

function printUsage() {
  console.log(
    [
      "Usage:",
      "  opencode-companion setup [--json]",
      "  opencode-companion review [--wait|--background] [--base <ref>] [--scope auto|working-tree|branch] [--model <provider/model>] [--variant <variant>]",
      "  opencode-companion adversarial-review [--wait|--background] [--base <ref>] [--model <provider/model>] [focus text]",
      "  opencode-companion task [--background] [--resume|--fresh] [--model <provider/model>] [--variant <variant>] [--agent <agent>] [prompt]",
      "  opencode-companion status [job-id] [--all] [--json]",
      "  opencode-companion result [job-id] [--json]",
      "  opencode-companion cancel [job-id] [--json]",
    ].join("\n")
  );
}

function outputResult(value, asJson) {
  if (asJson) {
    console.log(JSON.stringify(value, null, 2));
  } else {
    process.stdout.write(typeof value === "string" ? value : JSON.stringify(value, null, 2));
  }
}

function outputCommandResult(payload, rendered, asJson) {
  outputResult(asJson ? payload : rendered, asJson);
}

function normalizeArgv(argv) {
  if (argv.length === 1) {
    const [raw] = argv;
    if (!raw || !raw.trim()) return [];
    return splitRawArgumentString(raw);
  }
  return argv;
}

function parseCommandInput(argv, config = {}) {
  return parseArgs(normalizeArgv(argv), {
    ...config,
    aliasMap: { C: "cwd", ...(config.aliasMap ?? {}) },
  });
}

function resolveCommandCwd(options = {}) {
  return options.cwd ? path.resolve(process.cwd(), options.cwd) : process.cwd();
}

function resolveCommandWorkspace(options = {}) {
  return resolveWorkspaceRoot(resolveCommandCwd(options));
}

function shorten(text, limit = 96) {
  const normalized = String(text ?? "").trim().replace(/\s+/g, " ");
  if (!normalized) return "";
  if (normalized.length <= limit) return normalized;
  return `${normalized.slice(0, limit - 3)}...`;
}

function firstMeaningfulLine(text, fallback) {
  const line = String(text ?? "")
    .split(/\r?\n/)
    .map((v) => v.trim())
    .find(Boolean);
  return line ?? fallback;
}

// ─── Setup ───────────────────────────────────────────────────────────────

function buildSetupReport(cwd, actionsTaken = []) {
  const nodeStatus = binaryAvailable("node", ["--version"], { cwd });
  const npmStatus = binaryAvailable("npm", ["--version"], { cwd });
  const opencodeStatus = getOpencodeAvailability(cwd);
  const authStatus = getOpencodeAuthStatus(cwd);

  const nextSteps = [];
  if (!opencodeStatus.available) {
    nextSteps.push("Install OpenCode: `curl -fsSL https://opencode.ai/install | bash`");
  }
  if (opencodeStatus.available && !authStatus.configured) {
    nextSteps.push("Run `opencode` and use `/connect` to configure a provider, or set provider API keys as environment variables.");
  }

  return {
    ready: nodeStatus.available && opencodeStatus.available,
    node: nodeStatus,
    npm: npmStatus,
    opencode: opencodeStatus,
    auth: authStatus,
    actionsTaken,
    nextSteps,
  };
}

function handleSetup(argv) {
  const { options } = parseCommandInput(argv, {
    valueOptions: ["cwd"],
    booleanOptions: ["json"],
  });

  const cwd = resolveCommandCwd(options);
  const finalReport = buildSetupReport(cwd);
  outputResult(options.json ? finalReport : renderSetupReport(finalReport), options.json);
}

// ─── Review ──────────────────────────────────────────────────────────────

function buildReviewPrompt(context, focusText) {
  const lines = [
    "You are a senior code reviewer. Review the following code changes carefully.",
    "",
    `Review target: ${context.target.label}`,
    `Branch: ${context.branch}`,
    "",
  ];

  if (focusText) {
    lines.push(`Focus area: ${focusText}`, "");
  }

  lines.push(
    "Provide a thorough code review covering:",
    "- Bugs and logic errors",
    "- Security vulnerabilities",
    "- Performance issues",
    "- Code quality and maintainability",
    "- Missing edge cases",
    "",
    "Be specific and reference file names and line numbers where applicable.",
    "",
    "## Code Changes",
    "",
    "```diff",
    context.content,
    "```"
  );

  return lines.join("\n");
}

function buildAdversarialReviewPrompt(context, focusText) {
  const lines = [
    "You are a critical, adversarial code reviewer. Your job is to challenge the implementation and question design decisions.",
    "",
    `Review target: ${context.target.label}`,
    `Branch: ${context.branch}`,
    "",
  ];

  if (focusText) {
    lines.push(`Focus area: ${focusText}`, "");
  }

  lines.push(
    "Challenge the code on:",
    "- Is this the right approach? What alternatives exist?",
    "- What are the hidden assumptions and failure modes?",
    "- Are there race conditions, data loss risks, or rollback concerns?",
    "- What tradeoffs were made, and were they the right ones?",
    "- Would a simpler or safer design achieve the same goal?",
    "",
    "Be specific and reference file names and line numbers.",
    "",
    "## Code Changes",
    "",
    "```diff",
    context.content,
    "```"
  );

  return lines.join("\n");
}

function ensureOpencodeReady(cwd) {
  const status = getOpencodeAvailability(cwd);
  if (!status.available) {
    throw new Error(
      "OpenCode CLI is not installed. Install it with: curl -fsSL https://opencode.ai/install | bash"
    );
  }
}

async function executeReviewRun(request) {
  ensureOpencodeReady(request.cwd);
  ensureGitRepository(request.cwd);

  const target = resolveReviewTarget(request.cwd, {
    base: request.base,
    scope: request.scope,
  });

  const context = collectReviewContext(request.cwd, target);
  const focusText = request.focusText?.trim() ?? "";
  const reviewName = request.reviewName ?? "Review";

  const prompt =
    reviewName === "Adversarial Review"
      ? buildAdversarialReviewPrompt(context, focusText)
      : buildReviewPrompt(context, focusText);

  const result = await runOpencodeReview(request.cwd, {
    prompt,
    model: request.model,
    variant: request.variant,
    onProgress: request.onProgress,
  });

  const rendered = renderReviewResult(result, {
    reviewLabel: reviewName,
    targetLabel: target.label,
  });

  return {
    exitStatus: result.status,
    payload: {
      review: reviewName,
      target,
      status: result.status,
      stderr: result.stderr,
      stdout: result.reviewText,
    },
    rendered,
    summary: firstMeaningfulLine(result.reviewText, `${reviewName} completed.`),
    jobTitle: `OpenCode ${reviewName}`,
    jobClass: "review",
    targetLabel: target.label,
  };
}

// ─── Task ────────────────────────────────────────────────────────────────

async function executeTaskRun(request) {
  ensureOpencodeReady(request.cwd);

  const result = await runOpencodeTask(request.cwd, {
    prompt: request.prompt,
    model: request.model,
    variant: request.variant,
    agent: request.agent,
    continueSession: request.resumeLast,
    sessionId: request.sessionId,
    title: request.title,
    onProgress: request.onProgress,
  });

  const title = request.resumeLast ? "OpenCode Resume" : "OpenCode Task";
  const rendered = renderTaskResult(result, {
    title,
    jobId: request.jobId ?? null,
  });

  return {
    exitStatus: result.status,
    payload: {
      status: result.status,
      output: result.output,
      stderr: result.stderr,
    },
    rendered,
    summary: firstMeaningfulLine(result.output, `${title} finished.`),
    jobTitle: title,
    jobClass: "task",
  };
}

// ─── Job helpers ─────────────────────────────────────────────────────────

function createCompanionJob({ prefix, kind, title, workspaceRoot, jobClass, summary }) {
  return createJobRecord({
    id: generateJobId(prefix),
    kind,
    kindLabel: kind,
    title,
    workspaceRoot,
    jobClass,
    summary,
  });
}

function createTrackedProgress(job, options = {}) {
  const logFile = options.logFile ?? createJobLogFile(job.workspaceRoot, job.id, job.title);
  return {
    logFile,
    progress: createProgressReporter({
      stderr: Boolean(options.stderr),
      logFile,
      onEvent: createJobProgressUpdater(job.workspaceRoot, job.id),
    }),
  };
}

async function runForegroundCommand(job, runner, options = {}) {
  const { logFile, progress } = createTrackedProgress(job, {
    logFile: options.logFile,
    stderr: !options.json,
  });
  const execution = await runTrackedJob(job, () => runner(progress), { logFile });
  outputResult(options.json ? execution.payload : execution.rendered, options.json);
  if (execution.exitStatus !== 0) {
    process.exitCode = execution.exitStatus;
  }
  return execution;
}

function spawnDetachedWorker(cwd, jobId) {
  const scriptPath = path.join(ROOT_DIR, "scripts", "opencode-companion.mjs");
  let child;
  try {
    child = spawn(process.execPath, [scriptPath, "task-worker", "--cwd", cwd, "--job-id", jobId], {
      cwd,
      env: process.env,
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
  } catch (err) {
    throw new Error(`Failed to spawn background worker: ${err.message}`);
  }
  if (!child.pid) {
    throw new Error("Failed to spawn background worker: no PID assigned.");
  }
  child.unref();
  return child;
}

function enqueueBackgroundTask(cwd, job, request) {
  const { logFile } = createTrackedProgress(job);
  appendLogLine(logFile, "Queued for background execution.");

  const child = spawnDetachedWorker(cwd, job.id);
  const queuedRecord = {
    ...job,
    status: "queued",
    phase: "queued",
    pid: child.pid ?? null,
    logFile,
    request,
  };
  writeJobFile(job.workspaceRoot, job.id, queuedRecord);
  upsertJob(job.workspaceRoot, queuedRecord);

  return {
    payload: {
      jobId: job.id,
      status: "queued",
      title: job.title,
      summary: job.summary,
      logFile,
    },
    logFile,
  };
}

// ─── Command handlers ────────────────────────────────────────────────────

async function handleReview(argv, config = {}) {
  const { options, positionals } = parseCommandInput(argv, {
    valueOptions: ["base", "scope", "model", "variant", "cwd"],
    booleanOptions: ["json", "background", "wait"],
    aliasMap: { m: "model" },
  });

  const cwd = resolveCommandCwd(options);
  const workspaceRoot = resolveCommandWorkspace(options);
  const focusText = positionals.join(" ").trim();
  const reviewName = config.reviewName ?? "Review";

  const job = createCompanionJob({
    prefix: "review",
    kind: reviewName === "Adversarial Review" ? "adversarial-review" : "review",
    title: `OpenCode ${reviewName}`,
    workspaceRoot,
    jobClass: "review",
    summary: `${reviewName} of current changes`,
  });

  await runForegroundCommand(
    job,
    (progress) =>
      executeReviewRun({
        cwd,
        base: options.base,
        scope: options.scope,
        model: options.model,
        variant: options.variant,
        focusText,
        reviewName,
        onProgress: progress,
      }),
    { json: options.json }
  );
}

async function handleTask(argv) {
  const { options, positionals } = parseCommandInput(argv, {
    valueOptions: ["model", "variant", "agent", "cwd", "session"],
    booleanOptions: ["json", "background", "resume", "resume-last", "fresh", "continue"],
    aliasMap: { m: "model", s: "session" },
  });

  const cwd = resolveCommandCwd(options);
  const workspaceRoot = resolveCommandWorkspace(options);
  const prompt = positionals.join(" ").trim();
  const resumeLast = Boolean(options["resume-last"] || options.resume || options.continue);
  const fresh = Boolean(options.fresh);

  if (resumeLast && fresh) {
    throw new Error("Choose either --resume or --fresh.");
  }

  if (!prompt && !resumeLast) {
    throw new Error("Provide a prompt or use --resume to continue the last session.");
  }

  const title = resumeLast ? "OpenCode Resume" : "OpenCode Task";
  const job = createCompanionJob({
    prefix: "task",
    kind: "task",
    title,
    workspaceRoot,
    jobClass: "task",
    summary: shorten(prompt || "Continuing previous session"),
  });

  const request = {
    cwd,
    model: options.model ?? null,
    variant: options.variant ?? null,
    agent: options.agent ?? null,
    prompt,
    resumeLast,
    sessionId: options.session ?? null,
    title: prompt ? shorten(prompt, 60) : null,
    jobId: job.id,
  };

  if (options.background) {
    ensureOpencodeReady(cwd);
    const { payload } = enqueueBackgroundTask(cwd, job, request);
    const rendered = `${payload.title} started in the background as ${payload.jobId}. Check /opencode:status ${payload.jobId} for progress.\n`;
    outputCommandResult(payload, rendered, options.json);
    return;
  }

  await runForegroundCommand(
    job,
    (progress) =>
      executeTaskRun({
        ...request,
        onProgress: progress,
      }),
    { json: options.json }
  );
}

async function handleTaskWorker(argv) {
  const { options } = parseCommandInput(argv, {
    valueOptions: ["cwd", "job-id"],
  });

  if (!options["job-id"]) {
    throw new Error("Missing required --job-id for task-worker.");
  }

  const cwd = resolveCommandCwd(options);
  const workspaceRoot = resolveCommandWorkspace(options);
  const storedJob = readStoredJob(workspaceRoot, options["job-id"]);
  if (!storedJob) {
    throw new Error(`No stored job found for ${options["job-id"]}.`);
  }

  const request = storedJob.request;
  if (!request || typeof request !== "object") {
    throw new Error(`Stored job ${options["job-id"]} is missing its task request payload.`);
  }

  const { logFile, progress } = createTrackedProgress(
    { ...storedJob, workspaceRoot },
    { logFile: storedJob.logFile ?? null }
  );

  await runTrackedJob(
    { ...storedJob, workspaceRoot, logFile },
    () => executeTaskRun({ ...request, onProgress: progress }),
    { logFile }
  );
}

async function handleStatus(argv) {
  const { options, positionals } = parseCommandInput(argv, {
    valueOptions: ["cwd"],
    booleanOptions: ["json", "all"],
  });

  const cwd = resolveCommandCwd(options);
  const reference = positionals[0] ?? "";

  if (reference) {
    const snapshot = buildSingleJobSnapshot(cwd, reference);
    outputCommandResult(snapshot, renderJobStatusReport(snapshot.job), options.json);
    return;
  }

  const report = buildStatusSnapshot(cwd, { all: options.all });
  outputResult(options.json ? report : renderStatusReport(report), options.json);
}

function handleResult(argv) {
  const { options, positionals } = parseCommandInput(argv, {
    valueOptions: ["cwd"],
    booleanOptions: ["json"],
  });

  const cwd = resolveCommandCwd(options);
  const reference = positionals[0] ?? "";
  const { workspaceRoot, job } = resolveResultJob(cwd, reference);
  const storedJob = readStoredJob(workspaceRoot, job.id);
  outputCommandResult({ job, storedJob }, renderStoredJobResult(job, storedJob), options.json);
}

async function handleCancel(argv) {
  const { options, positionals } = parseCommandInput(argv, {
    valueOptions: ["cwd"],
    booleanOptions: ["json"],
  });

  const cwd = resolveCommandCwd(options);
  const reference = positionals[0] ?? "";
  const { workspaceRoot, job } = resolveCancelableJob(cwd, reference);
  const pidToKill = job.pid ?? Number.NaN;

  // Update state BEFORE killing the process to avoid race with runTrackedJob
  const completedAt = nowIso();
  const nextJob = {
    ...job,
    status: "cancelled",
    phase: "cancelled",
    pid: null,
    completedAt,
    errorMessage: "Cancelled by user.",
  };

  writeJobFile(workspaceRoot, job.id, nextJob);
  upsertJob(workspaceRoot, {
    id: job.id,
    status: "cancelled",
    phase: "cancelled",
    pid: null,
    errorMessage: "Cancelled by user.",
    completedAt,
  });

  terminateProcessTree(pidToKill);
  appendLogLine(job.logFile, "Cancelled by user.");

  outputCommandResult(
    { jobId: job.id, status: "cancelled", title: job.title },
    renderCancelReport(nextJob),
    options.json
  );
}

// ─── Main ────────────────────────────────────────────────────────────────

async function main() {
  const [subcommand, ...argv] = process.argv.slice(2);
  if (!subcommand || subcommand === "help" || subcommand === "--help") {
    printUsage();
    return;
  }

  switch (subcommand) {
    case "setup":
      handleSetup(argv);
      break;
    case "review":
      await handleReview(argv, { reviewName: "Review" });
      break;
    case "adversarial-review":
      await handleReview(argv, { reviewName: "Adversarial Review" });
      break;
    case "task":
      await handleTask(argv);
      break;
    case "task-worker":
      await handleTaskWorker(argv);
      break;
    case "status":
      await handleStatus(argv);
      break;
    case "result":
      handleResult(argv);
      break;
    case "cancel":
      await handleCancel(argv);
      break;
    default:
      throw new Error(`Unknown subcommand: ${subcommand}`);
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
