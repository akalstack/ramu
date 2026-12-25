import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const src = join(import.meta.dirname, '../src')

// A `:has()` that reads an inline style is checked again on every style any element inside it gets. The terminal styles
// each row it draws, so one such rule made every line of output restyle the whole panel.
test('no rule looks for an inline style with :has()', () => {
  const found = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.(tsx?|css)$/.test(file))
    .filter((file) => /(?::has\(|\bhas-\[)[^\s"'`{]*\[style/.test(readFileSync(join(src, file), 'utf8')))
  expect(found).toEqual([])
})
