// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest'
import { isUploading } from '@ramu/shared/outbox'
import type { Attachment } from '@ramu/shared/types'
import {
  adoptUpload,
  resumeUpload,
  sendWithRetry,
  uploadArrived,
  uploadFailed,
  uploadOf,
  uploadsSettled,
} from '../src/composer/uploads'
import { placeSubmissions, sendWaitsFor, type PendingSubmission } from '../src/views/agent/lib/pendingSubmission'
import { loadUnsentSubmissions, saveUnsentSubmissions } from '../src/views/agent/lib/unsentSubmissions'
import {
  addWaitingSend,
  cancelWaitingSend,
  changeWaitingSend,
  holdWaitingSend,
  isWaitingSend,
  sendReady,
} from '../src/views/agent/lib/waitingSends'
import { allWorkspaceCheckpoints } from '../src/workspace/workspaceCheckpoint'
import { startUpload, settleArriving, takeArriving, finishUpload } from '../src/composer/pendingAttachments'

vi.mock('../src/hosts', () => ({ ownHostId: () => 'here' }))

const kept = vi.hoisted(() => new Map<string, File>())
vi.mock('../src/composer/uploadBytes', () => ({
  keepBytes: async (id: string, file: File) => void kept.set(id, file),
  readBytes: async (id: string) => kept.get(id) ?? null,
  forgetBytes: async (id: string) => void kept.delete(id),
}))

const arrived = (id: string): Attachment => ({ id, name: `${id}.png`, mimeType: 'image/png', size: 3, path: '/x' })
const picture = (name: string) => new File(['abc'], name, { type: 'image/png' })
let count = 0
const upload = () => adoptUpload('here', `k${++count}`, picture(`p${count}.png`))
const message = (attachments: Attachment[], mode: 'queue' | 'steer' = 'queue'): PendingSubmission => ({
  id: `m${++count}`,
  text: 'look',
  attachments,
  sentAt: 1,
  state: 'sending',
  uploads: attachments.filter(isUploading).length,
  payload: { outgoing: 'look', mode, context: [], reviews: [] },
})
const saved: PendingSubmission[] = []
const add = (item: PendingSubmission) => addWaitingSend('here', item, (next) => void saved.push(next))
const tick = () => new Promise((resolve) => setTimeout(resolve))

beforeEach(() => {
  kept.clear()
  saved.length = 0
})

it('sends a message once, whole and in its own order, when its files finish out of order', async () => {
  const [a, b] = [upload(), upload()]
  const item = message([a, b])
  add(item)
  const go = vi.fn()
  void sendReady(item.id).then(go)
  uploadArrived(b.id, arrived('b'))
  await tick()
  expect(go).not.toHaveBeenCalled()
  expect(saved.at(-1)!.attachments.map((file) => file.id)).toEqual([a.id, 'b'])
  uploadArrived(a.id, arrived('a'))
  await tick()
  expect(go).toHaveBeenCalledTimes(1)
  expect(go.mock.calls[0]![0].item.attachments.map((file: Attachment) => file.id)).toEqual(['a', 'b'])
  expect(isWaitingSend(item.id)).toBe(false)
})

it('says why nothing was sent when a file does not arrive, and keeps the message', async () => {
  const [a, b] = [upload(), upload()]
  const item = message([a, b])
  add(item)
  const ready = sendReady(item.id)
  uploadFailed(a.id, 'The file is too large.')
  expect(await ready).toEqual({ failed: 'The file is too large.' })
  // The other file goes on, for when it is tried again.
  expect(uploadOf(b.id)?.error).toBeUndefined()
})

it('stops the uploads of a message that is cancelled, and never sends it', async () => {
  const a = upload()
  const item = message([a])
  add(item)
  const ready = sendReady(item.id)
  expect(cancelWaitingSend(item.id)).toBe(true)
  expect(await ready).toBe('cancelled')
  expect(uploadOf(a.id)).toBeUndefined()
  // Its bytes reaching the host now change nothing.
  uploadArrived(a.id, arrived('a'))
  expect(uploadOf(a.id)).toBeUndefined()
  expect(cancelWaitingSend(item.id)).toBe(false)
})

it('waits while it is open for a change, uploads going on, and goes as it was saved', async () => {
  const [a, b] = [upload(), upload()]
  const item = message([a, b])
  add(item)
  const go = vi.fn()
  void sendReady(item.id).then(go)
  holdWaitingSend(item.id, true)
  uploadArrived(a.id, arrived('a'))
  uploadArrived(b.id, arrived('b'))
  await tick()
  expect(go).not.toHaveBeenCalled()
  changeWaitingSend(item.id, { text: 'look here', attachments: [arrived('b')] })
  holdWaitingSend(item.id, false)
  await tick()
  expect(go.mock.calls[0]![0].item).toMatchObject({ text: 'look here', attachments: [{ id: 'b' }] })
})

it('says how far a message is, and that a later one waits for it', () => {
  const first = message([upload(), upload(), arrived('c')])
  const second = message([])
  const all = [first, second]
  expect(sendWaitsFor(first, all)).toEqual({ at: 1, total: 2 })
  expect(sendWaitsFor(second, all)).toBe('earlier')
  const there = { ...first, attachments: [arrived('c')] }
  expect(sendWaitsFor(second, [there, second])).toBeNull()
})

it('shows a steer whose turn ended while its files went up as the next turn', () => {
  const steer = message([upload()], 'steer')
  expect(placeSubmissions([steer], true).steers).toEqual([steer])
  expect(placeSubmissions([steer], false).transcript).toEqual([steer])
  expect(steer.payload.mode).toBe('steer')
})

it('goes on after the app was closed, from the bytes this device kept', async () => {
  const entries = new Map<string, string>()
  const store = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  }
  const stand = { ...arrived('upload:old'), name: 'old.png' }
  const waiting = message([stand])
  const behind = message([])
  saveUnsentSubmissions(store, 's', [waiting, behind])
  // Neither had gone to the host, so nobody is asked to check the thread first.
  expect(loadUnsentSubmissions(store, 's').map((item) => item.state)).toEqual(['sending', 'sending'])

  kept.set('upload:old', picture('old.png'))
  const invoke = vi.fn(async () => arrived('new'))
  add(waiting)
  const ready = sendReady(waiting.id)
  await resumeUpload('here', stand, invoke as never, async () => true)
  expect(await ready).toMatchObject({ item: { attachments: [{ id: 'new' }] } })
  expect(kept.size).toBe(0)
})

it('says so when the bytes are gone, instead of losing the message', async () => {
  const stand = { ...arrived('upload:gone'), name: 'gone.png' }
  await resumeUpload('here', stand, vi.fn() as never, async () => true)
  expect(uploadOf(stand.id)?.error).toContain('gone.png')
  await expect(uploadsSettled([stand])).rejects.toThrow('gone.png')
})

it('goes on by itself after a short loss of the connection, and gives up on a refusal at once', async () => {
  const send = vi
    .fn()
    .mockRejectedValueOnce(new Error('Connection lost before the host answered'))
    .mockResolvedValue(arrived('a'))
  expect(await sendWithRetry(send, async () => true)).toEqual(arrived('a'))
  expect(send).toHaveBeenCalledTimes(2)
  const refused = vi.fn().mockRejectedValue(new Error('The file is too large.'))
  await expect(sendWithRetry(refused, async () => true)).rejects.toThrow('too large')
  expect(refused).toHaveBeenCalledTimes(1)
  const away = vi.fn().mockRejectedValue(new Error('Connection lost before the host answered'))
  await expect(sendWithRetry(away, async () => false)).rejects.toThrow('Connection lost')
  expect(away).toHaveBeenCalledTimes(1)
})

it('takes the files still on their way out of the message box, leaving one that failed', async () => {
  const entry = (key: string, error?: string) => ({ key, name: `${key}.png`, isImage: true, error })
  const batch = ['x', 'y', 'z']
  startUpload('box', [
    { entry: entry('x'), file: picture('x.png') },
    { entry: entry('y'), file: picture('y.png') },
    { entry: entry('z', 'The file is too large.'), file: picture('z.png') },
  ])
  // Already there while the rest of what was added with it is not.
  settleArriving('x', { attachment: arrived('x') })
  const taken = takeArriving('box', 'here')
  expect(taken.map((file) => file.id)).toEqual(['x', 'upload:y'])
  const settled = uploadsSettled(taken)
  settleArriving('y', { attachment: arrived('y') })
  finishUpload('box', batch, new Map([['z', 'The file is too large.']]))
  expect((await settled).map((file) => file.id)).toEqual(['x', 'y'])
  expect(takeArriving('box', 'here')).toEqual([])
})

it('holds back an update while a message waits for its files', async () => {
  const item = message([upload()])
  add(item)
  const keeps = async () => (await Promise.all(allWorkspaceCheckpoints().map((check) => check()))).every(Boolean)
  expect(await keeps()).toBe(false)
  cancelWaitingSend(item.id)
})
