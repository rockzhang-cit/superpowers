#!/usr/bin/env node
// Audit a DSH session log for copies of the Superpowers bootstrap.
//
// The session log is the only durable record of what DSH sent to the model, so
// it is the place to check that the bootstrap section arrives complete. Usage:
//
//   node .dsh-plugin/scripts/audit-session-bootstrap.mjs <session.v4.jsonl.zstd>
//
// Prints, per bootstrap copy: the message role, the prompt source, the length,
// the line count, and whether every probe string of the tool mapping survived.
import { readFileSync } from 'node:fs'
import { zstdDecompressSync } from 'node:zlib'

const PROBES = [
  '# DSH Tool Mapping',
  '| Dispatch a subagent',
  '`todo_write`',
  '`ask_user_question`',
  'If no subagent tool is available in the current profile',
]

const path = process.argv[2]
if (!path) {
  console.error('usage: node audit-session-bootstrap.mjs <session.v4.jsonl.zstd>')
  process.exit(2)
}

const raw = zstdDecompressSync(readFileSync(path)).toString('utf8')
const records = raw
  .split('\n')
  .filter((line) => line.trim() !== '')
  .map((line) => {
    try {
      return JSON.parse(line)
    } catch {
      return undefined
    }
  })
  .filter(Boolean)

let index = 0
let copies = 0
let bad = 0

for (const record of records) {
  index += 1
  if (record.type !== 'user/message' && record.type !== 'system/message') continue
  const message = record.data?.message ?? record.data
  const text = Array.isArray(message?.content)
    ? message.content.map((part) => part?.text ?? '').join('')
    : (message?.content ?? '')
  if (!String(text).includes('superpowers:using-superpowers bootstrap for dsh')) continue

  copies += 1
  const missing = PROBES.filter((probe) => !String(text).includes(probe))
  if (missing.length > 0) bad += 1
  const sections = message?.source?.sections?.map((section) => section.name).join(',') ?? '-'
  console.log(
    [
      `idx=${index}`,
      `role=${message?.role}`,
      `kind=${message?.source?.kind ?? '-'}`,
      `sections=${sections}`,
      `chars=${String(text).length}`,
      `lines=${String(text).split('\n').length}`,
      `probes=${PROBES.length - missing.length}/${PROBES.length}`,
      missing.length > 0 ? `MISSING=${missing.join(' | ')}` : 'complete',
    ].join(' '),
  )
}

console.log(`copies=${copies} bad=${bad}`)
process.exit(bad === 0 ? 0 : 1)
