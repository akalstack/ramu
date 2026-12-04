import { expect, it } from 'vitest'
import { briefItemDetail, cleanupLine, heldDetail } from '../src/ramu/briefText'

const item = { taskId: 't', title: 'T', project: null, at: 0 }

it('says what each brief row is about, naming what a waiting thread needs', () => {
  expect(briefItemDetail({ ...item, kind: 'finished' })).toBe('Finished')
  expect(briefItemDetail({ ...item, kind: 'waiting', blocker: 'approval' })).toBe('Needs approval')
  expect(briefItemDetail({ ...item, kind: 'waiting', blocker: 'connector' })).toBe('Needs sign-in')
  expect(briefItemDetail({ ...item, kind: 'waiting' })).toBe('Has a question')
  expect(briefItemDetail({ ...item, kind: 'pull-request' })).toBe('Pull request')
})

it('puts the week’s cleanup in one line, with the low-disk note when it ran sooner', () => {
  const week = { archived: 30, deleted: 1, worktrees: 9, bytes: 4.2 * 1024 ** 3, undoable: 30, lowDisk: false }
  expect(cleanupLine(week)).toMatch(/^Cleaned 31 threads, 9 worktrees, 4\.2 GB$/)
  expect(cleanupLine({ ...week, lowDisk: true })).toContain('The disk was low, so cleanup ran sooner.')
})

it('says why cleanup held a thread and what it would have done', () => {
  const held = { taskId: 't', title: 'T', projectId: 'p', at: 0 }
  expect(heldDetail({ ...held, reason: 'uncommitted', due: 'archive' })).toBe(
    'Uncommitted changes · Due to be archived',
  )
  expect(heldDetail({ ...held, reason: 'unpushed', due: 'delete' })).toBe('Commits not pushed · Due to be deleted')
})
