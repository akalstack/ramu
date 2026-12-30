import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const src = join(import.meta.dirname, '../src')

it('has one spinner, so every wait turns alike and stops alike (LoadingIcon, or Spinner where it speaks)', () => {
  const own = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !file.endsWith(join('ui', 'spinner.tsx')))
    .filter((file) => /\banimate-spin\b/.test(readFileSync(join(src, file), 'utf8')))
  expect(own).toEqual([])
})
