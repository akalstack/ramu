import { randomBytes } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MEDIA_CHUNK_BYTES } from '@ramu/shared/mediaFile'
import { HostDownloads } from '../src/main/hostDownloads'

let dir: string
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'ramu-downloads-'))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const file = randomBytes(MEDIA_CHUNK_BYTES * 12 + 321)
const source = { hostId: 'studio', taskId: 't', repoId: 'r', path: 'out/film.mp4' }
const lost = () => Object.assign(new Error('Connection lost before the host answered'), { notSent: true })

function setup(
  options: { before?: (offset: number) => void | Promise<void>; bytes?: () => Buffer; room?: number } = {},
) {
  const asked: number[] = []
  const downloads = new HostDownloads({
    folder: () => dir,
    changed: () => {},
    text: (message) => message,
    waits: [5],
    giveUpMs: 200,
    room: async () => options.room ?? Infinity,
    read: () => async (offset) => {
      asked.push(offset)
      await options.before?.(offset)
      const bytes = options.bytes?.() ?? file
      return {
        data: bytes.subarray(offset, offset + MEDIA_CHUNK_BYTES).toString('base64'),
        size: bytes.length,
        modifiedAt: bytes === file ? 1 : 2,
      }
    },
  })
  const state = (id: string) => downloads.list().find((item) => item.id === id)
  const until = (id: string, wanted: string) => vi.waitFor(() => expect(state(id)?.state).toBe(wanted), 5000)
  return { downloads, asked, state, until }
}

it('saves a file whole to Downloads, under a temporary name until then', async () => {
  let seen: string[] = []
  const { downloads, until, state } = setup({
    before: (offset) => {
      if (offset > MEDIA_CHUNK_BYTES * 8) seen = readdirSync(dir)
    },
  })
  const id = downloads.start(source)
  // Asked twice, it is still one download.
  expect(downloads.start(source)).toBe(id)
  await until(id, 'done')
  expect(seen).toHaveLength(1)
  expect(seen[0]).toMatch(/^\.film\.mp4\..*\.partial$/)
  expect(readdirSync(dir)).toEqual(['film.mp4'])
  expect(readFileSync(join(dir, 'film.mp4')).equals(file)).toBe(true)
  expect(state(id)).toMatchObject({ received: file.length, size: file.length })
  expect(state(id)).not.toHaveProperty('target')
  expect(downloads.file(id)).toBe(join(dir, 'film.mp4'))
})

it('never writes over a file, and numbers its name instead', async () => {
  writeFileSync(join(dir, 'film.mp4'), 'mine')
  writeFileSync(join(dir, 'film (1).mp4'), 'mine too')
  const { downloads, until, state } = setup()
  const id = downloads.start(source)
  await until(id, 'done')
  expect(state(id)?.name).toBe('film (2).mp4')
  expect(readFileSync(join(dir, 'film.mp4'), 'utf8')).toBe('mine')
  expect(readFileSync(join(dir, 'film (1).mp4'), 'utf8')).toBe('mine too')
})

it('goes on after a lost connection from where it stopped', async () => {
  let failures = 3
  const { downloads, asked, until } = setup({
    before: (offset) => {
      if (offset >= MEDIA_CHUNK_BYTES * 6 && failures > 0) {
        failures--
        throw lost()
      }
    },
  })
  const id = downloads.start(source)
  await until(id, 'done')
  expect(asked.filter((offset) => offset === 0)).toHaveLength(1)
  expect(readFileSync(join(dir, 'film.mp4')).equals(file)).toBe(true)
})

it('stops trying a host that stays away, and Retry carries on', async () => {
  let away = true
  const { downloads, asked, until, state } = setup({
    before: (offset) => {
      if (away && offset >= MEDIA_CHUNK_BYTES * 6) throw lost()
    },
  })
  const id = downloads.start(source)
  await until(id, 'failed')
  expect(state(id)?.error).toBe('That host has been out of reach for a while.')
  away = false
  downloads.retry(id)
  await until(id, 'done')
  expect(asked.filter((offset) => offset === 0)).toHaveLength(1)
  expect(readFileSync(join(dir, 'film.mp4')).equals(file)).toBe(true)
})

it('never joins two versions of a file that changed on the way', async () => {
  const newer = randomBytes(file.length)
  let changed = false
  const { downloads, until, state } = setup({
    before: (offset) => void (changed ||= offset >= MEDIA_CHUNK_BYTES * 6),
    bytes: () => (changed ? newer : file),
  })
  const id = downloads.start(source)
  await until(id, 'failed')
  expect(state(id)?.error).toContain('changed')
  downloads.retry(id)
  await until(id, 'done')
  expect(readFileSync(join(dir, 'film.mp4')).equals(newer)).toBe(true)
})

it('says the disk is full before it starts, and leaves nothing behind', async () => {
  const { downloads, until, state } = setup({ room: 1000 })
  const id = downloads.start(source)
  await until(id, 'failed')
  expect(state(id)?.error).toBe('This computer’s disk is full. Free some space, then try again.')
  await downloads.cancel(id)
  expect(readdirSync(dir)).toEqual([])
})

it('removes what it had saved when it is cancelled, or the app closes', async () => {
  const slow = () => new Promise<void>((resolve) => setTimeout(resolve, 15))
  const first = setup({ before: slow })
  const id = first.downloads.start(source)
  await vi.waitFor(() => expect(first.state(id)!.received).toBeGreaterThan(0))
  await first.downloads.cancel(id)
  expect(first.downloads.list()).toEqual([])
  expect(readdirSync(dir)).toEqual([])
  const second = setup({ before: slow })
  const other = second.downloads.start(source)
  await vi.waitFor(() => expect(second.state(other)!.received).toBeGreaterThan(0))
  second.downloads.close()
  await new Promise((resolve) => setTimeout(resolve, 60))
  expect(readdirSync(dir)).toEqual([])
})
