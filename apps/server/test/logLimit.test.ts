import {
  appendFileSync,
  closeSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { cutLog } from '../src/background/logLimit'

let dir: string
let path: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-log-'))
  path = join(dir, 'background.log')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const lines = (count: number) => Array.from({ length: count }, (_, n) => `line ${n}\n`).join('')

it('keeps the newest whole lines of a log that grew too long, and what is printed next', () => {
  // As the service holds it: open for adding at the end, all the while.
  const output = openSync(path, 'a')
  writeSync(output, lines(1000))
  expect(cutLog(path, 5000, 100)).toBe(true)
  writeSync(output, 'printed after\n')
  closeSync(output)
  const kept = readFileSync(path, 'utf8').split('\n')
  expect(kept[0]).toMatch(/^line 9\d\d$/)
  expect(kept.slice(-3)).toEqual(['line 999', 'printed after', ''])
})

it('leaves a short log and a missing one alone', () => {
  expect(cutLog(path, 5000, 100)).toBe(false)
  writeFileSync(path, '')
  appendFileSync(path, lines(10))
  expect(cutLog(path, 5000, 100)).toBe(false)
  expect(readFileSync(path, 'utf8')).toBe(lines(10))
})
