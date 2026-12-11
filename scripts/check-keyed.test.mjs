import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const script = join(import.meta.dirname, 'check-keyed.mjs')

function check(catalog) {
  const root = mkdtempSync(join(tmpdir(), 'ramu-keyed-'))
  try {
    writeFileSync(join(root, 'ramu.json'), JSON.stringify({ deliver: { keyed: ['locales/*.ts'] } }))
    mkdirSync(join(root, 'locales'))
    writeFileSync(join(root, 'locales', 'id.ts'), catalog)
    return spawnSync(process.execPath, [script, root], { encoding: 'utf8' })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('passes a catalog that gives each key once', () => {
  assert.equal(check("export const id = {\n  'A': 'a',\n  'B': 'b',\n}\n").status, 0)
})

test('names a key a merge left twice, with its lines', () => {
  const result = check("export const id = {\n  'A': 'a',\n  'B': 'b',\n  'A': 'ah',\n}\n")
  assert.equal(result.status, 1)
  assert.match(result.stderr, /locales\/id\.ts:2,4: 'A' is given 2 times/)
})
