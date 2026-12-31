import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { openDb, type Db } from '../src/db'
import { ChoreTrash } from '../src/background/choreTrash'

let tmp: string, ramu: string, work: string, db: Db, trash: ChoreTrash
const saved = process.env.RAMU_FOLDER
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ramu-trash-'))
  ramu = join(tmp, 'Ramu')
  work = join(tmp, 'Downloads')
  mkdirSync(work)
  process.env.RAMU_FOLDER = ramu
  db = openDb(':memory:')
  trash = new ChoreTrash(db)
})
afterEach(() => {
  process.env.RAMU_FOLDER = saved
  db.close()
  rmSync(tmp, { recursive: true, force: true })
})

const file = (name: string, text = name) => {
  const path = join(work, name)
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
  return path
}
const never = async () => {
  throw new Error('A small step must not ask')
}

it('moves files to the trash with their original paths and puts them back on Undo', async () => {
  const one = file('setup.dmg')
  const folder = join(work, 'old')
  file('old/a.zip')
  const step = await trash.trash('t1', [one, folder], 'Old installers', never)
  expect(step).toMatchObject({ taskId: 't1', kind: 'trash', count: 2, why: 'Old installers', undone: false })
  expect(existsSync(one)).toBe(false)
  const [date] = readdirSync(join(ramu, '.trash'))
  const manifest = JSON.parse(readFileSync(join(ramu, '.trash', date!, step.id, 'manifest.json'), 'utf8'))
  expect(manifest.entries.map((entry: { original: string }) => entry.original)).toEqual([one, folder])
  expect(trash.steps('t1')).toEqual([step])
  expect(trash.steps('t2')).toEqual([])
  expect(await trash.undo(step.id)).toMatchObject({ undone: true })
  expect(readFileSync(one, 'utf8')).toBe('setup.dmg')
  expect(readFileSync(join(folder, 'a.zip'), 'utf8')).toBe('old/a.zip')
  await expect(trash.undo(step.id)).rejects.toThrow('already undone')
})

it('refuses to undo over a different file in the original place, until it is moved away', async () => {
  const path = file('notes.txt', 'before')
  const step = await trash.trash('t1', [path], 'Clean up', never)
  writeFileSync(path, 'something new')
  await expect(trash.undo(step.id)).rejects.toThrow('exists again')
  expect(readFileSync(path, 'utf8')).toBe('something new')
  rmSync(path)
  await trash.undo(step.id)
  expect(readFileSync(path, 'utf8')).toBe('before')
})

/** The computer's trash, stood in for by a folder: the real one is never touched by a test. */
function standIn(refuses: (path: string) => boolean = () => false) {
  const bin = join(tmp, 'Bin')
  mkdirSync(bin, { recursive: true })
  const taken: string[] = []
  trash.system = {
    put: async (paths) =>
      paths.map((path, index) => {
        if (refuses(path)) return null
        const stored = join(bin, `${index}-${basename(path)}`)
        renameSync(path, stored)
        return stored
      }),
    taken: async (stored) => void taken.push(stored),
  }
  return { bin, taken }
}

it('uses the computer’s trash, takes files back from it, and keeps in its own what a disk has no trash for', async () => {
  const { bin, taken } = standIn((path) => path.endsWith('usb.txt'))
  const one = file('one.txt')
  const usb = file('usb.txt')
  const step = await trash.trash('t1', [one, usb], 'Old files', never)
  expect(step.count).toBe(2)
  expect(readdirSync(bin)).toEqual(['0-one.txt'])
  expect(existsSync(usb)).toBe(false)
  await trash.undo(step.id)
  expect(readFileSync(one, 'utf8')).toBe('one.txt')
  expect(readFileSync(usb, 'utf8')).toBe('usb.txt')
  expect(taken).toEqual([join(bin, '0-one.txt')])
})

it('says a file is gone from the computer’s trash and changes nothing', async () => {
  const { bin } = standIn()
  const [one, two] = [file('one.txt'), file('two.txt')]
  const step = await trash.trash('t1', [one, two], 'Old files', never)
  rmSync(join(bin, '1-two.txt'))
  await expect(trash.undo(step.id)).rejects.toThrow(/two\.txt is no longer in the trash\. Nothing was changed/)
  expect(existsSync(one)).toBe(false)
  expect(readdirSync(bin)).toEqual(['0-one.txt'])
})

it('never empties the computer’s trash, and remembers a step for as long as its files are there', async () => {
  const { bin } = standIn()
  const folder = join(work, 'Taxes')
  file('Taxes/a.txt')
  const step = await trash.trashFolders('t1', [folder], 'Folder of the deleted thread "Taxes"')
  expect(await trash.folders()).toMatchObject([{ stepId: step.id, name: 'Taxes', goesAt: null }])
  const later = Date.now() + 400 * 86_400_000
  await trash.sweep(later)
  expect(readdirSync(bin)).toEqual(['0-Taxes'])
  expect(await trash.restoreFolder(step.id)).toEqual({ state: 'restored', path: folder })
  expect(readFileSync(join(folder, 'a.txt'), 'utf8')).toBe('Taxes/a.txt')
  const again = await trash.trash('t1', [folder], 'Again', never)
  rmSync(join(bin, '0-Taxes'), { recursive: true })
  await trash.sweep(later)
  expect(trash.steps('t1').map(({ id }) => id)).not.toContain(again.id)
})

it('backs up originals and copies them back over a change on Undo', async () => {
  const hosts = file('etc/hosts', '127.0.0.1 localhost\n')
  const step = await trash.backup('t1', [hosts], 'Add api.local')
  writeFileSync(hosts, '127.0.0.1 localhost\n127.0.0.1 api.local\n')
  await trash.undo(step.id)
  expect(readFileSync(hosts, 'utf8')).toBe('127.0.0.1 localhost\n')
  await expect(trash.backup('t1', [join(work, 'missing')], 'Nothing')).rejects.toThrow('does not exist')
})

it('asks before moving more than 20 files at once, in every access mode, and stops when declined', async () => {
  for (let i = 0; i < 21; i++) file(`photos/${i}.jpg`)
  const asked: number[] = []
  await expect(
    trash.trash('t1', [join(work, 'photos')], 'Duplicates', async (count) => {
      asked.push(count)
      return false
    }),
  ).rejects.toThrow('chose not to')
  expect(existsSync(join(work, 'photos', '0.jpg'))).toBe(true)
  const step = await trash.trash('t1', [join(work, 'photos')], 'Duplicates', async () => true)
  expect(asked).toEqual([21])
  expect(step.count).toBe(1)
  expect(existsSync(join(work, 'photos'))).toBe(false)
})

it('never takes the Ramu folder, the home folder or the trash itself', async () => {
  mkdirSync(ramu, { recursive: true })
  await expect(trash.trash('t1', [ramu], 'Oops', never)).rejects.toThrow('Ramu folder')
  await expect(trash.trash('t1', [tmp], 'Oops', never)).rejects.toThrow('Ramu folder')
  const step = await trash.trash('t1', [file('x.txt')], 'x', never)
  const [date] = readdirSync(join(ramu, '.trash'))
  await expect(trash.trash('t1', [join(ramu, '.trash', date!, step.id)], 'Again', never)).rejects.toThrow(
    'already in Ramu',
  )
})

it('empties trash older than 30 days and forgets its steps', async () => {
  const recent = await trash.trash('t1', [file('recent.txt')], 'Recent', never)
  const stale = join(ramu, '.trash', '2020-01-01', 'lost-step')
  mkdirSync(stale, { recursive: true })
  await trash.sweep()
  expect(existsSync(stale)).toBe(false)
  expect(trash.steps('t1')).toEqual([recent])
  await trash.sweep(Date.now() + 31 * 86_400_000)
  expect(trash.steps('t1')).toEqual([])
  expect(readdirSync(join(ramu, '.trash'))).toEqual([])
  await expect(trash.undo(recent.id)).rejects.toThrow('no longer in the trash')
})

it('keeps trash for the days the person chose, and for good when set to never', async () => {
  const one = file('a.txt')
  const step = await trash.trash('t1', [one], 'Old file', never)
  const later = Date.now() + 10 * 86_400_000
  trash.keepDays = () => 0
  await trash.sweep(later + 1000 * 86_400_000)
  expect(trash.steps('t1')).toHaveLength(1)
  trash.keepDays = () => 30
  await trash.sweep(later)
  expect(trash.steps('t1')).toEqual([{ ...step }])
  trash.keepDays = () => 7
  await trash.sweep(later)
  expect(trash.steps('t1')).toEqual([])
})
