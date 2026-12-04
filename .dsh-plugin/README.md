# Superpowers for DeepSeek Harness

The [Superpowers](https://github.com/obra/superpowers) skills and bootstrap, packaged
as a native plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)
(DSH).

Superpowers gives an agent a complete software development methodology: brainstorming
before building, test-driven development, systematic debugging, writing and executing
plans, dispatching subagents, and verifying before claiming completion. This package
ships that methodology as fifteen skills plus a bootstrap that makes the agent reach
for them.

> **Unofficial port.** This package is not published by the Superpowers maintainers.
> The skills and the `using-superpowers` bootstrap are obra/superpowers under the MIT
> license, redistributed verbatim; see [LICENSE](./LICENSE). Issues with the DSH
> packaging belong here, issues with skill content belong upstream.

## Install

DSH installs plugins as bundles. With DSH running:

```
plugin_manager { action: "install_bundle", target: "dsh-superpowers-plugin@7.0.2" }
```

Then open a new session. That session's system prompt carries the `using-superpowers`
bootstrap, and all fifteen skills appear in the skill catalog.

To check the install worked, start a fresh session and send:

> Let's make a react todo list

A working install auto-triggers the `brainstorming` skill before any code is written.

### From a checkout instead

```
git clone https://github.com/rockzhang-cit/superpowers
cd superpowers
node .dsh-plugin/scripts/build-dsh-plugin.mjs
```

That writes a self-contained bundle to `dist/dsh-plugin/`, which installs by absolute
path:

```
plugin_manager { action: "install_bundle", target: "<absolute path>/dist/dsh-plugin" }
```

## What it does

- **Registers every skill** with DSH's skills service as a provider named
  `superpowers`, at rank 400, so a project-tier copy of a skill that lacks the DSH
  tool mapping cannot shadow it.
- **Contributes the bootstrap** as a system-prompt section named
  `superpowers:bootstrap` at order 50, between the deployment persona (0) and DSH's
  plan policy (500). The section text is computed per session: a session dispatched as
  a child agent renders an empty section, which DSH never admits into a prompt, so a
  subagent pays nothing for a bootstrap it is told to ignore.

DSH sends a section once and keeps it in the stable prefix of the prompt, so the
bootstrap costs nothing on later turns and returns by itself after a compaction.

The plugin has no runtime dependencies and imports only Node builtins.

## Versioning

The package version tracks the Superpowers release the skills came from, so
`dsh-superpowers-plugin@7.0.2` carries the skills of superpowers v7.0.2.

## License

MIT. The skills are Copyright (c) 2025 Jesse Vincent, redistributed under the license
in [LICENSE](./LICENSE).

## More

[docs/README.dsh.md](https://github.com/rockzhang-cit/superpowers/blob/main/docs/README.dsh.md)
covers the tool mapping, verification, updating, and uninstalling.
