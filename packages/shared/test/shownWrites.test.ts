import { describe, expect, it, vi } from 'vitest'
import {
  conversationWithWrites,
  isSendingComment,
  listsWithWrites,
  pullRequestWithWrites,
  readHasWrite,
  shownWriteStore,
  threadsWithWrites,
  untilListed,
  writePlace,
} from '../src/shownWrites'
import type { PullRequestSummary, PullRequestThread, RepositoryPullRequests } from '../src/types'

const URL = 'https://github.com/o/r/pull/7'
const here = writePlace('host', URL)
const thread: PullRequestThread = {
  id: 't1',
  path: 'src/a.ts',
  line: 3,
  outdated: false,
  resolved: false,
  resolvable: true,
  comments: [{ id: 'c1', author: 'ana', bot: false, trusted: true, body: 'Why?', createdAt: 1 }],
}
const pr = { url: URL, title: 'Add export', state: 'open', draft: true, baseBranch: 'main' } as PullRequestSummary

describe('writes shown before a read has them', () => {
  it('shows a reply and a resolved thread at once, and taking back a refused one leaves the other', () => {
    const store = shownWriteStore()
    const refuse = store.show(here, { kind: 'reply', threadId: 't1', body: 'Because.' })
    store.show(here, { kind: 'thread-status', threadId: 't1', status: 'resolved' })
    const [shown] = threadsWithWrites([thread], store.all(), here, 'me')
    expect(shown!.comments.map((entry) => [entry.author, entry.body, isSendingComment(entry)])).toEqual([
      ['ana', 'Why?', false],
      ['me', 'Because.', true],
    ])
    expect(shown!.resolved).toBe(true)
    refuse()
    const [after] = threadsWithWrites([thread], store.all(), here, 'me')
    expect(after!.comments).toHaveLength(1)
    expect(after!.resolved).toBe(true)
  })

  it('never shows a comment twice once a read has it, but does show the same words said again later', () => {
    const store = shownWriteStore()
    store.show(here, { kind: 'comment', body: 'Done' })
    const read = { id: 'c9', author: 'me', bot: false, trusted: true, body: 'Done ', createdAt: Date.now(), own: true }
    expect(conversationWithWrites([read], store.all(), here, 'me')).toEqual([read])
    const old = { ...read, createdAt: Date.now() - 60 * 60_000 }
    expect(conversationWithWrites([old], store.all(), here, 'me')).toHaveLength(2)
  })

  it('stays on the host and pull request it was made on', () => {
    const store = shownWriteStore()
    store.show(here, { kind: 'update', update: { title: 'New title' } })
    const lists = [{ repoId: 'r', pullRequests: [pr] }] as unknown as RepositoryPullRequests[]
    expect(listsWithWrites(lists, store.all(), 'host')[0]!.pullRequests[0]!.title).toBe('New title')
    expect(listsWithWrites(lists, store.all(), 'other')[0]!.pullRequests[0]!.title).toBe('Add export')
    expect(threadsWithWrites([thread], store.all(), writePlace('other', URL), 'me')).toEqual([thread])
  })

  it('leaves a merge to the service: nothing says merged before it answers', () => {
    const store = shownWriteStore()
    store.show(here, { kind: 'action', action: { kind: 'merge', method: 'squash', deleteBranch: true } })
    expect(pullRequestWithWrites(pr, store.all(), here).state).toBe('open')
  })
})

describe('letting go of a write', () => {
  it('knows when a read has it', () => {
    const ready = { kind: 'action', action: { kind: 'ready' } } as const
    expect(readHasWrite(pr, ready)).toBe(false)
    expect(readHasWrite({ ...pr, draft: false }, ready)).toBe(true)
    // A closed pull request leaves the open list; a reopened one must come back to it.
    expect(readHasWrite(undefined, { kind: 'action', action: { kind: 'close' } })).toBe(true)
    expect(readHasWrite(undefined, { kind: 'action', action: { kind: 'reopen' } })).toBe(false)
  })

  it('looks again only a few times for a write the service is slow to list', async () => {
    const wait = vi.fn(async () => {})
    const read = vi.fn(async () => false)
    await untilListed(read, wait)
    expect(read).toHaveBeenCalledTimes(3)
    const found = vi.fn(async () => true)
    await untilListed(found, wait)
    expect(found).toHaveBeenCalledTimes(1)
  })
})
