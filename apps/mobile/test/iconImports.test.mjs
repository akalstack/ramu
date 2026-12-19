import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import test from 'node:test'

const SRC = join(import.meta.dirname, '../src')

function* sources(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* sources(path)
    else if (/\.tsx?$/.test(entry.name)) yield path
  }
}

test('icons come from their own files, so the app carries only the ones it draws', () => {
  // Metro keeps all a module exports: one value taken from the library's index put its 1,900 unused icons in the app.
  const whole = [...sources(SRC)].flatMap((path) =>
    [
      ...readFileSync(path, 'utf8').matchAll(
        /^(?:import|export)\s+(?!type\b)[^']*?from '(lucide-react-native(?:\/icons)?)'/gm,
      ),
    ].map((match) => `${relative(SRC, path)}: ${match[1]}`),
  )
  assert.deepEqual(whole, [])
})
