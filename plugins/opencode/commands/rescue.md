---
description: Delegate investigation or a task to OpenCode
argument-hint: "[--background|--wait] [--resume|--fresh] [--model <provider/model>] [--variant <variant>] [--agent <agent>] [what OpenCode should investigate or do]"
context: fork
allowed-tools: Bash(node:*)
---

Route this request to the `opencode:opencode-rescue` subagent.
The final user-visible response must be OpenCode's output verbatim.

Raw user request:
$ARGUMENTS

Execution mode:

- If the request includes `--background`, run the `opencode:opencode-rescue` subagent in the background.
- If the request includes `--wait`, run the `opencode:opencode-rescue` subagent in the foreground.
- If neither flag is present, default to foreground.
- `--background` and `--wait` are execution flags for Claude Code. Do not forward them to `task`.
- `--model`, `--variant`, and `--agent` are runtime-selection flags. Preserve them for the forwarded `task` call.
- If the request includes `--resume`, add `--resume` before routing.
- If the request includes `--fresh`, do not add `--resume`.
- If the user did not specify `--resume` or `--fresh`, default to starting a new session.

Operating rules:

- The subagent is a thin forwarder only. It should use one `Bash` call to invoke `node "${CLAUDE_PLUGIN_ROOT}/scripts/opencode-companion.mjs" task ...` and return that command's stdout as-is.
- Return the OpenCode companion stdout verbatim to the user.
- Do not paraphrase, summarize, rewrite, or add commentary before or after it.
- Do not ask the subagent to inspect files, monitor progress, poll status, or do follow-up work.
- If the user did not supply a request, ask what OpenCode should investigate or fix.
