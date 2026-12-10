import { expect, it, vi } from 'vitest'
import {
  interactiveFollowup,
  interactiveHtml,
  readInteractiveState,
  type InteractiveReference,
} from '../src/interactive'
import { interactivePaletteFromVariant, interactiveThemeVariables } from '../src/interactiveTheme'
import { DEFAULT_DARK, DEFAULT_LIGHT } from '../src/theme'
import { interactiveStorage } from '../src/interactiveStorage'
import { claimInteractive } from '../src/interactiveLease'
it('rejects malformed, cyclic and oversized state without trusting generated messages', () => {
  expect(readInteractiveState({ controls: [], custom: { step: 3 } })).toEqual({ controls: [], custom: { step: 3 } })
  expect(readInteractiveState({ controls: [], custom: null, storage: { theme: 'dark' } })).toEqual({
    controls: [],
    custom: null,
    storage: { theme: 'dark' },
  })
  for (const value of [
    null,
    { controls: [] },
    { controls: [{ key: 'x', value: 4, checked: false }], custom: null },
    { controls: [], custom: 'x'.repeat(33_000) },
    { controls: [], custom: null, storage: Object.fromEntries(Array.from({ length: 257 }, (_, i) => [`k${i}`, 'v'])) },
    { controls: [], custom: null, storage: { ['k'.repeat(513)]: 'v' } },
    {
      controls: [
        { key: 'same', value: 'a', checked: false },
        { key: 'same', value: 'b', checked: false },
      ],
      custom: null,
    },
    { controls: [{ key: 'label', value: 'a', checked: false, label: 'x'.repeat(201) }], custom: null },
  ])
    expect(readInteractiveState(value)).toBeNull()
  const cycle: Record<string, unknown> = {}
  cycle.self = cycle
  expect(readInteractiveState(cycle)).toBeNull()
})
it('keeps values separate by version/host and bounds the offline document cache', () => {
  const values = new Map<string, string>(),
    storage = {
      getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => {
        values.set(k, v)
      },
    }
  const a = interactiveStorage(storage, 'hostA'),
    b = interactiveStorage(storage, 'hostB')
  const ref = {
    id: 'content',
    version: 1,
    sessionId: 's',
    network: { resources: [], connect: [] },
    title: 'Capacity',
    summary: 'Adjust people',
    digest: 'hash',
    createdAt: 1,
    checked: true,
  } satisfies InteractiveReference
  a.saveState('content', 1, { controls: [], custom: { people: 4 } })
  a.saveDocument({ reference: ref, html: '<p>Saved</p>', preview: null })
  expect(interactiveStorage(storage, 'hostA').state('content', 1)?.custom).toEqual({ people: 4 })
  expect(a.state('content', 2)).toBeNull()
  expect(b.document('content', 1)).toBeNull()
  expect(interactiveFollowup(ref, a.state('content', 1))).toContain('version 1, digest hash')
  expect(interactiveFollowup(ref, a.state('content', 1))).toContain('"people":4')
  for (let version = 2; version <= 8; version++)
    a.saveDocument({ reference: { ...ref, version }, html: 'new', preview: null })
  expect(a.document('content', 1)).toBeNull()
  expect(a.state('content', 1)?.custom).toEqual({ people: 4 })
  a.saveState('content', 1, null)
  expect(a.state('content', 1)).toBeNull()
})
it('revokes the previous runtime when another document opens', () => {
  let stopped = 0
  const release = claimInteractive(() => stopped++)
  const next = claimInteractive(() => stopped++)
  expect(stopped).toBe(1)
  release()
  next()
  const last = claimInteractive(() => stopped++)
  expect(stopped).toBe(1)
  last()
})

it('gives documents the full theme token set and live updates for numbered tokens', () => {
  const variables = interactiveThemeVariables(interactivePaletteFromVariant(DEFAULT_LIGHT, 'light'))
  expect(variables).toMatchObject({
    '--scheme': 'light',
    '--background': DEFAULT_LIGHT.colors.canvas,
    '--primary': DEFAULT_LIGHT.colors.accent,
    '--button': DEFAULT_LIGHT.colors.primary,
    '--chart-1': DEFAULT_LIGHT.colors.accent,
  })
  expect(Object.keys(variables)).toContain('--chart-6')
  const html = interactiveHtml('<p>x</p>', 'i')
  expect(html).toContain(`--surface:${DEFAULT_DARK.colors.raised}`)
  expect(html).toContain('@media(prefers-color-scheme:light)')
  expect(html).toContain('/^--[a-z0-9-]+$/')
})

it('round-trips attached Interactive Content so a sent message can show what it carried', async () => {
  const { interactiveAttachmentBlock, sentInteractiveAttachments } = await import('../src/interactive')
  const block = interactiveAttachmentBlock([
    { id: 'a1', version: 2, title: 'Plan "B" <draft>', detail: 'Current values', text: 'About it\n\n' },
  ])
  expect(block).toContain('About it\n</interactive-content>')
  expect(sentInteractiveAttachments(`Why?\n\n<ramu-context>\n${block}\n</ramu-context>`)).toEqual([
    { id: 'a1', version: 2, title: 'Plan "B" <draft>' },
  ])
  expect(sentInteractiveAttachments('<interactive-content id="x" version="1" title=not-json>')).toEqual([])
})

it('uses exact versioned network origins', async () => {
  const { interactiveCsp, interactiveOrigin } = await import('../src/interactive')
  const offline = interactiveCsp({ resources: [], connect: [] })
  // Only the document's own blob: assets; no network.
  expect(offline).toContain('connect-src blob:;')
  expect(offline).not.toContain('https:')
  expect(offline).not.toContain('unsafe-eval')
  const policy = { resources: ['https://images.example.com'], connect: ['https://data.example.com'] }
  const csp = interactiveCsp(policy)
  expect(csp).toContain('connect-src blob: https://data.example.com;')
  expect(csp).toContain('img-src data: blob: https://images.example.com;')
  expect(interactiveHtml('<p>Hi</p>', 'one', null, undefined, policy)).toContain(`content="${csp}"`)
  expect(interactiveOrigin('https://data.example.com/')).toBe('https://data.example.com')
  for (const origin of [
    'https://example.com/"; script-src *',
    'https://*.example.com',
    'https://localhost',
    'https://127.1',
    'https://[::1]',
    'https://foo.local',
  ])
    expect(() => interactiveOrigin(origin)).toThrow()
})

it('ships a bootstrap that parses in both page bridge modes', () => {
  for (const mode of ['host', 'fake'] as const) {
    const html = interactiveHtml('<p>x</p>', 'i', null, undefined, undefined, mode)
    expect(() => new Function(/<script>([\s\S]*?)<\/script>/.exec(html)![1]!)).not.toThrow()
  }
})

/** A stand-in for the browser's Storage, so the bootstrap can wrap its methods as it does the real prototype's. */
class MemoryStorage {
  private items: Map<string, string>
  constructor(initial: Record<string, string> = {}) {
    this.items = new Map(Object.entries(initial))
  }
  get length() {
    return this.items.size
  }
  key(index: number) {
    return [...this.items.keys()][index] ?? null
  }
  getItem(key: string) {
    return this.items.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.items.set(key, String(value))
  }
  removeItem(key: string) {
    this.items.delete(key)
  }
  clear() {
    this.items.clear()
  }
}

/** Runs a page's bootstrap against just enough of a window to call ramuContent and send it messages. */
function bootPage(
  mode: 'host' | 'fake',
  state: Parameters<typeof interactiveHtml>[2] = null,
  stored: Record<string, string> = {},
) {
  const script = /<script>([\s\S]*?)<\/script>/.exec(
    interactiveHtml('<p>x</p>', 'i', state, undefined, undefined, mode),
  )![1]!
  const sent: { type: string; value?: unknown; requestId?: string }[] = []
  const listeners: Record<string, (event: unknown) => void> = {}
  const parent = { postMessage: (message: { type: string }) => sent.push(message) }
  const window = {} as {
    ramuContent: Record<string, Record<string, (...args: unknown[]) => Promise<unknown>>>
    localStorage: Storage
  }
  const document = { hidden: false, addEventListener() {}, querySelectorAll: () => [] }
  // The frame's own origin keeps this between openings; a fresh device starts empty.
  window.localStorage = new MemoryStorage(stored) as unknown as Storage
  new Function('window', 'document', 'parent', 'Storage', 'addEventListener', script)(
    window,
    document,
    parent,
    MemoryStorage,
    (type: string, f: () => void) => {
      listeners[type] = f
    },
  )
  const receive = (type: string, value?: unknown) =>
    listeners.message!({ source: parent, data: { ramuInteractive: 1, instance: 'i', type, value } })
  return { page: window.ramuContent, sent, receive, document, storage: window.localStorage }
}

it('mirrors localStorage into shared state and restores it when the page opens again', async () => {
  vi.useFakeTimers()
  try {
    const first = bootPage('host')
    first.storage.setItem('theme', 'dark')
    await vi.advanceTimersByTimeAsync(50)
    const saved = first.sent.findLast((message) => message.type === 'state')?.value as
      { storage: Record<string, string> } | undefined
    expect(saved?.storage).toEqual({ theme: 'dark' })

    // Another device opens it: its empty storage starts from the host's copy.
    const reopened = bootPage('host', { controls: [], custom: null, storage: saved?.storage })
    expect(reopened.storage.getItem('theme')).toBe('dark')
    reopened.storage.setItem('theme', 'light')
    await vi.advanceTimersByTimeAsync(50)
    expect(reopened.sent.findLast((message) => message.type === 'state')?.value).toMatchObject({
      storage: { theme: 'light' },
    })

    // Another device saved first: the host's copy replaces this frame's storage.
    reopened.receive('restore', { controls: [], custom: null, storage: { theme: 'sepia' } })
    expect(reopened.storage.getItem('theme')).toBe('sepia')
    expect(reopened.storage.length).toBe(1)

    // Storage too large to mirror stays on the device and is not sent as a partial copy.
    const big = bootPage('host', null, { blob: 'x'.repeat(20_000) })
    big.storage.setItem('more', '1')
    await vi.advanceTimersByTimeAsync(50)
    const bigState = big.sent.findLast((message) => message.type === 'state')?.value as Record<string, unknown>
    expect(bigState).toBeDefined()
    expect(bigState.storage).toBeUndefined()
    expect(big.storage.getItem('blob')).toHaveLength(20_000)
  } finally {
    vi.useRealTimers()
  }
})

it('answers mail and calendar reads with sample data in preview', async () => {
  const { page } = bootPage('fake')
  const unread = (await page.mail!.list!({ unread: true })) as { unread: boolean; snippet: string }[]
  expect(unread.length).toBeGreaterThan(0)
  expect(unread.every((message) => message.unread && message.snippet)).toBe(true)
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const events = (await page.calendar!.events!({
    from: start.toISOString(),
    to: new Date(start.getTime() + 86_400_000).toISOString(),
  })) as { title: string }[]
  expect(events.map((event) => event.title)).toContain('Standup')
})

it('refreshes at most every minute, only while shown, and never calls a model from a refresh', async () => {
  vi.useFakeTimers()
  try {
    const { page, sent, receive } = bootPage('fake')
    let asked: Promise<unknown> | null = null
    const read = vi.fn(async () => {
      asked = page.ai!.ask!('Summarize') as Promise<unknown>
      asked.catch(() => {})
    })
    page.refresh!.every!(1000, read)
    expect(sent.at(-1)).toMatchObject({ type: 'refresh', value: { every: 60_000, running: false } })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(read).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(31_000)
    expect(read).toHaveBeenCalledTimes(1)
    await expect(asked).rejects.toThrow('never runs on a timer')
    // Offscreen, it waits; back on screen and overdue, it reads at once.
    receive('active', false)
    await vi.advanceTimersByTimeAsync(180_000)
    expect(read).toHaveBeenCalledTimes(1)
    receive('active', true)
    await vi.advanceTimersByTimeAsync(0)
    expect(read).toHaveBeenCalledTimes(2)
    // The card's refresh button reads now.
    receive('refresh-now')
    await vi.advanceTimersByTimeAsync(0)
    expect(read).toHaveBeenCalledTimes(3)
    // Outside a refresh the model is reached as before.
    const answer = page.ai!.ask!('Summarize')
    await vi.advanceTimersByTimeAsync(0)
    await expect(answer).resolves.toBe('Example answer')
  } finally {
    vi.useRealTimers()
  }
})
