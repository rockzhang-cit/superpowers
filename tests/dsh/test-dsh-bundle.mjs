import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'

import { buildDshPlugin, defaultOutDir, repoRoot } from '../../.dsh-plugin/scripts/build-dsh-plugin.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))

async function loadPlugin(outDir) {
  return import(`${pathToFileURL(resolve(outDir, 'index.js')).href}?cachebust=${Date.now()}-${Math.random()}`)
}

function createFakeContext() {
  const providers = []
  const sections = []
  return {
    providers,
    sections,
    ctx: {
      effect(callback) {
        return callback()
      },
      skills: {
        registerProvider(create) {
          providers.push(create({ signal: new AbortController().signal, invalidate() {} }))
          return () => {}
        },
      },
      systemPrompt: {
        section(section) {
          sections.push(section)
          return () => {}
        },
      },
      logger: { info() {}, warn() {} },
    },
  }
}

test('build produces a self-contained DSH bundle from the shared skills', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'superpowers-dsh-'))
  const bundle = resolve(outDir, 'plugin')
  try {
    const result = await buildDshPlugin({ outDir: bundle })
    const version = JSON.parse(await readFile(resolve(repoRoot, 'package.json'), 'utf8')).version
    assert.equal(result.version, version)

    for (const file of [
      'package.json',
      'cordis.patch.yml',
      'index.js',
      'icon.svg',
      'README.md',
      'LICENSE',
      'locale/en.json',
      'locale/zh.json',
      'docs/DETAIL.md',
      'skills/using-superpowers/SKILL.md',
      'skills/using-superpowers/references/dsh-tools.md',
      'skills/brainstorming/SKILL.md',
    ]) {
      assert.ok(existsSync(resolve(bundle, file)), `${file} must be in the bundle`)
    }

    const source = await readFile(resolve(repoRoot, 'skills/using-superpowers/SKILL.md'), 'utf8')
    const copied = await readFile(resolve(bundle, 'skills/using-superpowers/SKILL.md'), 'utf8')
    assert.equal(copied, source, 'skills are copied verbatim from the source of truth')

    const manifest = JSON.parse(await readFile(resolve(bundle, 'package.json'), 'utf8'))
    assert.equal(manifest.version, version)
    assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
    assert.match(await readFile(resolve(bundle, 'cordis.patch.yml'), 'utf8'), /name: 'superpowers'/)
  } finally {
    await rm(outDir, { recursive: true, force: true })
  }
})

test('the built bundle registers every skill with the DSH skill registry', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'superpowers-dsh-'))
  const bundle = resolve(outDir, 'plugin')
  try {
    await buildDshPlugin({ outDir: bundle })
    const mod = await loadPlugin(bundle)
    const { ctx, providers } = createFakeContext()
    mod.apply(ctx, {})

    assert.equal(providers.length, 1)
    const provider = providers[0]
    assert.equal(provider.name, 'superpowers')

    const candidates = await provider.list({})
    const names = candidates.map(candidate => candidate.name).sort()
    assert.equal(names.length, 15, `expected 15 skills, got ${names.join(', ')}`)
    assert.deepEqual(names, [
      'brainstorming', 'diagnosing-superpowers', 'dispatching-parallel-agents', 'executing-plans',
      'finishing-a-development-branch', 'receiving-code-review', 'requesting-code-review',
      'subagent-driven-development', 'systematic-debugging', 'test-driven-development',
      'using-git-worktrees', 'using-superpowers', 'verification-before-completion', 'writing-plans',
      'writing-skills',
    ])

    for (const candidate of candidates) {
      assert.equal(candidate.provider, 'superpowers', `${candidate.name}: provider`)
      assert.equal(candidate.source, 'superpowers', `${candidate.name}: source`)
      assert.ok(candidate.description.length > 0, `${candidate.name}: description`)
      assert.deepEqual(candidate.invocation, { modelInvocable: true, userInvocable: true })
      const definition = await provider.get(candidate, {})
      assert.equal(definition.name, candidate.name)
      assert.ok(definition.content.length > 0, `${candidate.name}: content`)
      assert.equal(definition.content.startsWith('---'), false, `${candidate.name}: frontmatter stripped`)
    }
  } finally {
    await rm(outDir, { recursive: true, force: true })
  }
})

test('the built bundle contributes the bootstrap as a system-prompt section', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'superpowers-dsh-'))
  const bundle = resolve(outDir, 'plugin')
  try {
    await buildDshPlugin({ outDir: bundle })
    const mod = await loadPlugin(bundle)
    const { ctx, sections } = createFakeContext()
    mod.apply(ctx, {})

    assert.equal(sections.length, 1)
    const [section] = sections
    assert.equal(section.name, 'superpowers:bootstrap')
    assert.equal(section.order, 50)
    assert.equal(section.interpolate, false)
    // The section is a per-session provider: a top-level session reads the
    // whole bootstrap, a dispatched child reads an empty section.
    const text = section.text({ session: { header: { version: 4, id: 'root', createdAt: '2026-01-01T00:00:00.000Z' } } })
    assert.match(text, /^<EXTREMELY_IMPORTANT>/)
    assert.match(text, /superpowers:using-superpowers bootstrap for dsh/)
    assert.match(text, /## The Rule/)
    assert.match(text, /# DSH Tool Mapping/)
    assert.match(text, /`todo_write`/)
    assert.match(text, /<\/EXTREMELY_IMPORTANT>$/)
    const child = section.text({
      session: { header: { version: 4, id: 'child', createdAt: '2026-01-01T00:00:00.000Z', origin: 'subagent', delegationDepth: 1 } },
    })
    assert.equal(child.trim(), '', 'a dispatched child must not pay for the bootstrap')

    // The section must carry the shipped reference verbatim: a rendering path that
    // collapses whitespace would silently drop indented list items.
    const mapping = await readFile(resolve(bundle, 'skills/using-superpowers/references/dsh-tools.md'), 'utf8')
    assert.ok(text.includes(mapping.trim()), 'the shipped tool mapping must appear verbatim')
  } finally {
    await rm(outDir, { recursive: true, force: true })
  }
})

test('the repository build directory is up to date', async () => {
  // A stale dist/ silently ships stale skills. Rebuild into a temp directory and
  // compare the skill bodies with what is checked in under dist/.
  if (!existsSync(defaultOutDir)) {
    // Not built in this checkout; nothing to compare.
    return
  }
  const fresh = await mkdtemp(join(tmpdir(), 'superpowers-dsh-'))
  try {
    await buildDshPlugin({ outDir: join(fresh, 'plugin') })
    for (const skill of ['using-superpowers/SKILL.md', 'using-superpowers/references/dsh-tools.md', 'brainstorming/SKILL.md']) {
      const built = await readFile(resolve(defaultOutDir, 'skills', skill), 'utf8')
      const expected = await readFile(resolve(fresh, 'plugin', 'skills', skill), 'utf8')
      assert.equal(built, expected, `dist/dsh-plugin/skills/${skill} is stale; rerun the build`)
    }
  } finally {
    await rm(fresh, { recursive: true, force: true })
  }
})
