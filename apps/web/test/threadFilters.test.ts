import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  sections: [] as unknown[],
  stored: new Map<string, string>(),
}))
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

const { filteredHost, setThreadFilters, showThreads } = await import('../src/sidebar/threadFilters')
// The window keeps the rest of the filter; the host is the device's.
const current = async () => ({ ...JSON.parse(state.stored.get('ramu:thread-filters')!), host: filteredHost() })

beforeEach(() => {
  state.sections = []
  setThreadFilters({ show: 'all', project: null, host: null, identity: null })
})

it('opens the sidebar list narrowed as Settings and the command menu ask', async () => {
  // The command menu's and Settings search's Archived threads.
  showThreads({ archived: true })
  expect(await current()).toEqual({ show: 'archived', project: null, host: null, identity: null })
  expect(state.sections).toEqual(['threads'])
  // Settings → Projects → a project's threads: that project on its host, the rest cleared.
  setThreadFilters({ show: 'running', identity: 'Work' })
  showThreads({ project: 'ramu', host: 'mini' })
  expect(await current()).toEqual({ show: 'all', project: 'ramu', host: 'mini', identity: null })
  expect(state.sections).toEqual(['threads', 'threads'])
})

it('keeps the host the device narrows to when the list opens for something else, and leaves it out of the window', async () => {
  setThreadFilters({ host: 'mini' })
  showThreads({ archived: true })
  expect(await current()).toEqual({ show: 'archived', project: null, host: 'mini', identity: null })
  expect(JSON.parse(state.stored.get('ramu:thread-filters')!)).not.toHaveProperty('host')
  setThreadFilters({ host: null })
  expect(filteredHost()).toBeNull()
})
