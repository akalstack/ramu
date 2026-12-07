import { test } from 'node:test'
import assert from 'node:assert/strict'
import { artifactNoticeEntries, reminderEntries, snoozeChoices } from '../src/runtime/reminders.ts'
import { briefItemDetail, cleanupLine, heldDetail } from '../src/runtime/briefText.ts'
import { routineReminder, snoozeUntil } from '../../../packages/shared/src/reminders.ts'

const english = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]))
const notice = (id, kind, at, extra = {}) => ({ id, kind, at, title: id, body: '', ...extra })

test('Needs you lists every host’s reminders, newest first, each with its host', () => {
  const entries = reminderEntries({
    a: [notice('reminder:r1', 'reminder', 10, { routineId: 'r1' }), notice('agent:s', 'input', 30)],
    b: [notice('reminder:r2', 'reminder', 20, { routineId: 'r2' })],
    c: undefined,
  })
  assert.deepEqual(
    entries.map(({ host, notice }) => [host, notice.id]),
    [
      ['b', 'reminder:r2'],
      ['a', 'reminder:r1'],
    ],
  )
})

test('a routine’s reminder offers Done and Snooze; a paused routine’s notice only opens', () => {
  assert.equal(routineReminder(notice('reminder:r1', 'reminder', 1, { routineId: 'r1' })), true)
  assert.equal(routineReminder(notice('routine-paused:r1', 'reminder', 1, { routineId: 'r1' })), false)
  assert.equal(routineReminder(notice('reminder:r1', 'reminder', 1)), false)
})

test('Snooze offers an hour, tomorrow morning and next week, as the desktop does', () => {
  const choices = snoozeChoices(english)
  assert.deepEqual(
    choices.map(({ choice, label }) => [choice, label]),
    [
      ['hour', 'In 1 hour'],
      ['tomorrow', 'Tomorrow at 9:00'],
      ['next-week', 'Next week'],
    ],
  )
  const now = new Date(2026, 11, 2, 15, 30).getTime()
  assert.equal(snoozeUntil('hour', now), now + 60 * 60_000)
  assert.equal(snoozeUntil('tomorrow', now), new Date(2026, 11, 3, 9, 0).getTime())
})

test('the brief says what each thread needs or how it ended, and what cleanup did', () => {
  const item = (kind, blocker) => ({ taskId: 't', title: 't', project: null, at: 1, kind, blocker })
  assert.equal(briefItemDetail(item('failed'), english), 'Failed')
  assert.equal(briefItemDetail(item('waiting', 'approval'), english), 'Needs approval')
  assert.equal(briefItemDetail(item('waiting'), english), 'Has a question')
  const week = { archived: 3, deleted: 2, worktrees: 4, bytes: 0, undoable: 3, lowDisk: false }
  assert.match(cleanupLine(week, english), /^Cleaned 5 threads, 4 worktrees, /)
  assert.match(cleanupLine({ ...week, lowDisk: true }, english), /cleanup ran sooner\.$/)
})

test('a held thread says why cleanup held it and what it would have done', () => {
  const say = (text) => text
  const held = { taskId: 't', title: 'Fix', projectId: 'p', at: 0 }
  assert.equal(
    heldDetail({ ...held, reason: 'uncommitted', due: 'archive' }, say),
    'Uncommitted changes · Due to be archived',
  )
  assert.equal(
    heldDetail({ ...held, reason: 'unpushed', due: 'delete' }, say),
    'Commits not pushed · Due to be deleted',
  )
})

test('Needs you lists one row per pinned page that raised something, newest first', () => {
  const entries = artifactNoticeEntries({
    a: [
      notice('artifact:p1', 'artifact', 10, { artifactId: 'p1' }),
      notice('reminder:r1', 'reminder', 40, { routineId: 'r1' }),
    ],
    b: [notice('artifact:p2', 'artifact', 20, { artifactId: 'p2' }), notice('artifact:x', 'artifact', 50)],
  })
  assert.deepEqual(
    entries.map(({ host, notice }) => [host, notice.artifactId]),
    [
      ['b', 'p2'],
      ['a', 'p1'],
    ],
  )
})
