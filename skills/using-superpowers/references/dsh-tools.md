# DSH Tool Mapping

Skills speak in actions ("dispatch a subagent", "create a todo", "read a file"). On DeepSeek Harness (DSH) these resolve to the tools below. If your actual tool list disagrees with this table, trust your tool list.

| Action skills request | DSH equivalent |
|----------------------|----------------|
| Read a file | `read` |
| Create a new file | `write` |
| Edit a file | `edit` |
| Run a shell command | `pwsh` |
| Search file contents | `grep` |
| Find files by name | `glob` |
| List files and subdirectories | `pwsh` with `Get-ChildItem`, or `glob` |
| Fetch a URL | `web_fetch` |
| Search the web | `web_search` |
| Invoke a skill | `skill` with the exact skill name (typing `/<skill-name>` also loads it) |
| Dispatch a subagent (`Subagent (general-purpose):` template) | `subagent` (fresh context) or `subagent_fork` (inherits this conversation) |
| Multiple parallel dispatches | Several `subagent` calls in one message; a `subagent` call returns as soon as the child starts |
| Collect a subagent's result | The completion notice arrives on its own; `job_output`/`wait_agent` only when blocked |
| Task tracking ("create a todo", "mark complete") | `todo_write`, which replaces the whole list on each call |
| Ask the user a question | `ask_user_question` |
| Present a finished deliverable | `present` |

Older Superpowers docs refer to `TodoWrite` — that is the task-tracking action above. `Task` is the subagent dispatch above.

## Instructions file

When a skill mentions "your instructions file", on DSH this is **`AGENTS.md`** in the project or workspace root; DSH also loads the user-level `~/.dsh/AGENTS.md`. Direct user instructions outrank both.

## Skill invocation

DSH has a native skill catalog and a built-in `skill` tool. Every Superpowers skill listed in the session catalog loads with:

```
skill({ name: "brainstorming" })
```

Do not read `skills/<name>/SKILL.md` by hand to invoke a skill — the `skill` tool returns the full body plus the skill's resource directory. Reading `SKILL.md` directly is only a fallback when the catalog does not list a skill you know exists.

The `using-superpowers` bootstrap is a system-prompt section (`superpowers:bootstrap`), so DSH renders it before the first turn and again after a compaction. It is already loaded: do not invoke it again.

## Subagent dispatch

`subagent` runs a task in a fresh context that does not see this conversation; `subagent_fork` inherits the completed turns so far. Both take a complete, self-contained prompt, because the child cannot see the parent's instructions beyond what the fork inherits.

- Fill every placeholder in a skill's dispatch template (`implementer-prompt.md`, `task-reviewer-prompt.md`, and so on) before dispatching.
- A dispatched child session does not receive the bootstrap: the `superpowers:bootstrap` section renders empty for it, so it costs the child nothing. Give the child whatever the task needs, in the prompt.
- A child's final message arrives as a completion notice. Do not poll for it: keep working on independent steps and the notice wakes you.
- Optionally pass `provider`, `model`, and `reasoning_effort` to route a child to a cheaper tier. When a skill's Model Selection rules set both a model and an effort, pass both.
- For wide fan-out (many independent files, angles, or verification passes), `workflow` runs a JavaScript script that orchestrates many subagents.
- If no subagent tool is available in the current profile, do the work inline rather than inventing a dispatch call, and tell your human partner the capability is missing.

## Task tracking

Use `todo_write` for checklist tracking. Create one todo per skill checklist item, keep exactly one `in_progress` entry while work remains, and mark each entry completed as soon as it is done. `todo_write` replaces the entire list on every call, so re-send finished items as `completed` rather than dropping them early.

## Verification and evidence

DSH keeps the session log as its only source of truth, and `verification-before-completion` applies unchanged: run the command, read its output, then claim success. A tool result that reports an error is an error even if the command's own exit code is zero.
