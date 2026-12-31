import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { linuxTrash, macTrash, systemTrash } from '../src/workspace/systemTrash'

let tmp: string
beforeEach(() => (tmp = mkdtempSync(join(tmpdir(), 'ramu-system-trash-'))))
afterEach(() => rmSync(tmp, { recursive: true, force: true }))

it('asks macOS for the whole step at once and says which paths stayed', async () => {
  const calls: string[][] = []
  const trash = macTrash(async (args) => {
    calls.push(args)
    return JSON.stringify(['/Users/x/.Trash/a b.txt', null])
  })
  expect(await trash.put(['/w/a b.txt', '/w/b.txt'])).toEqual(['/Users/x/.Trash/a b.txt', null])
  expect(calls).toHaveLength(1)
  expect(calls[0]!.slice(-2)).toEqual(['/w/a b.txt', '/w/b.txt'])
})

it.skipIf(process.platform === 'win32')('follows the desktop trash standard on Linux', async () => {
  const bin = join(tmp, 'share', 'Trash')
  const trash = linuxTrash(bin, 501)
  mkdirSync(join(tmp, 'work'))
  const path = join(tmp, 'work', 'old notes é.txt')
  writeFileSync(path, 'first')
  const [first] = await trash.put([path])
  writeFileSync(path, 'second')
  const [second, missing] = await trash.put([path, join(tmp, 'work', 'not there')])
  expect(first).toBe(join(bin, 'files', 'old notes é.txt'))
  expect(second).toBe(join(bin, 'files', 'old notes é.txt.2'))
  // What cannot go says so and leaves no note behind.
  expect(missing).toBeNull()
  expect(readdirSync(join(bin, 'info')).sort()).toEqual(['old notes é.txt.2.trashinfo', 'old notes é.txt.trashinfo'])
  const note = readFileSync(join(bin, 'info', 'old notes é.txt.trashinfo'), 'utf8')
  expect(note).toMatch(
    /^\[Trash Info\]\nPath=\/.*\/work\/old%20notes%20%C3%A9\.txt\nDeletionDate=\d{4}-\d\d-\d\dT[\d:]{8}\n$/,
  )
  expect(readFileSync(second!, 'utf8')).toBe('second')
  await trash.taken(second!)
  expect(existsSync(join(bin, 'info', 'old notes é.txt.2.trashinfo'))).toBe(false)
})

it('leaves Windows and a Linux server without a desktop to Ramu’s own trash', () => {
  expect(systemTrash('win32', {})).toBeNull()
  expect(systemTrash('linux', { XDG_DATA_HOME: join(tmp, 'none') })).toBeNull()
  mkdirSync(join(tmp, 'share', 'Trash'), { recursive: true })
  if (process.getuid) expect(systemTrash('linux', { XDG_DATA_HOME: join(tmp, 'share') })).not.toBeNull()
})
