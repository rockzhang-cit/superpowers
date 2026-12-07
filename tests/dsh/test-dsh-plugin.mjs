import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(__dirname, '../..')
const pluginDir = resolve(repoRoot, '.dsh-plugin')
const pluginIndex = resolve(pluginDir, 'index.js')
const dshToolsPath = resolve(repoRoot, 'skills/using-superpowers/references/dsh-tools.md')

/**
 * Import the plugin fresh so module-level state never leaks between tests.
 */
async function loadPlugin() {
  return import(`${pathToFileURL(pluginIndex).href}?cachebust=${Date.now()}-${Math.random()}`)
}

/** A session object shaped like the one DSH hands to an assembly. */
function sessionWith(header) {
  return { header: { version: 4, id: 'session-under-test', createdAt: '2026-01-01T00:00:00.000Z', ...header } }
}

/**
 * Render a registered section the way DSH assembles it: evaluate a text
 * provider with the assembly context, then trim the result.
 */
function renderFor(section, session) {
  const text = typeof section.text === 'function' ? section.text({ session }) : section.text
  return text.trim()
}

/** A fake Cordis context that records what the plugin registers. */
function createFakeContext({ withSystemPrompt = true, withEffect = true } = {}) {
  const providers = []
  const sections = []
  const warnings = []
  const disposals = []
  const ctx = {
    logger: { info: () => {}, warn: message => warnings.push(message) },
    skills: {
      registerProvider(create) {
        providers.push(create({ signal: new AbortController().signal, invalidate() {} }))
        return () => {}
      },
    },
  }
  if (withEffect) {
    /** Cordis effect scope: run the callback and keep its disposer. */
    ctx.effect = (callback) => {
      const dispose = callback()
      disposals.push(dispose)
      return dispose
    }
  }
  if (withSystemPrompt) {
    ctx.systemPrompt = {
      section(section) {
        sections.push(section)
        return () => {}
      },
    }
  }
  return { ctx, providers, sections, warnings, disposals }
}

/**
 * Materialize a minimal plugin root: an `index.js` copy plus a `skills/`
 * directory, so root resolution can be exercised without the full build.
 */
async function createFixture({ withSkill = true } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'superpowers-dsh-'))
  await mkdir(join(root, 'skills', 'using-superpowers'), { recursive: true })
  if (withSkill) {
    await writeFile(
      join(root, 'skills', 'using-superpowers', 'SKILL.md'),
      '---\nname: using-superpowers\ndescription: test fixture\n---\n\nThe fixture body.\n',
      'utf8',
    )
  }
  return root
}

test('plugin declares the skills inject and the bundle metadata DSH requires', async () => {
  const mod = await loadPlugin()
  assert.equal(typeof mod.apply, 'function')
  assert.deepEqual(mod.inject, ['skills', 'systemPrompt'])

  const pkg = JSON.parse(readFileSync(resolve(pluginDir, 'package.json'), 'utf8'))
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.exports['./icon'], './icon.svg')
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json')
  for (const required of ['index.js', 'cordis.patch.yml', 'locale', 'docs', 'skills']) {
    assert.ok(pkg.files.includes(required), `package.json files must list ${required}`)
  }
  for (const file of ['locale/en.json', 'locale/zh.json', 'icon.svg', 'docs/DETAIL.md', 'README.md']) {
    assert.ok(existsSync(resolve(pluginDir, file)), `${file} must exist`)
  }
  for (const locale of ['en', 'zh']) {
    const meta = JSON.parse(readFileSync(resolve(pluginDir, `locale/${locale}.json`), 'utf8'))
    assert.ok(String(meta.meta.title).length > 0, `${locale}.json needs meta.title`)
    assert.ok(String(meta.meta.description).length > 0, `${locale}.json needs meta.description`)
    assert.ok(existsSync(resolve(pluginDir, String(meta.meta.detail))), `${locale}.json meta.detail must resolve`)
  }
  // The published package ships the upstream skills verbatim, so npm must accept
  // it: a private manifest is refused outright, and the license text has to travel
  // with the MIT-licensed content.
  assert.notEqual(pkg.private, true, 'npm refuses to publish a private package')
  assert.equal(pkg.license, 'MIT')
  assert.ok(pkg.files.includes('LICENSE'), 'the MIT notice must ship with the skills')
  assert.equal(typeof pkg.repository?.url, 'string')
  assert.equal(typeof pkg.description, 'string')
})

test('the bundle patch loads the plugin by a path relative to itself', async () => {
  // A bare name makes DSH resolve a package it did not get from the
  // installation, which fails with "cannot find package 'superpowers'" and
  // leaves the row inactive. Only a relative or absolute name is anchored
  // beside the patch file, so the row keeps working from a link to a checkout
  // and from an extracted npm package alike.
  const text = readFileSync(resolve(pluginDir, 'cordis.patch.yml'), 'utf8')
  // Match the row, not every `name:`-looking line: a comment quotes the broken
  // form, and a trailing comment must not end up inside the value.
  const rows = [...text.matchAll(/^\s*-\s*id:[\s\S]*?^\s*name:\s*(.+?)\s*$/gm)].map(match =>
    match[1].replace(/^['"]|['"]$/g, '').replace(/\s+#.*$/, '').trim(),
  )

  assert.deepEqual(rows, ['./index.js'], 'the patch must name its own entry file')
  assert.ok(existsSync(resolve(pluginDir, 'index.js')), './index.js must resolve beside the patch')
  assert.ok(/^\s*-\s*id:\s*superpowers\s*$/m.test(text), 'the row keeps the stable id')
})

test('bootstrap content is the using-superpowers body plus the dsh mapping', async () => {
  const mod = await loadPlugin()
  const fixture = await createFixture()
  try {
    const { loadBootstrap } = mod.__testing
    const bootstrap = loadBootstrap(resolve(fixture))
    assert.ok(bootstrap, 'bootstrap should load')
    assert.match(bootstrap, /^<EXTREMELY_IMPORTANT>/)
    assert.match(bootstrap, /superpowers:using-superpowers bootstrap for dsh/)
    assert.match(bootstrap, /The fixture body\./)
    assert.equal(bootstrap.includes('name: using-superpowers'), false, 'frontmatter must be stripped')
    // No dsh-tools.md in the fixture, so the built-in fallback mapping is used.
    assert.match(bootstrap, /DSH tool mapping/)
    assert.match(bootstrap, /<\/EXTREMELY_IMPORTANT>$/)
  } finally {
    await rm(fixture, { recursive: true, force: true })
  }
})

test('the plugin registers exactly one bootstrap section at the reserved order', async () => {
  const mod = await loadPlugin()
  const { BOOTSTRAP_ORDER, BOOTSTRAP_SECTION } = mod.__testing
  const { ctx, sections, warnings, disposals } = createFakeContext()
  mod.apply(ctx, { root: repoRoot })

  assert.equal(sections.length, 1, 'exactly one bootstrap section')
  const [section] = sections
  assert.equal(section.name, BOOTSTRAP_SECTION)
  assert.equal(section.order, BOOTSTRAP_ORDER)
  // Text is a provider so one registration can serve a parent and its children
  // differently; DSH evaluates it per assembly.
  assert.equal(typeof section.text, 'function', 'text is evaluated per session')
  assert.equal(section.interpolate, false, 'bootstrap prose must not be interpolated')
  // DSH reserves -1000 for the harness identity, 0 for the persona prefix and
  // 500 upward for plan policy and tool definitions: sit between them.
  assert.ok(section.order > 0 && section.order < 500, 'order must follow the persona and precede the policies')
  assert.deepEqual(warnings, [])
  // Registered inside an effect scope, so disabling the plugin retracts the
  // section instead of leaving a stale bootstrap in the system prompt.
  assert.equal(disposals.length, 1, 'the section is registered in an effect scope')
  assert.equal(typeof disposals[0], 'function', 'the effect returns a disposer')
})

test('the section carries the shipped tool mapping, not the fallback', async () => {
  const mod = await loadPlugin()
  const { ctx, sections } = createFakeContext()
  mod.apply(ctx, { root: repoRoot })

  const shipped = mod.__testing.loadBootstrap(repoRoot)
  assert.ok(shipped)
  const rendered = renderFor(sections[0], sessionWith({}))
  assert.equal(rendered, shipped, 'section text is the bootstrap loaded from the shipped skills')
  assert.match(rendered, /^<EXTREMELY_IMPORTANT>/)
  // The shipped reference file is appended verbatim, so its mapping table must
  // be present: the fallback would only be used if the file were missing.
  assert.equal(rendered.includes(readFileSync(dshToolsPath, 'utf8').trim()), true)
  assert.match(rendered, /\| Action skills request \| DSH equivalent \|/)
})

test('a top-level session reads the whole bootstrap', async () => {
  const mod = await loadPlugin()
  const { ctx, sections } = createFakeContext()
  mod.apply(ctx, { root: repoRoot })

  const bootstrap = mod.__testing.loadBootstrap(repoRoot)
  assert.equal(renderFor(sections[0], sessionWith({})), bootstrap)
  // A resumed root keeps its own header fields; it is still not a child.
  assert.equal(renderFor(sections[0], sessionWith({ delegationDepth: 0 })), bootstrap)
})

test('a child session renders an empty section so no bootstrap is admitted', async () => {
  const mod = await loadPlugin()
  const { ctx, sections } = createFakeContext()
  mod.apply(ctx, { root: repoRoot })

  // DSH marks a dispatched child on the session header. An empty section is
  // skipped by admission, so the child pays nothing for a bootstrap that its
  // own <SUBAGENT-STOP> tells it to ignore.
  assert.equal(renderFor(sections[0], sessionWith({ origin: 'subagent', delegationDepth: 1 })), '')
  assert.equal(renderFor(sections[0], sessionWith({ parentSession: 'session-parent', delegationDepth: 1 })), '')
  // A missing session (registry-only presentation) is not a child.
  assert.match(renderFor(sections[0], undefined), /^<EXTREMELY_IMPORTANT>/)
})

test('isChildSession follows the documented header fields', async () => {
  const mod = await loadPlugin()
  const { isChildSession } = mod.__testing
  assert.equal(isChildSession(sessionWith({})), false)
  assert.equal(isChildSession(sessionWith({ delegationDepth: 0 })), false)
  assert.equal(isChildSession(sessionWith({ origin: 'subagent' })), true)
  assert.equal(isChildSession(sessionWith({ parentSession: 'session-parent' })), true)
  assert.equal(isChildSession(undefined), false)
  assert.equal(isChildSession({}), false)
})

test('a plugin root without the skill registers no section and still loads', async () => {
  const mod = await loadPlugin()
  const fixture = await createFixture({ withSkill: false })
  try {
    const { ctx, providers, sections, warnings } = createFakeContext()
    mod.apply(ctx, { root: fixture })
    assert.equal(providers.length, 0, 'no skills, no provider')
    assert.equal(sections.length, 0, 'no bootstrap without the skill file')
    assert.equal(warnings.length, 1)
    assert.match(warnings[0], /using-superpowers is missing/)
  } finally {
    await rm(fixture, { recursive: true, force: true })
  }
})

test('a profile without systemPrompt degrades to no bootstrap instead of failing', async () => {
  const mod = await loadPlugin()
  const { ctx, providers, sections, warnings } = createFakeContext({ withSystemPrompt: false })
  mod.apply(ctx, { root: repoRoot })
  assert.equal(sections.length, 0, 'no section without the service')
  assert.equal(providers.length, 1, 'skills still register')
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /systemPrompt is not mounted/)
})

test('a context without an effect scope still registers the section', async () => {
  const mod = await loadPlugin()
  const { ctx, sections, warnings } = createFakeContext({ withEffect: false })
  // A host that hands the plugin a bare sandbox (the probe scripts do) has no
  // effect scope; the section must still arrive rather than be skipped.
  mod.apply(ctx, { root: repoRoot })
  assert.equal(sections.length, 1)
  assert.deepEqual(warnings, [])
})

test('frontmatter stripping matches the other harnesses', async () => {
  const mod = await loadPlugin()
  const { stripFrontmatter, readFrontmatter } = mod.__testing
  assert.equal(stripFrontmatter('---\nname: x\ndescription: y\n---\n\nbody\n'), 'body')
  assert.equal(stripFrontmatter('---\r\nname: x\r\n---\r\nbody'), 'body')
  assert.equal(stripFrontmatter('no frontmatter'), 'no frontmatter')

  const fields = readFrontmatter(
    '---\nname: using-superpowers\ndescription: "Use when starting any conversation - includes: jargon"\n---\nbody',
  )
  assert.equal(fields.name, 'using-superpowers')
  assert.equal(fields.description, 'Use when starting any conversation - includes: jargon')
})

test('dsh tools reference documents the real dsh tools', async () => {
  assert.ok(existsSync(dshToolsPath), 'dsh-tools.md should exist')
  const text = readFileSync(dshToolsPath, 'utf8')

  // Assert against the mapping-table rows only: the prose names the same tools,
  // so matching the whole file would still pass if the table were deleted.
  const rows = text.split('\n').filter(line => line.startsWith('|'))
  for (const tool of ['`read`', '`write`', '`edit`', '`pwsh`', '`grep`', '`glob`', '`web_fetch`', '`web_search`', '`skill`']) {
    assert.ok(rows.some(row => row.includes(tool)), `mapping table must map ${tool}`)
  }
  assert.ok(rows.some(row => /subagent/i.test(row)), 'mapping table documents subagent dispatch')
  assert.ok(rows.some(row => /todo/i.test(row)), 'mapping table documents task tracking')
})

test('using-superpowers points at the dsh reference file', async () => {
  const skill = readFileSync(resolve(repoRoot, 'skills/using-superpowers/SKILL.md'), 'utf8')
  assert.match(skill, /references\/dsh-tools\.md/)
})
