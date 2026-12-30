import { describe, expect, it } from 'vitest'
import { isAbout, mergeAway, sameHash, type AwayChange, type AwayWant } from '../src/awayChanges'
import { awayChange, keeperOf } from '../src/customizeActions'
import { customizeNotes, customizeRows, toolSame, type HostSetup } from '../src/customizeList'
import type { PortableMcpServer } from '../src/toolSync'

const t = (text: string, values: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? key))

const web = (url = 'https://docs.example/mcp', name = 'docs'): PortableMcpServer => ({
  kind: 'mcp',
  name,
  transport: { type: 'http', url, headers: [] },
  providers: ['codex'],
  tools: {},
})
const item = (tool = web()) => ({
  kind: 'mcp' as const,
  name: tool.name,
  source: (tool.transport as { url: string }).url,
  same: toolSame(tool),
})
let made = 0
const change = (want: AwayWant, tool = web()): AwayChange => ({
  ...awayChange(item(tool), { hostId: 'book-id', name: 'MacBook' }, want),
  id: `c${++made}`,
})
const moved = { name: 'docs', url: 'https://new.example/mcp' }

describe('changes for a host that is away', () => {
  it('recognises the item before and after the edit in it', () => {
    const edit = change({ do: 'change', edit: moved })
    const at = (url: string) => ({ ...item(web(url)), same: sameHash(toolSame(web(url))) })
    expect(isAbout(edit, at('https://docs.example/mcp'))).toBe(true)
    expect(isAbout(edit, at('https://new.example/mcp'))).toBe(true)
    expect(isAbout(edit, at('https://other.example/mcp'))).toBe(false)
  })

  it('keeps an edit when the item is turned off after it, still about what that host has', () => {
    const edit = change({ do: 'change', edit: moved })
    const both = mergeAway(edit, change({ do: 'change', on: false }, web(moved.url)))
    expect(both.want).toEqual({ do: 'change', edit: moved, on: false })
    expect(both.same).toBe(edit.same)
    expect(both.becomes).toBe(edit.becomes)
    // Removing replaces both, and names what that host has rather than the edited one.
    const gone = mergeAway(both, change({ do: 'remove' }, web(moved.url)))
    expect(gone).toMatchObject({ want: { do: 'remove' }, same: edit.same, shown: 'https://docs.example/mcp' })
  })

  it('adds the edited server when the one still to be added is edited', () => {
    const add = change({ do: 'add', tool: web() })
    const merged = mergeAway(add, change({ do: 'change', edit: moved }))
    expect(merged.want).toMatchObject({ do: 'add', tool: { transport: { url: moved.url } } })
    expect(merged.same).toBe(sameHash(toolSame(web(moved.url))))
    expect(mergeAway(add, change({ do: 'remove' })).want).toEqual({ do: 'remove' })
  })

  it('keeps it on a linked host first, then on this device’s own, and on none that cannot', () => {
    const host = (hostId: string, sync: object, canAdminister = true) =>
      ({ hostId, mcp: { connections: [], canAdminister }, sync }) as unknown as HostSetup
    const own = host('own', { pending: [] })
    const linked = host('linked', { pending: [], links: ['book-id'] })
    expect(keeperOf([own, linked], 'own', 'book-id')).toBe('linked')
    expect(keeperOf([linked, own], 'own', 'someone')).toBe('own')
    expect(keeperOf([host('older', {}), host('locked', { pending: [] }, false)], 'own', 'book-id')).toBeNull()
  })

  it('shows what waits on its item, and one no connected host has as a row of its own', () => {
    const connection = {
      connection: {
        id: 'd1',
        name: 'docs',
        scope: { hostWide: true, projectIds: [] },
        transport: { type: 'http', url: 'https://docs.example/mcp', headerSecretRefs: {} },
      },
      status: 'disabled',
    }
    const off = change({ do: 'change', on: false })
    const gone = change({ do: 'remove' }, web('https://wiki.example/mcp', 'wiki'))
    const fresh = change({ do: 'add', tool: web('https://x.example/mcp', 'x') }, web('https://x.example/mcp', 'x'))
    const mini = {
      hostId: 'mini',
      mcp: { connections: [connection] },
      sync: { portable: { 'mcp:docs': web() }, waiting: [], pending: [off, gone, fresh] },
    } as unknown as HostSetup
    const rows = customizeRows('mcp', [mini], 2, t, [{ id: 'book', hostId: 'book-id' }])
    expect(rows.map((row) => [row.name, row.hosts.map((entry) => entry.waits?.change.id ?? entry.id)])).toEqual([
      ['docs', ['d1', off.id]],
      ['wiki', [gone.id]],
      ['x', [fresh.id]],
    ])
    expect(customizeNotes(rows[0]!, () => 'MacBook', t)).toContain('Waiting on MacBook')
    expect(rows.every((row) => !row.everywhere)).toBe(true)
    // Once it is connected the change has been handed over, so nothing waits here in its name.
    expect(customizeRows('mcp', [mini], 2, t).map((row) => row.name)).toEqual(['docs'])
  })
})
