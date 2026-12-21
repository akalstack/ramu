import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeCodeInstalledPlugin, ClaudeCodePlugins } from '../src/claudeCodePlugins'
import { claudeCodeRows } from '../src/claudeCodePlugins'
import { installAsk, PluginReviews, shareAsk, updateAsk } from '../src/pluginReviews'
import type { InstalledPlugin, PluginListing, PluginReview } from '../src/plugins'

const listing = (name: string, extra: Partial<PluginListing> = {}): PluginListing => ({
  name,
  description: `${name} plugin`,
  version: '1.0.0',
  author: 'Akalstack',
  homepage: null,
  category: 'deploy',
  keywords: [],
  trust: 'official',
  adds: { connectors: ['vercel'], skills: 2 },
  refusal: null,
  installed: false,
  commit: 'a'.repeat(40),
  ...extra,
})

/** A host that answers when told to, so a read can be caught on its way. */
function host() {
  const waiting: { target: string; answer: (id: string) => void; refuse: (why: string) => void }[] = []
  const dropped: string[] = []
  const reviews = new PluginReviews({
    read: (ask) =>
      new Promise((resolve, reject) =>
        waiting.push({
          target: ask.target,
          answer: (id) => resolve({ id, name: ask.name } as PluginReview),
          refuse: (why) => reject(new Error(why)),
        }),
      ),
    drop: (id) => void dropped.push(id),
  })
  return { reviews, waiting, dropped }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('what a permission screen opens on', () => {
  it('is everything the list knows, with nothing about what the plugin may do', () => {
    expect(installAsk('vercel', listing('vercel'))).toMatchObject({
      method: 'plugins.review',
      target: 'vercel',
      trust: 'official',
      version: '1.0.0',
      author: 'Akalstack',
      adds: [
        { kind: 'Connector', name: 'vercel' },
        { kind: 'Skills', name: '2' },
      ],
    })
  })

  it('works for a name the index does not list, and for a host that sends no commit', () => {
    expect(installAsk('gone')).toMatchObject({ target: 'gone', trust: null, version: null, adds: [] })
    expect(installAsk('vercel', listing('vercel', { commit: undefined })).key).toBe('install:vercel@:1.0.0')
  })
})

describe('reviews kept on the page', () => {
  it('reads a plugin once for the same commit, from the pointer to the open screen', async () => {
    const { reviews, waiting } = host()
    const ask = installAsk('vercel', listing('vercel'))
    reviews.ahead(ask)
    expect(reviews.peek(ask)).toBeNull()
    const opened = reviews.read(ask)
    expect(waiting).toHaveLength(1)
    waiting[0]!.answer('r1')
    expect((await opened).id).toBe('r1')
    // Closed and opened again: there at once.
    expect(reviews.peek(installAsk('vercel', listing('vercel')))?.id).toBe('r1')
  })

  it('reads again for another commit, and for another installed version', async () => {
    const { reviews, waiting } = host()
    reviews.ahead(installAsk('vercel', listing('vercel')))
    reviews.ahead(installAsk('vercel', listing('vercel', { commit: 'b'.repeat(40) })))
    expect(waiting).toHaveLength(2)
    const installed = (commit: string, update: string) =>
      ({
        id: 'p1',
        name: 'vercel',
        version: '1',
        source: { commit },
        update: { version: '2', commit: update, widens: false },
        parts: { connectors: [], skills: [], mcp: [], routines: [], cli: null },
      }) as unknown as InstalledPlugin
    const keys = [installed('a', 'b'), installed('a', 'c'), installed('b', 'c')].map((plugin) => updateAsk(plugin).key)
    expect(new Set(keys).size).toBe(3)
  })

  it('does not keep a failed read, so Try again asks the host again', async () => {
    const { reviews, waiting } = host()
    const ask = installAsk('vercel', listing('vercel'))
    const first = reviews.read(ask)
    waiting[0]!.refuse('No network')
    await expect(first).rejects.toThrow('No network')
    void reviews.read(ask)
    expect(waiting).toHaveLength(2)
  })

  it('reads again once confirmed, because the host used that review up', async () => {
    const { reviews, waiting, dropped } = host()
    const ask = installAsk('vercel', listing('vercel'))
    const read = reviews.read(ask)
    waiting[0]!.answer('r1')
    await read
    reviews.used(ask)
    expect(reviews.peek(ask)).toBeNull()
    expect(dropped).toEqual([])
  })

  it('lets a review go before the host would, and lets the oldest go past the limit', async () => {
    const { reviews, waiting, dropped } = host()
    const ask = installAsk('p0', listing('p0'))
    const read = reviews.read(ask)
    waiting[0]!.answer('r0')
    await read
    for (let i = 1; i <= 12; i++) reviews.ahead(installAsk(`p${i}`, listing(`p${i}`)))
    expect(dropped).toEqual(['r0'])
    waiting[12]!.answer('r12')
    await vi.advanceTimersByTimeAsync(20 * 60_000)
    expect(reviews.peek(installAsk('p12', listing('p12')))).toBeNull()
    expect(dropped).toEqual(['r0', 'r12'])
  })

  it('drops everything when the page closes, also what was still on its way', async () => {
    const { reviews, waiting, dropped } = host()
    reviews.ahead(installAsk('a', listing('a')))
    reviews.ahead(installAsk('b', listing('b')))
    waiting[0]!.answer('ra')
    await vi.advanceTimersByTimeAsync(0)
    reviews.clear()
    waiting[1]!.answer('rb')
    await vi.advanceTimersByTimeAsync(0)
    expect(dropped).toEqual(['ra', 'rb'])
  })
})

describe('Browse’s Claude Code group', () => {
  const plugin = (name: string, marketplace: string) =>
    ({
      id: `${name}@${marketplace}`,
      name,
      marketplace,
      version: '1',
      parts: { skills: ['s'], commands: ['c'], agents: [], mcp: ['m'], claudeOnly: ['Hooks'] },
      mirror: null,
    }) as unknown as ClaudeCodeInstalledPlugin
  const offer = (name: string, market: string, installed = false) => ({
    id: `${name}@${market}`,
    name,
    description: '',
    category: null,
    installed,
    command: '',
  })
  const state = (source: string): ClaudeCodePlugins => ({
    available: true,
    accountId: 'default',
    installed: [plugin('vercel', 'ramu-plugins'), plugin('alpha', 'other')],
    marketplaces: [
      {
        name: 'ramu-plugins',
        source,
        plugins: [offer('fly-cli', 'ramu-plugins'), offer('only-there', 'ramu-plugins')],
      },
      { name: 'other', source: 'someone/other', plugins: [offer('fly-cli', 'other'), offer('alpha', 'other', true)] },
    ],
  })
  const ids = (rows: { id: string }[]) => rows.map((row) => row.id)

  it('leaves a plugin of Ramu’s own index to Ramu’s entry, however the marketplace was added', () => {
    for (const source of [
      'akalstack/ramu-plugins',
      'Akalstack/Ramu-Plugins',
      'https://github.com/akalstack/ramu-plugins.git',
      'git@github.com:akalstack/ramu-plugins.git',
    ]) {
      const rows = claudeCodeRows(state(source), ['vercel', 'fly-cli'])
      expect(ids(rows.installed)).toEqual(['alpha@other'])
      // The same name from someone else's marketplace is another plugin.
      expect(ids(rows.offers)).toEqual(['only-there@ramu-plugins', 'fly-cli@other'])
    }
  })

  it('waits for Ramu’s list before showing any of them, and shows them all when it lists none', () => {
    expect(ids(claudeCodeRows(state('akalstack/ramu-plugins'), null).installed)).toEqual(['alpha@other'])
    expect(ids(claudeCodeRows(state('akalstack/ramu-plugins'), []).installed)).toEqual([
      'vercel@ramu-plugins',
      'alpha@other',
    ])
  })

  it('opens a shared plugin’s screen by its Claude Code id, with its marketplace for an origin', () => {
    expect(shareAsk(plugin('alpha', 'other'))).toMatchObject({
      method: 'claudePlugins.review',
      target: 'alpha@other',
      trust: 'community',
      origin: { kind: 'marketplace', name: 'other' },
      adds: [
        { kind: 'Skill', name: 's' },
        { kind: 'Skill', name: 'c' },
        { kind: 'MCP server', name: 'm' },
      ],
    })
  })
})
