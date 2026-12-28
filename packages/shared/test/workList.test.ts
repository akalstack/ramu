import { describe, expect, it } from 'vitest'
import { byPlace } from '../src/cursorPager'
import { listWorkPulls, pullPlace, pullRepository, type WorkPullPage } from '../src/chat/workPages'
import { heldPulls, workArtifactList, workPullList, type HeldPull, type WorkHost } from '../src/chat/workList'
import type { RamuMethods } from '../src/api'
import type { Task } from '../src/types'

const pull = (number: number, updatedAt: number, state = 'merged', repository = 'acme/api') =>
  heldPulls([
    {
      id: `t${number}`,
      title: `Thread ${number}`,
      doneAt: updatedAt,
      lastActiveAt: 0,
      pullRequest: { url: `https://github.com/${repository}/pull/${number}`, number, title: `Change ${number}`, state },
    } as unknown as Task,
  ])[0]!

/** A host as `work.pullRequests` answers, over `all`. */
function hosts(all: Record<string, HeldPull[]>) {
  const calls: { host: string; cursor: string | null }[] = []
  const state = { fail: '' }
  const list = workPullList((async (
    host: string,
    _method: string,
    ...args: Parameters<RamuMethods['work.pullRequests']>
  ) => {
    const [, filter, cursor, limit] = args
    calls.push({ host, cursor })
    if (state.fail) throw new Error(state.fail)
    const { listed, ...whole } = listWorkPulls(all[host]!, filter)
    const after = cursor ? (JSON.parse(cursor) as { at: number; id: string }) : null
    const rest = listed.filter((entry) => !after || byPlace(pullPlace(entry), after) > 0)
    const items = rest.slice(0, limit)
    const place = rest.length > items.length ? pullPlace(items.at(-1)!) : null
    return { items, next: place && { ...place, cursor: JSON.stringify(place) }, ...whole } satisfies WorkPullPage
  }) as never)
  return { list, calls, state }
}
const at = (id: string, held: HeldPull[] = [], online = true): WorkHost<HeldPull> => ({ id, scope: {}, online, held })
const many = (count: number, from: number, step = 1) =>
  Array.from({ length: count }, (_, index) => pull(from + index, 10_000 - index * step))

describe('the pull requests of a project', () => {
  it('names a repository from the address of any service', () => {
    expect(pullRepository('https://github.com/acme/api/pull/12/files')).toBe('acme/api')
    expect(pullRepository('https://gitlab.com/acme/tools/web/-/merge_requests/4')).toBe('acme/tools/web')
    expect(pullRepository('https://bitbucket.org/acme/api/pull-requests/9')).toBe('acme/api')
    expect(pullRepository('https://dev.azure.com/acme/Shop/_git/api/pullrequest/3')).toBe('acme/Shop/_git/api')
    expect(pullRepository('not an address')).toBe('')
  })

  it('shows what the device holds at once, then the whole list a step at a time, merged across hosts', async () => {
    const mac = many(130, 1)
    const mini = many(130, 1000, 2)
    const { list, calls } = hosts({ mac, mini })
    const both = [at('mac', mac.slice(0, 3)), at('mini')]
    expect(list.view(both, {}).rows).toHaveLength(3)
    await list.read()
    expect(list.view(both, {})).toMatchObject({ total: 260, more: true, error: null })
    // A press counts once however often it is made.
    await Promise.all([list.more(), list.more()])
    const asked = calls.length
    while (list.view(both, {}).more) await list.more()
    expect(asked).toBeLessThan(6)
    const { rows } = list.view(both, {})
    expect(rows).toHaveLength(260)
    expect(new Set(rows.map((row) => row.pullRequest.url)).size).toBe(260)
    expect(rows.map((row) => row.updatedAt)).toEqual(rows.map((row) => row.updatedAt).sort((a, b) => b - a))
  })

  it('starts over with a filter, on what is held until the host answers, and keeps what the whole list has', async () => {
    const mac = [...many(120, 1), pull(500, 1, 'open', 'acme/web')]
    const { list, calls } = hosts({ mac })
    const held = [at('mac', mac.slice(0, 5))]
    list.view(held, {})
    await list.read()
    expect(list.view(held, {}).rows[0]!.pullRequest.number).toBe(500)
    const filter = { repository: 'acme/web' }
    // Nothing held matches, so the rows stay until the host says which do.
    const before = list.view(held, filter)
    expect(before).toMatchObject({ waiting: true, total: 121, more: false })
    expect(before.rows).toHaveLength(100)
    await list.read()
    const view = list.view(held, filter)
    expect(view.rows.map((row) => row.pullRequest.number)).toEqual([500])
    expect(view.values).toEqual({ states: ['open', 'merged'], checks: [], repositories: ['acme/api', 'acme/web'] })
    expect(calls.at(-1)).toEqual({ host: 'mac', cursor: null })
  })

  it('keeps the held rows with an older or failing host, says why, and reads on once it answers', async () => {
    const mac = many(120, 1)
    const { list, state } = hosts({ mac })
    const held = [at('mac', mac.slice(0, 5))]
    list.view(held, {})
    state.fail = 'Unknown method work.pullRequests'
    await list.read()
    expect(list.view(held, {})).toMatchObject({ total: 5, more: false, error: null })
    state.fail = 'No answer'
    await list.read()
    expect(list.view(held, {})).toMatchObject({ total: 5, error: 'No answer' })
    state.fail = ''
    await list.read()
    expect(list.view(held, {})).toMatchObject({ total: 120, more: true, error: null })
    state.fail = 'No answer'
    await list.more()
    expect(list.view(held, {}).rows).toHaveLength(100)
    expect(list.view(held, {})).toMatchObject({ more: true, error: 'No answer' })
    state.fail = ''
    await list.more()
    expect(list.view(held, {}).rows).toHaveLength(120)
  })

  it('does not wait for a host that is away', async () => {
    const { list, calls } = hosts({ mac: many(3, 1), mini: [] })
    const both = [at('mac'), at('mini', [pull(50, 99_999)], false)]
    list.view(both, {})
    await list.read()
    expect(list.view(both, {}).rows.map((row) => row.pullRequest.number)).toEqual([50, 1, 2, 3])
    expect(calls.map((call) => call.host)).toEqual(['mac'])
  })

  it('counts the open and the finished ones a filter leaves, and a search of its own leaves the list alone', async () => {
    const { list } = hosts({ mac: [pull(1, 5, 'open'), ...many(120, 2)], mini: [pull(500, 4, 'closed', 'acme/web')] })
    const both = [at('mac'), at('mini')]
    list.view(both, {})
    await list.read()
    expect(list.view(both, {}).counts).toEqual({ open: 1, done: 121 })
    const own = list.another()
    own.view(both, { repository: 'acme/web' })
    await own.read()
    expect(own.view(both, { repository: 'acme/web' })).toMatchObject({ total: 122, counts: { open: 0, done: 1 } })
    expect(list.view(both, {})).toMatchObject({ counts: { open: 1, done: 121 }, more: true })
  })

  it('lists the artifacts, and with an older host those of the threads the device holds', async () => {
    const page = (id: string, changedAt: number, sessionId = 's', pinned = false) => ({
      id,
      title: `Page ${id}`,
      changedAt,
      sessionId,
      pinned,
      kind: 'page',
    })
    const asked: unknown[] = []
    const list = workArtifactList(
      (async (_host: string, method: string, ...args: unknown[]) => {
        asked.push([method, args[0]])
        if (method === 'agent.files') return { added: [], sessions: { s: 't1' } }
        if (method === 'artifacts.list') return [page('a', 1, 's', true), page('b', 2), page('c', 3, 'other')]
        throw new Error('Unknown method work.artifacts')
      }) as never,
      () => ({ threads: ['t1'], sessions: {} }),
    )
    const mac: WorkHost[] = [{ id: 'mac', scope: { chat: 't1' }, online: true, held: [] }]
    list.view(mac, {})
    await list.read()
    expect(list.view(mac, {})).toMatchObject({
      rows: [{ id: 'a' }, { id: 'b' }],
      total: 2,
      values: { pinned: true, kinds: ['page'] },
      more: false,
    })
    expect(asked).toContainEqual(['agent.files', ['t1']])
    list.view(mac, { query: 'page b' })
    await list.read()
    expect(list.view(mac, { query: 'page b' })).toMatchObject({ rows: [{ id: 'b' }], total: 2 })
  })
})
