import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  scope: [] as (string | null)[],
  sections: [] as unknown[],
  stored: new Map<string, string>(),
}))
vi.mock('../src/workspace/computers', () => ({ setHostScope: (id: string | null) => state.scope.push(id) }))
vi.stubGlobal('sessionStorage', {
  getItem: (key: string) => state.stored.get(key) ?? null,
  setItem: (key: string, value: string) => void state.stored.set(key, value),
})
vi.stubGlobal('window', {
  dispatchEvent: (event: CustomEvent) => state.sections.push(event.detail),
})
vi.stubGlobal(
  'CustomEvent',
  class {
    constructor(
      readonly type: string,
      readonly init: { detail: unknown },
    ) {}
    get detail() {
      return this.init.detail
    }
  },
)

const { clearThreadFilters, isFiltered, setThreadFilters, showThreads } = await import('../src/sidebar/threadFilters')
const current = async () => JSON.parse(state.stored.get('ramu:thread-filters')!)

beforeEach(() => {
  state.scope = []
  state.sections = []
  clearThreadFilters()
})

it('opens what the old All threads page was asked for as the filtered thread list in Threads', async () => {
  // The command menu's and Settings search's Archived threads.
  showThreads({ status: 'archived' })
  expect(await current()).toEqual({ status: 'archived', project: null, identity: null })
  expect(state.sections).toEqual(['threads'])
  expect(state.scope).toEqual([])
  // Settings → Projects → a project's threads: that project on its host, every other filter cleared.
  setThreadFilters({ identity: 'work' })
  showThreads({ project: 'ramu', host: 'mini' })
  expect(await current()).toEqual({ status: 'active', project: 'ramu', identity: null })
  expect(state.scope).toEqual(['mini'])
})

it('says when a filter narrows the list, and clears back to every active thread', async () => {
  expect(isFiltered({ status: 'active', project: null, identity: null })).toBe(false)
  for (const filters of [
    { status: 'done' as const, project: null, identity: null },
    { status: 'active' as const, project: 'ramu', identity: null },
    { status: 'active' as const, project: null, identity: 'work' },
  ])
    expect(isFiltered(filters)).toBe(true)
  setThreadFilters({ status: 'all', project: 'ramu' })
  clearThreadFilters()
  expect(await current()).toEqual({ status: 'active', project: null, identity: null })
})
