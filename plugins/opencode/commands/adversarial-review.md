---
description: Run a steerable adversarial code review that challenges design decisions
argument-hint: '[--wait|--background] [--base <ref>] [--model <provider/model>] [focus text]'
disable-model-invocation: true
allowed-tools: Read, Glob, Grep, Bash(node:*), Bash(git:*), AskUserQuestion
---

Run an adversarial OpenCode review through the companion script.

Raw slash-command arguments:
`$ARGUMENTS`

Core constraint:
- This command is review-only.
- Do not fix issues, apply patches, or suggest that you are about to make changes.
- Your only job is to run the review and return OpenCode's output verbatim to the user.

Execution mode rules:
- Same as `/opencode:review` — check `--wait`, `--background`, or ask the user.
- Unlike `/opencode:review`, this command accepts extra focus text after the flags.

Foreground flow:
- Run:
```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/opencode-companion.mjs" adversarial-review $ARGUMENTS
```
- Return the command stdout verbatim.

Background flow:
- Launch with `Bash` in the background:
```typescript
Bash({
  command: `node "${CLAUDE_PLUGIN_ROOT}/scripts/opencode-companion.mjs" adversarial-review $ARGUMENTS`,
  description: "OpenCode adversarial review",
  run_in_background: true
})
```
- Tell the user: "OpenCode adversarial review started in the background. Check `/opencode:status` for progress."
