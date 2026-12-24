import { expect, it } from 'vitest'
import { createDeletionTracker, deletionLines, planArchivedDeletion } from '../src/archivedDeletion'

const say = (text: string, values: Record<string, string | number> = {}) =>
  text.replace(/\{(\d)\}/g, (_, key: string) => String(values[key]))
const host = (id: string) => ({ id, name: id, state: 'online' as const })
const running = { running: true, total: 2, handled: 0, deleted: 0, kept: {}, left: 0 }
const refs = [
  { id: 'a', archivedAt: 1 },
  { id: 'b', archivedAt: 1 },
]

it('skips a host that is older, view-only or unreadable, saying which', async () => {
  const plan = await planArchivedDeletion([host('old'), host('phone'), host('ok')], async (id) => {
    if (id === 'old') throw new Error('Unknown method tasks.archivedRefs')
    if (id === 'phone') throw new Error('This device is a viewer. This action requires full access.')
    return refs
  })
  expect(plan.total).toBe(2)
  expect(plan.skipped).toEqual([
    { name: 'old', why: 'update' },
    { name: 'phone', why: 'viewer' },
  ])
})

it('follows each host to the end, past one that refuses and one that goes quiet', async () => {
  const tracker = createDeletionTracker(async () => {})
  let polls = 0
  await tracker.start(
    { total: 6, skipped: [], hosts: ['ok', 'down', 'quiet'].map((id) => ({ id, name: id, refs })) },
    async (id, method) => {
      if (id === 'down') throw new Error('offline')
      if (method === 'tasks.deleteArchived') return running
      if (id === 'quiet') throw new Error('timeout')
      return ++polls < 3 ? running : { ...running, running: false, handled: 2, deleted: 2 }
    },
  )
  expect(tracker.get()).toMatchObject({ running: false, deleted: 2, failed: ['down'], lost: ['quiet'] })
  expect(deletionLines(tracker.get()!, say)).toEqual([
    'Deleted 2.',
    'Couldn’t start deleting on down.',
    'Lost contact with quiet. Look here again to see what is left.',
  ])
})
