import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'

const KEY = 'ramu.new-chat-host'
const state = vi.hoisted(() => ({
  memory: new Map<string, string>(),
  status: {} as Record<string, string>,
  scope: null as string | null,
  filter: null as string | null,
  activeHost: 'mac',
  select: vi.fn(),
  effects: [] as (() => void)[],
}))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useEffect: (run: () => void) => void state.effects.push(run),
}))
vi.mock('../src/deviceStorage', () => ({
  deviceStorage: {
    getItem: (key: string) => state.memory.get(key) ?? null,
    setItem: (key: string, value: string) => void state.memory.set(key, value),
    removeItem: (key: string) => void state.memory.delete(key),
  },
}))
vi.mock('../src/hosts', () => ({ ownHostId: () => 'mac' }))
vi.mock('../src/navigation/SidebarChats', () => ({ useInAppChatHosts: () => () => true }))
vi.mock('../src/sidebar/threadFilters', () => ({ useThreadFilters: () => ({ host: state.filter }) }))
vi.mock('../src/workspace/computers', () => ({
  useComputers: () => ({
    scope: state.scope,
    computers: Object.entries(state.status).map(([id, status]) => ({ id, status })),
  }),
}))
vi.mock('../src/workspace/HostSelection', () => ({
  useHostSelection: () => ({ activeHost: state.activeHost, select: state.select }),
}))

const { chatSentOn, openedChatOn, pickChatHost, useOpenedChat, useStartChat } = await import('../src/chat/newChat')

function run<T>(hook: () => T): T {
  let result: T
  state.effects = []
  renderToStaticMarkup(
    createElement(() => {
      result = hook()
      return null
    }),
  )
  state.effects.forEach((effect) => effect())
  return result!
}
/** Presses New chat and returns the host it opened on. */
const press = () => {
  run(useStartChat)!()
  return state.select.mock.lastCall![0] as string
}
/** Draws New chat's screen on `host`, and returns the host it says it stands in for. */
const screen = (host: string, typed = false) => run(() => useOpenedChat(host, typed))

beforeEach(() => {
  openedChatOn('mac')
  state.memory.clear()
  state.status = { mac: 'connected', mini: 'connected', server: 'connected' }
  state.scope = state.filter = null
  state.activeHost = 'mac'
  state.select.mockClear()
})

it('starts on this computer until a host is used, whichever host is on screen', () => {
  state.activeHost = 'server'
  expect(press()).toBe('mac')
  expect(state.select).toHaveBeenCalledWith('mac', { kind: 'new', projectId: 'new-chat' })
  pickChatHost('mini')
  expect(press()).toBe('mini')
  chatSentOn('server')
  expect(press()).toBe('server')
})

it('starts on the host the window or the list is narrowed to, and remembers it once a chat is sent there', () => {
  state.filter = 'server'
  expect(press()).toBe('server')
  state.scope = 'mini'
  expect(press()).toBe('mini')
  expect(state.memory.get(KEY)).toBeUndefined()
  chatSentOn('mini')
  expect(state.memory.get(KEY)).toBe('mini')
})

it('uses another host while the remembered one is offline, keeps the memory and goes back to it', () => {
  pickChatHost('mini')
  state.status.mini = 'offline'
  expect(press()).toBe('mac')
  expect(screen('mac')).toBe('mini')
  chatSentOn('mac')
  expect(state.memory.get(KEY)).toBe('mini')
  state.status.mini = 'connected'
  expect(press()).toBe('mini')
  expect(screen('mini')).toBeNull()
})

it('comes back to a chat already begun when the remembered host returns, still as its stand-in', () => {
  pickChatHost('mini')
  state.status.mini = 'offline'
  press()
  screen('mac', true)
  state.status.mini = 'connected'
  expect(press()).toBe('mac')
  chatSentOn('mac')
  expect(press()).toBe('mini')
})

it('makes the stand-in the remembered host when the person picks it', () => {
  pickChatHost('mini')
  state.status.mini = 'offline'
  press()
  pickChatHost('mac')
  chatSentOn('mac')
  state.status.mini = 'connected'
  expect(press()).toBe('mac')
})

it('forgets a host that was removed, even if it is paired again', () => {
  pickChatHost('mini')
  delete state.status.mini
  expect(press()).toBe('mac')
  state.status.mini = 'connected'
  expect(press()).toBe('mac')
})

it('forgets the last remote host when no paired computers remain', () => {
  pickChatHost('mini')
  state.status = {}
  expect(press()).toBe('mac')
  expect(state.memory.get(KEY)).toBeUndefined()
})
