/**
 * Rendering helpers for human-readable output.
 */

export function renderSetupReport(report) {
  const lines = [];
  lines.push("# OpenCode Setup\n");

  if (report.ready) {
    lines.push("**Status:** Ready\n");
  } else {
    lines.push("**Status:** Not Ready\n");
  }

  lines.push(`- **Node.js:** ${report.node.available ? report.node.version : "Not found"}`);
  lines.push(`- **npm:** ${report.npm.available ? report.npm.version : "Not found"}`);
  lines.push(
    `- **OpenCode CLI:** ${report.opencode.available ? report.opencode.version : "Not installed"}`
  );

  if (report.actionsTaken.length > 0) {
    lines.push("\n**Actions taken:**");
    for (const action of report.actionsTaken) {
      lines.push(`- ${action}`);
    }
  }

  if (report.nextSteps.length > 0) {
    lines.push("\n**Next steps:**");
    for (const step of report.nextSteps) {
      lines.push(`- ${step}`);
    }
  }

  return lines.join("\n") + "\n";
}

export function renderReviewResult(result, options = {}) {
  const lines = [];
  const label = options.reviewLabel ?? "Review";
  const target = options.targetLabel ?? "changes";

  lines.push(`# OpenCode ${label}\n`);
  lines.push(`**Target:** ${target}\n`);

  if (result.status !== 0) {
    lines.push(`**Error** (exit ${result.status}):\n`);
    if (result.stderr) {
      lines.push("```");
      lines.push(result.stderr);
      lines.push("```\n");
    }
  }

  if (result.reviewText) {
    lines.push(result.reviewText);
  }

  return lines.join("\n") + "\n";
}

export function renderTaskResult(result, options = {}) {
  const lines = [];
  const title = options.title ?? "OpenCode Task";

  lines.push(`# ${title}\n`);

  if (options.jobId) {
    lines.push(`**Job:** ${options.jobId}\n`);
  }

  if (result.status !== 0 && result.stderr) {
    lines.push(`**Error** (exit ${result.status}):\n`);
    lines.push("```");
    lines.push(result.stderr);
    lines.push("```\n");
  }

  if (result.output) {
    lines.push(result.output);
  }

  return lines.join("\n") + "\n";
}

export function renderStatusReport(report) {
  const lines = [];
  lines.push("# OpenCode Jobs\n");

  if (report.jobs.length === 0) {
    lines.push("No jobs found.\n");
    return lines.join("\n");
  }

  for (const job of report.jobs) {
    const status = job.status ?? "unknown";
    const title = job.title ?? job.id;
    lines.push(`- **${title}** (${job.id}): ${status}`);
    if (job.summary) {
      lines.push(`  ${job.summary}`);
    }
  }

  return lines.join("\n") + "\n";
}

export function renderJobStatusReport(job) {
  const lines = [];
  const title = job.title ?? job.id;
  lines.push(`# ${title}\n`);
  lines.push(`- **Status:** ${job.status ?? "unknown"}`);
  lines.push(`- **ID:** ${job.id}`);

  if (job.summary) {
    lines.push(`- **Summary:** ${job.summary}`);
  }
  if (job.createdAt) {
    lines.push(`- **Created:** ${job.createdAt}`);
  }
  if (job.completedAt) {
    lines.push(`- **Completed:** ${job.completedAt}`);
  }
  if (job.errorMessage) {
    lines.push(`- **Error:** ${job.errorMessage}`);
  }

  return lines.join("\n") + "\n";
}

export function renderStoredJobResult(job, storedJob) {
  const lines = [];
  const title = job.title ?? job.id;
  lines.push(`# Result: ${title}\n`);
  lines.push(`- **Status:** ${job.status ?? "unknown"}`);
  lines.push(`- **ID:** ${job.id}`);

  if (storedJob?.sessionId) {
    lines.push(`- **Session:** ${storedJob.sessionId}`);
  }

  if (storedJob?.output) {
    lines.push(`\n${storedJob.output}`);
  } else if (storedJob?.result) {
    lines.push(`\n${typeof storedJob.result === "string" ? storedJob.result : JSON.stringify(storedJob.result, null, 2)}`);
  } else {
    lines.push("\nNo output stored for this job.");
  }

  return lines.join("\n") + "\n";
}

export function renderCancelReport(job) {
  return `Cancelled job ${job.id} (${job.title ?? "untitled"}).\n`;
}
