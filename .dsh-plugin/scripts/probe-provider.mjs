// Probe: load the built bundle the way DSH does and print what its provider serves.
// Verifies name/description/path/resourceBase/content for every skill, using the
// REAL package root (dist/dsh-plugin) rather than a test fixture.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const packageRoot = resolve(here, '..', '..', 'dist', 'dsh-plugin')

const { apply } = await import(pathToFileURL(join(packageRoot, 'index.js')).href)

const registered = []
const sections = []
const ctx = {
  effect(callback) {
    return callback()
  },
  skills: {
    registerProvider(create) {
      registered.push(create({ signal: undefined, invalidate() {} }))
    },
  },
  systemPrompt: {
    section(section) {
      sections.push(section)
      return () => {}
    },
  },
  logger: {
    info(message) { console.log(`info=${JSON.stringify(message)}`) },
    warn(message) { console.log(`warn=${JSON.stringify(message)}`) },
  },
}

apply(ctx, {})

if (registered.length !== 1) throw new Error(`expected 1 provider, got ${registered.length}`)
const provider = registered[0]
console.log(`provider=${provider.name}`)

const observations = await provider.list({ cwd: process.cwd() })
const candidates = Array.isArray(observations) ? observations : observations.candidates
console.log(`skills=${candidates.length}`)

for (const candidate of candidates) {
  const definition = await provider.get(candidate, { cwd: process.cwd() })
  const body = definition?.content ?? ''
  const firstLine = body.split('\n').find((line) => line.trim().length > 0) ?? ''
  console.log(
    [
      candidate.name,
      candidate.provider === provider.name ? 'provider-ok' : 'PROVIDER-MISMATCH',
      candidate.source,
      `rank=${candidate.rank}`,
      definition ? `content=${body.length}ch` : 'NO-CONTENT',
      body.startsWith('---') ? 'FRONTMATTER-LEAK' : 'body-clean',
      candidate.resourceBase?.path === candidate.locator ? 'resourceBase-ok' : 'RESOURCEBASE-BAD',
      JSON.stringify(firstLine.slice(0, 60)),
    ].join('  '),
  )
}

// The bootstrap is contributed as a system-prompt section, not as a message.
if (sections.length !== 1) throw new Error(`expected 1 bootstrap section, got ${sections.length}`)
const section = sections[0]

// DSH evaluates the section once per session, so probe both kinds of reader:
// a top-level session must get everything, a dispatched child must get nothing
// (an empty section is never admitted into a prompt).
const renderSection = (header) => {
  const session = header === undefined ? undefined : { header: { version: 4, id: 'probe', createdAt: '2026-01-01T00:00:00.000Z', ...header } }
  const text = typeof section.text === 'function' ? section.text({ session }) : section.text
  return text.trim()
}

const text = renderSection({})
const childText = renderSection({ origin: 'subagent', delegationDepth: 1 })
console.log(`section=${section.name} order=${section.order} interpolate=${section.interpolate}`)
console.log(`bootstrapChars=${text.length}`)
console.log(`opensMarker=${text.startsWith('<EXTREMELY_IMPORTANT>')} closesMarker=${text.endsWith('</EXTREMELY_IMPORTANT>')}`)
console.log(`hasMarker=${text.includes('superpowers:using-superpowers bootstrap for dsh')}`)
console.log(`hasToolMapping=${text.includes('# DSH Tool Mapping')}`)
console.log(`hasDshLine=${text.includes('DeepSeek Harness: `references/dsh-tools.md`')}`)
console.log(`rootChars=${text.length} childChars=${childText.length} childEmpty=${childText === ''}`)

// Whitespace-collapsing renders are what drop indented list items, so compare the
// shipped reference byte for byte against what the section carries.
const mappingPath = resolve(packageRoot, 'skills', 'using-superpowers', 'references', 'dsh-tools.md')
const mapping = readFileSync(mappingPath, 'utf8').trim()
console.log(`mappingVerbatim=${text.includes(mapping)} bullets=${(mapping.match(/^- /gm) ?? []).length}`)
const lines = mapping.split('\n')
console.log(`mappingLines=${lines.length} blankLinesPreserved=${text.includes(lines.filter((line) => line === '').slice(0, 1).join('\n'))}`)
