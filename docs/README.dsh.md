# Superpowers for DeepSeek Harness

Complete guide for using Superpowers with [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH).

## Installation

DSH installs plugins as bundles. The port is published to npm as
[`dsh-superpowers-plugin`](https://www.npmjs.com/package/dsh-superpowers-plugin),
so installation is one call in a running DSH:

```
plugin_manager { action: "install_bundle", target: "dsh-superpowers-plugin@7.0.2" }
```

The package version tracks the Superpowers release the skills came from. Then
open a new session.

To install from this repository instead, build the bundle and install the built
directory by absolute path:

```bash
git clone https://github.com/rockzhang-cit/superpowers
cd superpowers
node .dsh-plugin/scripts/build-dsh-plugin.mjs
```

That writes a self-contained bundle to `dist/dsh-plugin/`. Install it:

```
plugin_manager { action: "install_bundle", target: "<absolute path>/dist/dsh-plugin" }
```

`plugin_manager` links the directory into the active profile, so run the build
again after `git pull` and reload the plugin row (see Updating). A registry
install is a copy rather than a link, so it is updated with the plugin page's
Update action or `plugin_manager` `update_bundle` instead.

Restart or open a new session. That session's system prompt carries the
`using-superpowers` bootstrap.

## How It Works

The DSH bundle lives in `.dsh-plugin/`, and the build script copies it plus the
shared `skills/` tree into `dist/dsh-plugin/`. That layout keeps `skills/` the
single source of truth: the bundle ships verbatim copies so that each skill's
`references/`, `prompts/`, and `templates/` subdirectories stay reachable, which
DSH's skill registry requires.

`index.js` does two things:

1. **Registers every skill** with DSH's `skills` service as a provider named
   `superpowers`. Each skill in `skills/*/SKILL.md` appears in the session skill
   catalog and loads through DSH's built-in `skill` tool.
2. **Contributes the bootstrap** as a system-prompt section named
   `superpowers:bootstrap` at order `50` (between the deployment persona at `0`
   and DSH's plan policy at `500`). The section text is the `using-superpowers`
   body plus the DSH tool mapping, wrapped in `<EXTREMELY_IMPORTANT>`. The text is
   computed per session: a session dispatched as a child agent renders an empty
   section, which DSH never admits into a prompt.

DSH sends a section once and keeps it in the stable prefix of the prompt, so the
bootstrap costs nothing on later turns and returns by itself after a compaction.
A section is also rendered verbatim, which matters here: a long message body can
be reflowed on the way to the model, and a reflow silently collapses the indented
list items in the tool-mapping table. If `systemPrompt` is not mounted in the
profile, the plugin still registers the skills and logs why the bootstrap is
missing instead of failing. The section is registered inside the plugin's effect
scope, so disabling the plugin retracts it.

Because the text is chosen per session rather than per registration, a subagent
session reads no bootstrap: one registration serves the whole profile, and the
child pays nothing for a controller workflow it would only be told to ignore.

Upgrading from a build that injected the bootstrap as a user message: the
registry entry keeps its id, so the package changes but the profile's bundle
list does not, and DSH does not reload it on its own. Run the `plugin_manager`
`set_plugin` call below once with `enabled: false` and once with `true`, then
open a new session. A session still carrying the old user-message copy carries
it until it ends; the two do not conflict, because the new one arrives as a
single `system` message whose `source.kind` is `system-prompt` with a
`superpowers:bootstrap` section.

The plugin has no runtime dependencies and imports only Node builtins.

## Tool Mapping

Skills describe actions instead of hard-coding one runtime's tool names. On DSH
these resolve to:

- "Read a file" / "write a file" / "edit a file" -> `read`, `write`, `edit`
- "Run a shell command" -> `pwsh`
- "Search file contents" -> `grep`
- "Find files by path or pattern" -> `glob`
- "Fetch a URL" / "search the web" -> `web_fetch`, `web_search`
- "Invoke a skill" -> DSH's native `skill` tool
- "Dispatch a subagent" -> `subagent` (fresh context) or `subagent_fork`
- "Create a todo" / "mark complete in todo list" -> `todo_write`
- "Ask the user" / "ask clarifying questions" -> `ask_user_question`
- "Present a deliverable" -> `present`

The full mapping, with dispatch and task-tracking guidance, lives at
`skills/using-superpowers/references/dsh-tools.md`. It is injected alongside the
bootstrap, and it is also readable from the skill's resource directory.

## Updating

A registry install is a copy of the published tarball, not a link to this
checkout. While the installed version is the latest on npm, open a new session:
DSH rebuilds the bootstrap from the new skills.

After a new version is published, update from the plugin page, or:

```
plugin_manager { action: "update_bundle", target: "dsh-superpowers-plugin" }
```

For a checkout install, rebuild the bundle, then reload the plugin row:

```bash
git pull
node .dsh-plugin/scripts/build-dsh-plugin.mjs
```

```
plugin_manager { action: "set_plugin", target: "include:superpowers", enabled: true }
```

`include:superpowers` is the row id `list_plugins` reports; the bare package name
`superpowers` is rejected as an unknown plugin. If the files changed but DSH
keeps running the previous build, toggle the row instead: the same call with
`enabled: false`, then with `enabled: true`.

The bundle links the built directory, so skills are snapshotted at build time: a
`git pull` alone does not change what DSH sees. If you skip the rebuild, the
plugin keeps serving the previous skill set.

## Publishing

```bash
node .dsh-plugin/scripts/build-dsh-plugin.mjs
cd dist/dsh-plugin
npm pack --dry-run          # inspect what ships
npm publish
```

`npm publish` runs from `dist/dsh-plugin/`, not the repository root: the bundle
is the published artifact, and it carries its own `package.json`, `README.md`,
and `LICENSE`. [RELEASING.dsh.md](RELEASING.dsh.md) covers the release checklist
and what the tarball contains.

## Verification

Run the plugin's tests:

```bash
bash tests/dsh/run-tests.sh
```

On Windows, `pwsh -File tests/dsh/run-tests.ps1`.

Then check a live session: ask "What are your superpowers?" and confirm the
model can list the skills and recognizes `using-superpowers` as already loaded.

To verify the bootstrap itself rather than take it on trust, audit the session
log, which is DSH's durable record of what it sent:

```bash
node .dsh-plugin/scripts/audit-session-bootstrap.mjs <session.v4.jsonl.zstd>
```

It prints every copy of the bootstrap it finds with the role it was sent under,
its length, and whether each probe string of the tool mapping survived, then
exits non-zero if any copy is incomplete. A healthy session shows one copy per
`system` message with `sections=superpowers:bootstrap` and `probes=5/5`.

## Skill Precedence

DSH merges every skill provider and lets nearer layers win by name. Project
skills outrank the plugin; a copy of the same skill in `<project>/.dsh/skills`,
`<project>/.agents/skills`, or `~/.agents/skills` therefore shadows this plugin's
copy, including its `dsh-tools.md` mapping. If a DSH skill appears to have no
tool mapping, check for such a copy and remove it.

## Uninstalling

```
plugin_manager { action: "remove_bundle", target: "dsh-superpowers-plugin" }
```

A checkout install is a link to a directory outside this repository, so deleting
the clone does not remove the plugin on its own. If you move or delete the
checkout, remove the bundle first.
