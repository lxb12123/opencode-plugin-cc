import { execFileSync } from "node:child_process";

function git(args, cwd) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 30_000,
  }).trim();
}

/**
 * Ensure the given directory is inside a git repository.
 */
export function ensureGitRepository(cwd) {
  try {
    git(["rev-parse", "--is-inside-work-tree"], cwd);
  } catch {
    throw new Error("Not inside a git repository.");
  }
}

/**
 * Get the repository root.
 */
export function getRepoRoot(cwd) {
  return git(["rev-parse", "--show-toplevel"], cwd);
}

/**
 * Get the current branch name.
 */
export function getCurrentBranch(cwd) {
  try {
    return git(["symbolic-ref", "--short", "HEAD"], cwd);
  } catch {
    return git(["rev-parse", "--short", "HEAD"], cwd);
  }
}

/**
 * Resolve a review target based on options.
 *
 * Returns { mode, baseRef, label }
 */
export function resolveReviewTarget(cwd, options = {}) {
  const base = options.base ?? null;
  const scope = options.scope ?? "auto";

  if (base || scope === "branch") {
    const baseRef = base || guessDefaultBranch(cwd);
    return {
      mode: "branch",
      baseRef,
      label: `branch diff against ${baseRef}`,
    };
  }

  return {
    mode: "working-tree",
    baseRef: null,
    label: "uncommitted changes",
  };
}

/**
 * Guess the default branch name.
 */
function guessDefaultBranch(cwd) {
  for (const candidate of ["main", "master"]) {
    try {
      git(["rev-parse", "--verify", candidate], cwd);
      return candidate;
    } catch {
      // try next
    }
  }
  return "main";
}

/**
 * Collect the diff content for a review target.
 */
export function collectReviewContext(cwd, target) {
  const repoRoot = getRepoRoot(cwd);
  const branch = getCurrentBranch(cwd);

  let diff;
  if (target.mode === "branch") {
    diff = git(["diff", `${target.baseRef}...HEAD`], cwd);
  } else {
    // Both staged and unstaged
    const staged = git(["diff", "--cached"], cwd);
    const unstaged = git(["diff"], cwd);
    diff = [staged, unstaged].filter(Boolean).join("\n");

    // Also include untracked files list
    const untracked = git(["ls-files", "--others", "--exclude-standard"], cwd);
    if (untracked) {
      diff += `\n\n# Untracked files:\n${untracked}`;
    }
  }

  return {
    repoRoot,
    branch,
    target,
    content: diff || "(no changes detected)",
    summary: target.label,
  };
}
