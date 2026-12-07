import { describe, expect, it } from 'vitest'
import {
  awaitsAnswer,
  commentSource,
  isMessage,
  mapOutdatedLine,
  outcomeRefusal,
  pullRequestRole,
  roleRefusal,
  threadStarter,
  withReplySuggestion,
} from '../src/pullRequestRoles'
import type { PullRequestThread } from '../src/types'

const thread = (...authors: (string | null)[]): Pick<PullRequestThread, 'comments'> => ({
  comments: authors.map((author, index) => ({
    id: `c${index}`,
    author,
    bot: false,
    trusted: true,
    body: 'x',
    createdAt: index,
  })),
})

describe('who is who on a pull request', () => {
  it('is the author only when the account opened it, whatever the case of the login', () => {
    expect(pullRequestRole('Ana', 'ana')).toBe('author')
    expect(pullRequestRole('ana', 'bo')).toBe('reviewer')
    // Unknown is someone else's, so nothing meant for one's own pull request is assumed.
    expect(pullRequestRole(null, 'ana')).toBe('reviewer')
    expect(pullRequestRole('ana', null)).toBe('reviewer')
  })

  it('tells the person’s own words from Ramu’s posts as them and from everyone else’s', () => {
    const ramu = new Set(['c1'])
    expect(commentSource({ id: 'c0', author: 'ME' }, 'me', ramu)).toBe('you')
    expect(commentSource({ id: 'c1', author: 'me' }, 'me', ramu)).toBe('ramu')
    expect(commentSource({ id: 'c2', author: 'ana' }, 'me', ramu)).toBe('other')
    expect(commentSource({ id: 'c3', author: null }, 'me', ramu)).toBe('other')
  })

  it('knows who started a thread and whether the last word waits on the person', () => {
    const none = new Set<string>()
    expect(threadStarter(thread('me', 'ana'), 'me', none)).toBe('you')
    expect(threadStarter(thread('me'), 'me', new Set(['c0']))).toBe('ramu')
    expect(threadStarter(thread(), 'me', none)).toBe('other')
    expect(awaitsAnswer(thread('me', 'ana'), 'me', none)).toBe(true)
    expect(awaitsAnswer(thread('ana', 'me'), 'me', none)).toBe(false)
    expect(awaitsAnswer(thread('ana', 'me'), 'me', new Set(['c1']))).toBe(false)
  })
})

describe('what each side may do', () => {
  it('refuses approving, requesting changes or withdrawing on one’s own pull request, and nothing else', () => {
    expect(roleRefusal('author', { kind: 'review', verdict: 'approve', body: '', comments: [] })).toMatch(
      /cannot approve your own/,
    )
    expect(roleRefusal('author', { kind: 'review', verdict: 'request-changes', body: '', comments: [] })).toMatch(
      /cannot request changes/,
    )
    expect(roleRefusal('author', { kind: 'withdraw-review' })).toMatch(/no review of yours/)
    expect(roleRefusal('author', { kind: 'review', verdict: 'comment', body: 'x', comments: [] })).toBeNull()
    expect(roleRefusal('reviewer', { kind: 'review', verdict: 'approve', body: '', comments: [] })).toBeNull()
  })

  it('gives each side its own reply outcomes: a reviewer never pushes fixes, an author never resolves for the reviewer', () => {
    expect(outcomeRefusal('reviewer', 'fixed')).toMatch(/do not push fixes/)
    expect(outcomeRefusal('reviewer', 'no-change')).toMatch(/resolved, follow-up, question, skipped/)
    expect(outcomeRefusal('reviewer', 'follow-up')).toBeNull()
    expect(outcomeRefusal('author', 'resolved')).toMatch(/your own pull request/)
    expect(outcomeRefusal('author', 'fixed')).toBeNull()
    expect(outcomeRefusal('author', 'skipped')).toBeNull()
  })

  it('counts words to people as messages, and settling threads or reactions not', () => {
    expect(isMessage({ kind: 'reply', threadId: 't', body: 'x' })).toBe(true)
    expect(isMessage({ kind: 'replies', replies: [] })).toBe(true)
    expect(isMessage({ kind: 'line-comment', comment: { path: 'a', line: 1, body: 'x' } })).toBe(true)
    expect(isMessage({ kind: 'thread-status', threadId: 't', status: 'resolved' })).toBe(false)
    expect(isMessage({ kind: 'react', commentId: 'c', reaction: 'heart', remove: false })).toBe(false)
  })
})

describe('suggestions and outdated threads', () => {
  it('writes a reply’s suggested change the way each service renders it', () => {
    expect(withReplySuggestion('github', 'Try', 'x()')).toBe('Try\n\n```suggestion\nx()\n```')
    expect(withReplySuggestion('gitlab', 'Try', 'x()')).toBe('Try\n\n```suggestion:-0+0\nx()\n```')
    expect(withReplySuggestion('azure', 'Try', undefined)).toBe('Try')
  })

  it('finds a moved line by its text and surroundings, and gives up when it is gone or ambiguous', () => {
    const before = ['import a', '', 'function f() {', '  return 1', '}'].join('\n')
    const moved = ['import a', 'import b', '', '', 'function f() {', '  return 1', '}'].join('\n')
    expect(mapOutdatedLine(before, moved, 4)).toBe(6)
    expect(mapOutdatedLine(before, ['import a', '', 'function f() {', '  return 2', '}'].join('\n'), 4)).toBeNull()
    expect(mapOutdatedLine('x\ny\nx', 'x\ny\nx', 2)).toBe(2)
    // A blank line says nothing about where it went.
    expect(mapOutdatedLine(before, moved, 2)).toBeNull()
    // The nearest of equally good matches wins; a tie at the same distance is no answer.
    expect(mapOutdatedLine('a\nb\nc', 'b\nq\nb', 2)).toBeNull()
  })
})
