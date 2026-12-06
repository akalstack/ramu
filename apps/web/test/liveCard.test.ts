import { existsSync, readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { LiveCard, UptimeStatus } from '@ramu/shared/types/deploy'
import type { MenuEntry } from '../src/Menu'

const state = vi.hoisted(() => ({
  menu: [] as unknown[],
  invoked: [] as unknown[][],
  selected: [] as unknown[],
  viewOnly: false,
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values?: Record<string, string>) =>
    text.replace(/\{(\d+)\}/g, (_, index: string) => values?.[index] ?? ''),
}))
vi.mock('../src/ipc', () => ({ invoke: vi.fn(async () => {}), invokerFor: () => vi.fn() }))
vi.mock('../src/Menu', () => ({
  Menu: ({ items }: { items: unknown[] }) => {
    state.menu = items
    return null
  },
  Dialog: () => null,
}))
vi.mock('@tanstack/react-query', async () => ({
  ...(await vi.importActual<typeof import('@tanstack/react-query')>('@tanstack/react-query')),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: () => ({ data: undefined }),
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ viewOnly: state.viewOnly, canWrite: () => !state.viewOnly }),
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({
    id: 'mac',
    isLocal: true,
    status: 'connected',
    invoke: async (...args: unknown[]) => {
      state.invoked.push(args)
    },
  }),
}))
vi.mock('../src/workspace/HostSelection', () => ({
  useHostSelection: () => ({
    activeHost: 'mac',
    select: (...args: unknown[]) => state.selected.push(args),
  }),
}))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({}), useWorkspaceOf: () => null }))
vi.mock('../src/routines/routineLinks', () => ({ showRoutine: vi.fn() }))
vi.mock('../src/sidebar/projects/CiSetup', () => ({ CiSetupDialog: () => null }))
vi.mock('../src/live/LiveAddress', () => ({ LiveAddressSection: () => null }))
vi.mock('../src/live/LocalApp', () => ({ LocalAppSection: () => null }))
vi.mock('../src/live/ProductionDatabase', () => ({ ProductionDatabaseSection: () => null }))
vi.mock('../src/live/ShipSection', () => ({ ShipSection: () => null }))
import { LiveCardView } from '../src/live/LiveCard'

const uptime = (fields: Partial<UptimeStatus> = {}): UptimeStatus => ({
  enabled: true,
  address: 'https://shop.example',
  source: 'saved',
  url: 'https://shop.example/',
  last: { at: Date.UTC(2026, 11, 5, 9), result: 'up', status: 200, ms: 80, failure: null },
  downSince: null,
  gap: null,
  incident: null,
  deployedAt: null,
  ...fields,
})
const card = (fields: Partial<LiveCard> = {}): LiveCard => ({
  projectId: 'p1',
  projectName: 'shop',
  uptime: uptime(),
  incidentTitle: null,
  deploys: [
    {
      repoId: 'r1',
      name: 'shop',
      branch: 'main',
      commit: 'abc',
      checks: [{ name: 'Vercel', state: 'success', url: 'https://vercel.com/d/1' }],
    },
  ],
  local: { state: 'off', mode: null, lasting: null, url: null, error: null, since: null },
  dailyCheck: null,
  autoDeploy: true,
  ...fields,
})
const render = (value: LiveCard) => renderToStaticMarkup(createElement(LiveCardView, { card: value }))
const menu = () => state.menu as Exclude<MenuEntry, { separator: true } | { heading: string }>[]
const entry = (key: string) => menu().find((item) => item.key === key)!

beforeEach(() => {
  state.menu = []
  state.invoked = []
  state.selected = []
  state.viewOnly = false
})

it('shows an app that answers with its address and the latest deploy’s checks, and no incident actions', () => {
  const html = render(card())
  expect(html).toContain('shop')
  expect(html).toContain('>Up<')
  expect(html).toContain('https://shop.example')
  expect(html).toContain('Vercel · Passed')
  expect(html).not.toContain('Fix it')
})

it('leads a down app with Open for Ramu’s thread and Fix it, which turns into a note once asked', () => {
  const down = card({
    uptime: uptime({
      downSince: 1,
      incident: { taskId: 't-down', openedAt: 1, fixAskedAt: null },
      last: { at: 2, result: 'down', status: 502, ms: 30, failure: null },
    }),
    incidentTitle: 'Down: shop.example',
  })
  const html = render(down)
  expect(html).toContain('>Down<')
  expect(html).toContain('Ramu is looking into it in Down: shop.example.')
  expect(html).toContain('Open</button>')
  expect(html).toContain('Fix it</button>')
  const asked = render({ ...down, uptime: { ...down.uptime, incident: { ...down.uptime.incident!, fixAskedAt: 3 } } })
  expect(asked).toContain('Asked to fix it')
})

it('says when the watch is off and when there is nothing to watch yet', () => {
  expect(render(card({ uptime: uptime({ enabled: false }) }))).toContain('Not watched')
  expect(render(card({ uptime: uptime({ address: null, source: null, last: null }) }))).toContain(
    'No live address yet.',
  )
})

it('holds the project’s live settings in its menu, each acting on the card’s host', async () => {
  render(card())
  expect(menu().map((item) => item.key)).toEqual([
    'address',
    'forget',
    'watch',
    'auto-deploy',
    'ship',
    'separator-1',
    'daily',
    'database',
    'ci',
    'separator-2',
    'local',
  ])
  entry('watch').onSelect!()
  entry('auto-deploy').onSelect!()
  entry('daily').onSelect!()
  entry('forget').onSelect!()
  await vi.waitFor(() => expect(state.invoked).toHaveLength(4))
  expect(state.invoked).toEqual([
    ['deploy.setUptime', 'p1', false],
    ['ship.setOptions', 'p1', { autoDeploy: false }],
    ['deploy.checkDaily', 'p1'],
    ['deploy.setLiveAddress', 'p1', null],
  ])
})

it('offers Stop for an app running on this computer, and no menu to a viewer', async () => {
  render(
    card({
      local: { state: 'running', mode: 'container', lasting: null, url: 'https://a.example', error: null, since: 1 },
    }),
  )
  expect(entry('local').label).toBe('Stop running on this computer')
  entry('local').onSelect!()
  await vi.waitFor(() => expect(state.invoked).toEqual([['deploy.localStop', 'p1']]))
  state.viewOnly = true
  state.menu = []
  render(card())
  expect(state.menu).toEqual([])
})

it('leaves nothing about the live app in the project menu, but keeps every project’s Delivery… there', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const file = read('../src/workspace/ProjectActions.tsx')
  expect(file).not.toMatch(/Live app|LiveApp|deploy\./)
  expect(file).toMatch(/key: 'delivery'[\s\S]*Delivery…[\s\S]*openDelivery\(host\.id, project\.id, project\.name\)/)
  // The dialog it opens is the full delivery settings.
  expect(read('../src/live/DeliveryDialogs.tsx')).toMatch(/<ShipSection projectId=\{projectId\} \/>/)
  expect(existsSync(new URL('../src/sidebar/projects/LiveAppDialog.tsx', import.meta.url))).toBe(false)
})
