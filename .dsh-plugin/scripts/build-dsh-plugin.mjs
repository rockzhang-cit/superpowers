#!/usr/bin/env node
/**
 * Build the DeepSeek Harness (DSH) plugin directory for Superpowers.
 *
 * Superpowers is harness-agnostic: the skills under `skills/` and the
 * `using-superpowers` bootstrap are shared by every harness. This script
 * materializes them in the shape DSH's plugin loader consumes:
 *
 *   dist/dsh-plugin/
 *     package.json          <- from .dsh-plugin/package.json (+ version sync)
 *     cordis.patch.yml      <- from .dsh-plugin/cordis.patch.yml
 *     index.js              <- from .dsh-plugin/index.js
 *     locale/*.json         <- from .dsh-plugin/locale/
 *     icon.svg              <- from .dsh-plugin/icon.svg
 *     docs/DETAIL.md        <- from .dsh-plugin/docs/DETAIL.md
 *     skills/<name>/...     <- copied from ../../skills (the source of truth)
 *
 * The generated directory is a self-contained DSH bundle.
 */

import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
export const pluginSourceDir = resolve(here, '..')
export const repoRoot = resolve(pluginSourceDir, '..')
export const skillsSourceDir = resolve(repoRoot, 'skills')
export const defaultOutDir = resolve(repoRoot, 'dist', 'dsh-plugin')

/** Files and directories that make up the plugin skeleton. */
const SKELETON = ['index.js', 'cordis.patch.yml', 'locale', 'icon.svg', 'docs']

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'))
}

/**
 * Copy the Superpowers skills into the bundle.
 *
 * Every skill directory is copied wholesale so that `references/`, `prompts/`,
 * `scripts/`, and `templates/` remain reachable from the loaded `SKILL.md`.
 * @param destination - absolute path of the bundle's `skills/` directory.
 * @returns the copied skill names, sorted.
 */
async function copySkills(destination) {
  await rm(destination, { recursive: true, force: true })
  await mkdir(destination, { recursive: true })
  const entries = await readdir(skillsSourceDir, { withFileTypes: true })
  const copied = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const from = join(skillsSourceDir, entry.name)
    if (!existsSync(join(from, 'SKILL.md'))) continue
    await cp(from, join(destination, entry.name), { recursive: true })
    copied.push(entry.name)
  }
  return copied.sort()
}

/**
 * Materialize the bundle.
 * @param options - destination directory and the Superpowers version to stamp.
 * @returns the bundle directory and the skill names it carries.
 */
export async function buildDshPlugin({ outDir = defaultOutDir, version } = {}) {
  const sourcePackage = await readJson(join(pluginSourceDir, 'package.json'))
  const resolvedVersion = version ?? (await readJson(join(repoRoot, 'package.json'))).version

  await rm(outDir, { recursive: true, force: true })
  await mkdir(outDir, { recursive: true })

  for (const item of SKELETON) {
    const from = join(pluginSourceDir, item)
    if (!existsSync(from)) {
      throw new Error(`.dsh-plugin is incomplete: missing ${item}`)
    }
    await cp(from, join(outDir, item), { recursive: true })
  }

  const skills = await copySkills(join(outDir, 'skills'))

  const bundlePackage = { ...sourcePackage, version: resolvedVersion }
  await writeFile(join(outDir, 'package.json'), `${JSON.stringify(bundlePackage, null, 2)}\n`, 'utf8')

  return { outDir, skills, version: resolvedVersion }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await buildDshPlugin()
  process.stdout.write(`Built ${result.outDir}\n`)
  process.stdout.write(`  version ${result.version}\n`)
  process.stdout.write(`  ${result.skills.length} skills: ${result.skills.join(', ')}\n`)
}
