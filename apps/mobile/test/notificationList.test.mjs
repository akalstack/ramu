import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  noticeTarget,
  notificationCount,
  notificationRows,
  pullRequestPlace,
  withNoticeKindMuted,
} from '../src/runtime/notificationList.ts'
import { DEFAULT_NOTIFICATION_PREFERENCES } from '../../../packages/shared/src/chat/noticeRouting.ts'

const say = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]))
const notice = (fields) => ({
  id: 'agent:s1',
  taskId: 't1',
  sessionId: 's1',
  kind: 'done',
  title: 'Thread',
  body: 'Finished',
  at: 1,
  ...fields,
})
const pr = {
  id: 'check:u:1',
  taskId: '',
  sessionId: '',
  kind: 'check',
  title: 'Fix login',
  body: 'Checks failed',
  url: 'https://github.com/a/b/pull/7',
  repoId: 'r1',
}

test('every paired host’s notices are one list, newest first, and unpaired hosts are left out', () => {
  const notices = {
    a: [notice({ id: 'agent:1', at: 10 }), notice({ id: 'agent:2', at: 30 })],
    b: [notice({ id: 'agent:3', at: 20 })],
    gone: [notice({ id: 'agent:4', at: 99 })],
  }
  const rows = notificationRows(notices, ['a', 'b'], say)
  assert.deepEqual(
    rows.map((row) => row.key),
    ['a:agent:2', 'b:agent:3', 'a:agent:1'],
  )
  assert.equal(notificationCount(notices, ['a', 'b']), 3)
  assert.equal(notificationCount({}, ['a']), 0)
})

test('a pull request notice is worded and opened as the desktop does', () => {
  const [check, review] = notificationRows(
    {
      a: [
        { ...pr, at: 2 },
        { ...pr, id: 'review:u:1', kind: 'review', body: 'Review requested from you', repoId: undefined, at: 1 },
      ],
    },
    ['a'],
    say,
  )
  assert.equal(check.title, 'Checks failed: Fix login')
  assert.equal(check.detail, '')
  assert.equal(check.mark, 'error')
  assert.equal(check.fix, true)
  assert.equal(check.mutes, 'check')
  assert.deepEqual(check.target, { kind: 'pull-request', url: pr.url })
  assert.equal(check.openLabel, 'Open pull request')
  assert.equal(review.title, 'Review requested: Fix login')
  assert.equal(review.fix, false)
  assert.equal(review.mark, 'info')
})

test('each kind opens what it is about', () => {
  assert.deepEqual(noticeTarget(notice({ kind: 'input' })), { kind: 'thread', taskId: 't1' })
  assert.deepEqual(noticeTarget(notice({ id: 'usage:x', kind: 'usage', taskId: '' })), { kind: 'usage' })
  assert.deepEqual(noticeTarget(notice({ id: 'model:codex:gpt-7', kind: 'model', taskId: '' })), { kind: 'models' })
  assert.deepEqual(noticeTarget(notice({ kind: 'artifact', taskId: '', artifactId: 'p1' })), {
    kind: 'artifact',
    artifactId: 'p1',
  })
  assert.deepEqual(noticeTarget(notice({ kind: 'reminder', taskId: '', routineId: 'r1' })), {
    kind: 'routine',
    routineId: 'r1',
  })
  assert.deepEqual(noticeTarget(notice({ kind: 'reminder', routineId: 'r1' })), { kind: 'thread', taskId: 't1' })
  assert.equal(noticeTarget(notice({ kind: 'reminder', taskId: '' })), null)
})

test('rows carry the desktop’s marks, labels and steps', () => {
  const rows = notificationRows(
    {
      a: [
        notice({ id: 'agent:1', kind: 'input', at: 5 }),
        notice({ id: 'agent:2', kind: 'failed', at: 4 }),
        notice({ id: 'reminder:r1:1', kind: 'reminder', routineId: 'r1', title: 'Stand up', body: 'Stand up', at: 3 }),
        notice({ id: 'usage:x', kind: 'usage', taskId: '', at: 2 }),
        notice({
          id: 'model:codex:gpt-7',
          kind: 'model',
          provider: 'codex',
          model: 'gpt-7',
          title: 'GPT-7',
          body: '',
          taskId: '',
          at: 1.5,
        }),
        notice({ id: 'incident:p', kind: 'incident', projectId: 'p', at: 1 }),
      ],
    },
    ['a'],
    say,
  )
  assert.deepEqual(
    rows.map((row) => [row.mark, row.openLabel, row.fix, row.reminder, row.mutes]),
    [
      ['question', 'Open thread', false, false, 'input'],
      ['error', 'Open thread', false, false, 'failed'],
      ['reminder', 'Open', false, true, null],
      ['info', 'Open Usage', false, false, 'usage'],
      ['model', 'Open Models', false, false, null],
      ['error', 'Open thread', true, false, 'incident'],
    ],
  )
  // A body that repeats the title is not shown twice.
  assert.equal(rows[2].detail, '')
  assert.equal(rows[0].detail, 'Finished')
  assert.equal(rows[4].title, 'New model: GPT-7')
  assert.equal(rows[4].detail, 'Codex offers it now. It is tagged New in the model list.')
})

test('muting a kind changes only the muted list, and says when nothing changes', () => {
  const saved = {
    theme: 'x',
    notifications: { ...DEFAULT_NOTIFICATION_PREFERENCES, muted: ['done'], secondTry: false },
  }
  const muted = withNoticeKindMuted(saved, 'check', true)
  assert.deepEqual(muted.notifications.muted, ['done', 'check'])
  assert.equal(muted.notifications.secondTry, false)
  assert.equal(muted.theme, 'x')
  assert.equal(withNoticeKindMuted(saved, 'done', true), null)
  assert.deepEqual(withNoticeKindMuted(saved, 'done', false).notifications.muted, [])
  assert.equal(withNoticeKindMuted(saved, 'check', false), null)
  // A host that saved no notification preferences yet starts from the defaults.
  assert.deepEqual(withNoticeKindMuted({}, 'usage', true).notifications.muted, ['usage'])
})

test('a pull request link opens where the host lists it', () => {
  const repositories = [
    { projectId: 'p1', repoId: 'r1', pullRequests: [{ url: 'https://github.com/a/b/pull/7' }] },
    { projectId: 'p2', repoId: 'r2', pullRequests: [{ url: 'https://github.com/a/c/pull/7' }] },
  ]
  assert.deepEqual(pullRequestPlace(repositories, 'a', 'https://github.com/a/c/pull/7/files'), {
    computer: 'a',
    project: 'p2',
    repoId: 'r2',
    url: 'https://github.com/a/c/pull/7',
  })
  assert.equal(pullRequestPlace(repositories, 'a', 'https://github.com/a/d/pull/1'), null)
  assert.equal(pullRequestPlace(null, 'a', 'https://github.com/a/b/pull/7'), null)
  assert.equal(pullRequestPlace(repositories, 'a', 'https://example.com/'), null)
})
