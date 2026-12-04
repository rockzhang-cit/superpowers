# Publishing

The published package is `dsh-superpowers-plugin`, versioned with the Superpowers
release its skills come from. It is not published by the Superpowers maintainers:
the npm package is a redistribution of obra/superpowers under MIT, and the skills
inside it are verbatim copies of this repository's `skills/` tree.

## One-time setup

```bash
npm login                       # publishes under your npm account
npm publish --access public     # unscoped packages are public by default
```

The package lives at `dist/dsh-plugin/`, not at the repository root, so publish
from there:

```bash
node .dsh-plugin/scripts/build-dsh-plugin.mjs
cd dist/dsh-plugin
npm pack --dry-run              # inspect what ships
npm publish
```

## What ships

`npm pack --dry-run` lists about 90 files: `package.json`, `index.js`,
`cordis.patch.yml`, `icon.svg`, `locale/en.json`, `locale/zh.json`,
`docs/DETAIL.md`, `README.md`, `LICENSE`, and the fifteen skill directories with
their `references/`.

Three of those are build outputs the repository root owns:

- `README.md` is `.dsh-plugin/README.md`, the page npm renders. The root
  README is the upstream project page and is not what a plugin user needs.
- `LICENSE` is the repository's MIT license. The skills are redistributed
  verbatim, so the notice has to travel with them.
- `package.json` is `.dsh-plugin/package.json`, stamped with the release version.

The build copies the last two from the repository root and fails if either is
missing, because `npm pack` silently drops a `files` entry that does not exist.

## Release checklist

1. `node .dsh-plugin/scripts/build-dsh-plugin.mjs`
2. `pwsh -NoProfile -File tests/dsh/run-tests.ps1` (or `bash tests/dsh/run-tests.sh`)
3. `cd dist/dsh-plugin && npm pack --dry-run`
4. `npm publish`
5. Install the published version into a clean profile and start a session with
   `Let's make a react todo list`; `brainstorming` must fire before any code.

## Versioning

`.version-bump.json` moves `.dsh-plugin/package.json` alongside the other
manifests, so a Superpowers release bump keeps the npm version in step.
