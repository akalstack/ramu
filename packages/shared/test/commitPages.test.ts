import { describe, expect, it, vi } from 'vitest'
import { COMMIT_PAGE, CommitPages } from '../src/commitPages'
import type { GitCommit } from '../src/types/git'

const commit = (oid: string, extra: Partial<GitCommit> = {}) => ({ oid, subject: oid, ...extra }) as GitCommit
/** A host whose branch is these commits, newest first. */
function host(all: string[]) {
  const read = vi.fn(async (head: string, skip: number, limit: number) => {
    const from = all.slice(all.indexOf(head) + skip)
    return { commits: from.slice(0, limit).map((oid) => commit(oid)), more: from.length > limit }
  })
  const first = () => all.slice(0, COMMIT_PAGE).map((oid) => commit(oid))
  return { read, first, pages: new CommitPages(read) }
}
const names = (count: number, name = 'c') => Array.from({ length: count }, (_, index) => `${name}${index}`)
const oids = (commits: readonly GitCommit[]) => commits.map((entry) => entry.oid)

describe('commits past the first page', () => {
  it('adds the next ones below to the end, counting a double press once', async () => {
    const all = names(75)
    const { pages, first, read } = host(all)
    const newest = [commit('theirs', { incoming: true }), ...first()]
    await pages.update(newest)
    await Promise.all([pages.loadMore(), pages.loadMore()])
    expect(read).toHaveBeenCalledTimes(1)
    expect(pages.commits(newest)).toHaveLength(61)
    await pages.loadMore()
    expect(oids(pages.commits(newest))).toEqual(['theirs', ...all])
    expect(pages.more).toBe(false)
  })

  it('reads the same stretch again from the new commit when the branch moves, and not for a push', async () => {
    const all = names(100)
    const { pages, first, read } = host(all)
    await pages.update(first())
    await pages.loadMore()
    await pages.update(first().map((entry) => ({ ...entry, outgoing: false })))
    expect(read).toHaveBeenCalledTimes(1)
    all.unshift(...names(35, 'new'))
    const moved = first()
    await pages.update(moved)
    expect(oids(pages.commits(moved))).toEqual(all.slice(0, 60))
    expect(pages.more).toBe(true)
  })

  it('keeps the rows when a page fails and reads it on the next press, and offers none on an older host', async () => {
    const { pages, first, read } = host(names(90))
    const newest = first()
    await pages.update(newest)
    read.mockRejectedValueOnce(new Error('connection lost'))
    await pages.loadMore()
    expect(pages.error).toBe('connection lost')
    expect(pages.commits(newest)).toHaveLength(30)
    await pages.loadMore()
    expect(pages.error).toBeNull()
    expect(pages.commits(newest)).toHaveLength(60)
    read.mockRejectedValueOnce(new Error('Unknown method: git.historyPage'))
    await pages.loadMore()
    expect(pages.more).toBe(false)
    expect(pages.error).toBeNull()
  })
})
