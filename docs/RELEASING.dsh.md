# Publishing

The published package is `dsh-superpowers-plugin`, versioned with the Superpowers
release its skills come from. It is not published by the Superpowers maintainers:
the npm package is a redistribution of obra/superpowers under MIT, and the skills
inside it are verbatim copies of this repository's `skills/` tree.

## Publishing from GitHub Actions

`.github/workflows/publish-dsh-plugin.yml` publishes the package when a `v*` tag
is pushed. It builds the plugin, runs the plugin tests and the frontmatter check,
refuses to publish when the tag and the package version disagree, then publishes
with npm's Trusted Publishing: GitHub's OIDC identity is exchanged for a
short-lived publish credential, so the repository stores no long-lived npm token.

The workflow belongs to the fork that publishes the package. It must not be
proposed upstream, where this package is not published and the tag namespace
belongs to the Superpowers release process.

**One-time setup, once per package:**

1. On npmjs.com, open the package's Settings → Trusted Publisher and add a GitHub
   Actions publisher for this repository (`rockzhang-cit/superpowers`), the
   workflow filename `publish-dsh-plugin.yml`, and the environment `npm` if you
   choose to use one.
2. On the first run, npm may require a one-time password to enable publishing for
   the package. Approve it from the link the workflow logs.

**Cutting a release:**

```bash
scripts/bump-version.sh 7.0.3        # moves .version-bump.json's files, .dsh-plugin/package.json included
git commit -am "Release v7.0.3"
git tag v7.0.3
git push fork main --tags
```

The tag must match `.dsh-plugin/package.json`'s version: `bump-version.sh` keeps
them in step, and the workflow fails loudly rather than publishing a package whose
version does not match its tag.

`workflow_dispatch` runs the same build, tests and `npm pack --dry-run` without
publishing, so a broken build is visible before a tag exists. Turn off its
`dry-run` input only when you need to publish from a branch, which is not part of
the normal release path.

## Publishing by hand

Publishing from a workstation still works, and needs the two-factor one-time
password that `npm publish` prompts for:

```bash
node .dsh-plugin/scripts/build-dsh-plugin.mjs
cd dist/dsh-plugin
npm pack --dry-run              # inspect what ships
npm publish --access public
```

The package lives at `dist/dsh-plugin/`, not at the repository root, so publish
from there.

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

1. `scripts/bump-version.sh <version>`, commit, tag `v<version>`, push the tag:
   the workflow does the rest.
2. By hand, or when the workflow cannot run: `node
   .dsh-plugin/scripts/build-dsh-plugin.mjs`, then `pwsh -NoProfile -File
   tests/dsh/run-tests.ps1` (or `bash tests/dsh/run-tests.sh`), then `cd
   dist/dsh-plugin && npm pack --dry-run && npm publish --access public`.
3. Install the published version into a clean profile and start a session with
   `Let's make a react todo list`; `brainstorming` must fire before any code.

## Versioning

`.version-bump.json` moves `.dsh-plugin/package.json` alongside the other
manifests, so a Superpowers release bump keeps the npm version in step.
