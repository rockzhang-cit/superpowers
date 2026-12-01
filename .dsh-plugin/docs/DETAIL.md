# Superpowers for DeepSeek Harness

Superpowers gives the agent a complete software development methodology and, more
importantly, makes it follow that methodology without being asked. This plugin
installs it into DeepSeek Harness (DSH) as a native bundle.

## What it installs

| Part | Effect |
| --- | --- |
| Skills | All Superpowers skills (`brainstorming`, `writing-plans`, `test-driven-development`, `systematic-debugging`, `subagent-driven-development`, `requesting-code-review`, …) are registered with DSH's skill registry, so they appear in the session skill catalog and load through the built-in `skill` tool. |
| Bootstrap | The `using-superpowers` skill is contributed as a system-prompt section named `superpowers:bootstrap`, so it is present from the first turn, survives compaction, and is not re-sent while its text is unchanged. It tells the agent to check for a relevant skill before any response, including clarifying questions. |
| Tool mapping | `skills/using-superpowers/references/dsh-tools.md` translates the actions skills ask for ("dispatch a subagent", "create a todo", "read a file") into real DSH tools. |

The bootstrap is a prompt section rather than a message: DSH sends a section once
and keeps it in the stable prefix of the prompt, where a per-step message would be
re-sent every turn and would break the cached prefix. A section is also rendered
verbatim, which keeps the indented list items in the tool mapping intact.

Subagent sessions do not receive the bootstrap at all: the section's text is
computed per session, and DSH never admits an empty section into the prompt. A
child dispatched for one implementation task therefore pays nothing for a
controller workflow it would only be told to ignore, and the parent reads the
bootstrap in full.

## Using it

Start a session and just ask for something: *"Let's make a react todo list"*.
The agent invokes `brainstorming` before writing any code. Type `/brainstorming`
to load a skill explicitly.

## Limitations

- The bootstrap section is rendered in the system prompt, so a profile configured
  to suppress the system prompt also loses the bootstrap. The plugin logs a
  warning instead of failing, and the skills keep working.
- Skills are copied into the bundle at build time; reinstalling is required to
  pick up changes made to the `skills/` directory of the Superpowers checkout.
