/**
 * Superpowers for DeepSeek Harness (DSH).
 *
 * Two jobs, both harness-side:
 *
 * 1. Skill discovery. The Superpowers skills ship beside this file in
 *    `skills/<name>/SKILL.md`. They are published through DSH's skill registry
 *    as a provider, so every one of them lands in the session skill catalog and
 *    loads through the built-in `skill` tool with no extra wiring.
 *
 * 2. The bootstrap. Superpowers only works if the agent follows
 *    `using-superpowers` from the first message of the session, without being
 *    asked. That skill body (frontmatter stripped) plus the DSH tool mapping is
 *    contributed as a system-prompt section, not as a message.
 *
 *    Why a section rather than the user message every other Superpowers port
 *    injects: DSH re-sends a section only when its text changes, keeps it in a
 *    stable prefix, and re-commits it at the head after compaction — so the
 *    bootstrap survives compaction without a re-injection hook, and no per-step
 *    message grows the conversation the way #750 describes. A section is also
 *    rendered verbatim, while a long user message passes through quote-, link-,
 *    and newline-preserving paths that mangle indented lists and blank lines.
 *
 *      - the section is registered once, but its text is computed per session:
 *        a session dispatched as a child agent (delegation) gets an empty
 *        section, which DSH never admits into the prompt. A child therefore
 *        pays nothing for a bootstrap it is told to ignore (`<SUBAGENT-STOP>`);
 *        a top-level session still reads the whole thing;
 *      - when `systemPrompt` is not mounted (a headless or compatibility
 *        profile), the plugin degrades to no bootstrap instead of failing to
 *        load, and logs why.
 *
 * @module superpowers
 */

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'superpowers'

/**
 * Services this plugin uses. `skills` is the hard requirement; `systemPrompt`
 * carries the bootstrap, and its absence only costs the bootstrap.
 */
export const inject = ['skills', 'systemPrompt']

/** Provider name reported on every skill this plugin publishes. */
const PROVIDER = 'superpowers'

/**
 * Rank places Superpowers with user-level skills.
 *
 * DSH resolves a duplicated skill name by the nearer layer first, and inside one
 * layer by lower rank. A hand-installed copy under `~/.agents/skills` outranks
 * anything project-scoped, and that copy predates this harness: it has no
 * `references/dsh-tools.md`. Publishing at user tier keeps this plugin's copy,
 * tool mapping included, the one the `skill` tool returns.
 */
const RANK = 400

/** Name of the system-prompt section carrying the bootstrap. */
const BOOTSTRAP_SECTION = 'superpowers:bootstrap'

/**
 * Order of the bootstrap section.
 *
 * DSH reserves `-1000` for the harness identity, `0` for the deployment persona
 * prefix and `500` upward for plan policy, tool definitions and the rest. `50`
 * sits directly after the persona and before any policy, so the skills rule is
 * read before the tools it refers to are described.
 */
const BOOTSTRAP_ORDER = 50

/** Fallback when the plugin's own tool mapping file is unreadable. */
const TOOL_MAPPING_FALLBACK = `## DSH tool mapping

Skills speak in actions ("read a file", "run a shell command", "dispatch a subagent").
Use the installed tools: \`read\`, \`write\`, \`edit\`, \`pwsh\`, \`grep\`, \`glob\`, \`web_fetch\`,
\`web_search\`, \`skill\`, \`subagent\`, \`todo_write\`, \`ask_user_question\`.

- If a tool an instruction names is missing, do the work with the installed equivalent or inline.
  Never invent a tool call.
- Report a missing capability to your human partner instead of silently skipping the step.`

/**
 * Strip a leading YAML frontmatter block.
 *
 * Mirrors the frontmatter reader used by the other Superpowers harnesses so the
 * injected body is byte-identical to what those harnesses inject: only the
 * leading `---` block is removed, and an unterminated block is left alone.
 * @param content - raw `SKILL.md` text.
 * @returns the body with no frontmatter.
 */
export function stripFrontmatter(content) {
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n?([\s\S]*)$/.exec(content)
  return (match?.[1] ?? content).trim()
}

/**
 * Read the `name` and `description` a `SKILL.md` declares, without a YAML parser.
 *
 * Superpowers skill frontmatter is deliberately simple (`name:` and
 * `description:` scalars), and this plugin must stay dependency-free.
 * @param content - raw `SKILL.md` text.
 * @returns the declared fields; empty strings when absent.
 */
export function readFrontmatter(content) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content)
  if (match === null) return { name: '', description: '' }
  const fields = {}
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z][\w-]*):[ \t]*(.*)$/.exec(line)
    if (pair === null) continue
    let value = pair[2].trim()
    if (value.length > 1 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1)
    else if (value.length > 1 && value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1)
    else if (/^[>|][+-]?$/.test(value)) value = ''
    if (value.startsWith('#') || (value.startsWith('# ') && pair[1] !== 'description')) value = ''
    fields[pair[1]] = value.replace(/\s+#.*$/, '')
  }
  return { name: fields.name ?? '', description: fields.description ?? '' }
}

/**
 * Discover every skill shipped with this plugin.
 * @param skillsDir - absolute path of the bundle's `skills/` directory.
 * @returns usable skills, sorted by directory name; entries without a
 *   `SKILL.md` or without a declared name/description are skipped.
 */
export function discoverSkills(skillsDir) {
  let entries
  try {
    entries = readdirSync(skillsDir, { withFileTypes: true })
  } catch {
    return []
  }
  const skills = []
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (!entry.isDirectory()) continue
    const dir = join(skillsDir, entry.name)
    let content
    try {
      content = readFileSync(join(dir, 'SKILL.md'), 'utf8')
    } catch {
      continue
    }
    const { name: declared, description } = readFrontmatter(content)
    if (declared === '' || description === '') continue
    skills.push({ dir, name: declared, description })
  }
  return skills
}

/**
 * Build the bootstrap text: marker, standing instruction, the
 * `using-superpowers` body, and the DSH tool mapping.
 * @param skillBody - `using-superpowers/SKILL.md` with frontmatter stripped.
 * @param toolMapping - DSH tool mapping markdown.
 * @returns the section text.
 */
export function renderBootstrap(skillBody, toolMapping) {
  return [
    '<EXTREMELY_IMPORTANT>',
    'You have superpowers.',
    '',
    'superpowers:using-superpowers bootstrap for dsh',
    '',
    'The using-superpowers skill content is included below. It is ALREADY LOADED - you are',
    'currently following it. Do NOT use the skill tool to load "using-superpowers" again - that',
    'would be redundant.',
    '',
    skillBody,
    '',
    toolMapping,
    '</EXTREMELY_IMPORTANT>',
  ].join('\n')
}

/**
 * Read the bootstrap once and cache it for the life of the plugin.
 * @param packageRoot - absolute path of the installed plugin directory.
 * @returns the bootstrap text, or `undefined` when the skill is missing.
 */
function loadBootstrap(packageRoot) {
  const skillPath = join(packageRoot, 'skills', 'using-superpowers', 'SKILL.md')
  const mappingPath = join(packageRoot, 'skills', 'using-superpowers', 'references', 'dsh-tools.md')
  let raw
  try {
    raw = readFileSync(skillPath, 'utf8')
  } catch {
    return undefined
  }
  let mapping
  try {
    mapping = readFileSync(mappingPath, 'utf8').trim()
  } catch {
    mapping = TOOL_MAPPING_FALLBACK
  }
  return renderBootstrap(stripFrontmatter(raw).trim(), mapping)
}

/**
 * Whether a session belongs to a dispatched child agent.
 *
 * DSH records delegation on the session header, so this needs no lookup and no
 * cache: a resumed child still carries its origin. The section text provider
 * reads it for every assembly, so one registration serves the whole profile
 * while still telling a parent apart from its children.
 * @param session - the session whose header to read.
 * @returns true when the session was created as a subagent session.
 */
export function isChildSession(session) {
  const header = session?.header
  if (header === null || typeof header !== 'object') return false
  if (header.origin === 'subagent') return true
  return header.parentSession !== undefined && header.parentSession !== null
}

/**
 * Register the skill provider and the bootstrap section.
 * @param ctx - the plugin's Cordis context.
 * @param config - plugin configuration.
 * @param config.root - plugin root holding `skills/`; defaults to this file's directory.
 */
export function apply(ctx, config) {
  // A bundle's patch may configure `root`; otherwise the plugin serves the
  // `skills/` tree the build step copied next to it.
  const packageRoot =
    typeof config?.root === 'string'
      ? config.root
      : resolve(dirname(fileURLToPath(import.meta.url)))
  const skillsDir = join(packageRoot, 'skills')

  const skills = discoverSkills(skillsDir)
  if (skills.length > 0) {
    ctx.skills.registerProvider(() => ({
      name: PROVIDER,
      list: async () => skills.map(skill => ({
        name: skill.name,
        description: skill.description,
        provider: PROVIDER,
        source: PROVIDER,
        rank: RANK,
        invocation: { modelInvocable: true, userInvocable: true },
        path: join(skill.dir, 'SKILL.md'),
        resourceBase: { kind: 'directory', path: skill.dir },
        locator: skill.dir,
      })),
      get: async (candidate) => {
        const dir = candidate.locator
        if (typeof dir !== 'string') return undefined
        let content
        try {
          content = readFileSync(join(dir, 'SKILL.md'), 'utf8')
        } catch {
          return undefined
        }
        const { name: declared, description } = readFrontmatter(content)
        return {
          name: candidate.name,
          description: description === '' ? candidate.description : description,
          provider: PROVIDER,
          source: PROVIDER,
          rank: RANK,
          invocation: { modelInvocable: true, userInvocable: true },
          path: join(dir, 'SKILL.md'),
          resourceBase: { kind: 'directory', path: dir },
          content: stripFrontmatter(content),
          metadata: { declared: declared === '' ? candidate.name : declared },
        }
      },
    }))
  }

  const bootstrap = loadBootstrap(packageRoot)

  if (bootstrap === undefined) {
    ctx.logger?.warn?.('superpowers: using-superpowers is missing, so no bootstrap section is registered')
    return
  }

  if (typeof ctx.systemPrompt?.section !== 'function') {
    ctx.logger?.warn?.('superpowers: systemPrompt is not mounted, so no bootstrap section is registered')
    return
  }

  ctx.logger?.info?.(
    `superpowers: bootstrap section "${BOOTSTRAP_SECTION}" at order ${BOOTSTRAP_ORDER}, ${bootstrap.length} chars, ${bootstrap.split('\n').length} lines; child sessions read it as empty`,
  )

  const register = () => ctx.systemPrompt.section({
    name: BOOTSTRAP_SECTION,
    order: BOOTSTRAP_ORDER,
    // A session dispatched as a child agent gets an empty section. DSH skips an
    // empty section instead of admitting it, so a child pays no prompt cost and
    // the parent is unaffected: same registration, text chosen per session.
    text: ({ session }) => (isChildSession(session) ? '' : bootstrap),
    // The bootstrap is prose for the model, not a template. Interpolation would
    // throw on any `{{...}}` that appears in a skill body.
    interpolate: false,
  })

  // Registering inside the effect scope ties the section to the plugin's own
  // lifetime, so disabling the plugin retracts it. A host without an effect
  // scope still gets the section: losing the bootstrap to satisfy the cleanup
  // contract would be the worse failure.
  if (typeof ctx.effect === 'function') {
    ctx.effect(register)
  } else {
    register()
  }
}

/** Internals exposed for the plugin's own unit tests. */
export const __testing = {
  BOOTSTRAP_ORDER,
  BOOTSTRAP_SECTION,
  RANK,
  isChildSession,
  loadBootstrap,
  readFrontmatter,
  renderBootstrap,
  stripFrontmatter,
}
