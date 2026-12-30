import { describe, expect, it, vi } from 'vitest'
import { AGENT_SETTINGS, SETTINGS_CATALOG } from '../src/settingsCatalog'
import { SETTINGS_MENU } from '../src/settingsMenu'
import {
  SECTION_SCOPES,
  SETTING_SCOPES,
  differsText,
  overrideChoices,
  parseSettingQueue,
  planSettingWrites,
  dropSettingWrites,
  parseLastKnown,
  parseLastKnownEntry,
  queueSettingWrites,
  queuedConflicts,
  queuedEdits,
  patchSettingEdits,
  refusalNotice,
  rememberLastKnown,
  settingScope,
  settingSpread,
  settingsSaveError,
  takeSettingWrites,
  writeStatus,
  writeOutcome,
  type ScopeHost,
} from '../src/settingScopes'
import type { SharedSetting } from '../src/settingsCompatibility'

const fields = (values: Record<string, unknown>): SharedSetting[] =>
  Object.entries(values).map(([path, value]) => ({ path, value, schema: { type: 'boolean' }, agentMayChange: true }))
const host = (id: string, values: Record<string, unknown> | undefined, extra: Partial<ScopeHost> = {}): ScopeHost => ({
  id,
  name: id,
  online: true,
  ...(values ? { settings: fields(values) } : {}),
  ...extra,
})
const t = (text: string, values: Record<string, unknown> = {}) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]))

describe('scope table', () => {
  it('gives every setting in the catalog exactly one scope, and names no setting the catalog lacks', () => {
    const rows = SETTINGS_CATALOG.flatMap((entry) => (entry.path ? [entry.path] : []))
    expect(rows.filter((path) => !(path in SETTING_SCOPES))).toEqual([])
    const paths = [...rows, ...AGENT_SETTINGS.flatMap((entry) => (entry.path ? [entry.path] : []))]
    // Settings without a row any more keep their scope, so a stored value still saves where it lives.
    // Approvals share the Questions row.
    const rowless = [
      'modelCatalogLookups',
      'notifications.notifyApprovals',
      'inAppChat',
      'warmHelpers',
      'defaultTerminalDock',
      'terminalTabPosition',
    ]
    expect(Object.keys(SETTING_SCOPES).filter((path) => !paths.includes(path))).toEqual(rowless)
  })
  it('gives every Settings page a scope', () => {
    expect(SETTINGS_MENU.filter((entry) => !(entry.id in SECTION_SCOPES))).toEqual([])
  })
  it('keeps preferences everywhere, machines per host and appearance on the device', () => {
    expect(settingScope('defaultAccess')).toBe('everywhere')
    expect(settingScope('notifications.notifyFinished')).toBe('everywhere')
    expect(settingScope('testDevices.slim')).toBe('host')
    expect(settingScope('keepAwake')).toBe('host')
    expect(settingScope('language')).toBe('device')
    expect(settingScope('reportsTogetherSeconds')).toBe('hybrid')
    // Outside the catalog, a setting follows its group.
    expect(settingScope('providerBinaries.codex.binary')).toBe('host')
    expect(settingScope('agentBrowser.providerOverrides.codex')).toBe('host')
    expect(settingScope('sidebarWidth')).toBe('device')
    expect(settingScope('somethingNew')).toBe('everywhere')
  })
})

describe('write planner', () => {
  const hosts = [
    host('laptop', { memory: true, keepAwake: false, language: 'en', reportsTogetherSeconds: 4 }),
    host('server', { memory: false, keepAwake: false, language: 'en', reportsTogetherSeconds: 16 }),
    host('mini', { memory: true, reportsTogetherSeconds: 4 }, { online: false }),
  ]
  const plan = (changes: { path: string; value: unknown }[], overrides = {}) =>
    planSettingWrites({ changes, hosts, editing: 'server', device: 'laptop', overrides, at: 1 })

  it('fans an everywhere change out to every connected host and holds it for an offline one', () => {
    const result = plan([{ path: 'memory', value: false }])
    expect(result.writes).toEqual([
      { host: 'laptop', edits: [expect.objectContaining({ path: 'memory', before: true, value: false })] },
    ])
    expect(result.queued).toEqual([{ host: 'mini', path: 'memory', value: false, at: 1, before: true }])
  })
  it('writes a host setting only to the host it belongs to, and a device setting only here', () => {
    expect(plan([{ path: 'keepAwake', value: true }]).writes.map((write) => write.host)).toEqual(['server'])
    expect(plan([{ path: 'language', value: 'id' }]).writes.map((write) => write.host)).toEqual(['laptop'])
    expect(plan([{ path: 'language', value: 'id' }]).queued).toEqual([])
  })
  it('leaves a hybrid setting’s overrides alone', () => {
    const result = plan([{ path: 'reportsTogetherSeconds', value: 6 }], { reportsTogetherSeconds: ['server'] })
    expect(result.writes.map((write) => write.host)).toEqual(['laptop'])
    expect(result.queued.map((write) => write.host)).toEqual(['mini'])
  })
  it('names a setting once on each host when a change lists it twice', () => {
    const result = plan([
      { path: 'reportsTogetherSeconds', value: 6 },
      { path: 'reportsTogetherSeconds', value: 6 },
    ])
    expect(result.writes.map((write) => write.edits.map((edit) => edit.path))).toEqual([
      ['reportsTogetherSeconds'],
      ['reportsTogetherSeconds'],
    ])
    expect(result.queued.map((write) => write.path)).toEqual(['reportsTogetherSeconds'])
  })
  it('sends shared settings to the one host chosen for the page, and leaves host and device settings where they live', () => {
    const only = (changes: { path: string; value: unknown }[], chosen: string) =>
      planSettingWrites({ changes, hosts, editing: 'server', device: 'laptop', only: chosen, at: 1 })
    const everywhere = only([{ path: 'memory', value: true }], 'server')
    expect(everywhere.hosts).toEqual(['server'])
    expect(everywhere.writes).toEqual([
      { host: 'server', edits: [expect.objectContaining({ path: 'memory', before: false, value: true })] },
    ])
    expect(everywhere.queued).toEqual([])
    // A hybrid change becomes that host's own value, override or not.
    const hybrid = planSettingWrites({
      changes: [{ path: 'reportsTogetherSeconds', value: 8 }],
      hosts,
      editing: 'laptop',
      device: 'laptop',
      overrides: { reportsTogetherSeconds: ['server'] },
      only: 'server',
      at: 1,
    })
    expect(hybrid.writes.map((write) => write.host)).toEqual(['server'])
    // An offline host chosen alone still gets the change when it is back.
    const offline = only([{ path: 'memory', value: false }], 'mini')
    expect(offline.writes).toEqual([])
    expect(offline.queued).toEqual([{ host: 'mini', path: 'memory', value: false, at: 1, before: true }])
    expect(only([{ path: 'keepAwake', value: true }], 'laptop').writes.map((write) => write.host)).toEqual(['server'])
    expect(only([{ path: 'language', value: 'id' }], 'server').writes.map((write) => write.host)).toEqual(['laptop'])
  })
  it('skips hosts that cannot take the change from here', () => {
    const result = planSettingWrites({
      changes: [{ path: 'memory', value: false }],
      hosts: [host('a', { memory: true }, { locked: true }), host('b', {})],
      editing: 'a',
      device: 'a',
      at: 1,
    })
    expect(result.writes).toEqual([])
    expect(result.skipped).toEqual([
      { host: 'a', path: 'memory', reason: 'locked' },
      { host: 'b', path: 'memory', reason: 'unknown' },
    ])
  })
})

describe('differs', () => {
  it('takes the value most hosts hold and lists the others', () => {
    const spread = settingSpread('memory', [
      host('a', { memory: true }),
      host('b', { memory: true }),
      host('c', { memory: false }),
    ])
    expect(spread.value).toBe(true)
    expect(spread.differing).toEqual([{ id: 'c', name: 'c', value: false, locked: false }])
    expect(differsText(spread.differing.length, t)).toBe('Differs on 1 host')
    expect(differsText(2, t)).toBe('Differs on 2 hosts')
  })
  it('breaks a tie toward the preferred host and ignores offline or older hosts', () => {
    const spread = settingSpread(
      'memory',
      [
        host('a', { memory: true }),
        host('b', { memory: false }),
        host('c', { memory: true }, { online: false }),
        host('d', {}),
      ],
      'b',
    )
    expect(spread.value).toBe(false)
    expect(spread.differing.map((entry) => entry.id)).toEqual(['a'])
    expect(spread.unknown).toEqual([{ id: 'd', name: 'd' }])
  })
})

describe('offline queue', () => {
  it('keeps the newest change per host and setting, and hands a host back only its own', () => {
    let queue = queueSettingWrites([], [{ host: 'mini', path: 'memory', value: true, at: 1 }])
    queue = queueSettingWrites(queue, [
      { host: 'mini', path: 'memory', value: false, at: 2 },
      { host: 'other', path: 'memory', value: true, at: 2 },
    ])
    expect(queue).toHaveLength(2)
    const { writes, rest } = takeSettingWrites(queue, 'mini')
    expect(writes).toEqual([{ host: 'mini', path: 'memory', value: false, at: 2 }])
    expect(rest.map((entry) => entry.host)).toEqual(['other'])
  })
  it('turns held changes into edits against what the host reports when back', () => {
    const edits = queuedEdits(
      [
        { host: 'mini', path: 'memory', value: false, at: 1 },
        { host: 'mini', path: 'keepAwake', value: true, at: 1 },
        { host: 'mini', path: 'gone', value: 1, at: 1 },
      ],
      fields({ memory: true, keepAwake: true }),
    )
    expect(edits).toEqual([expect.objectContaining({ path: 'memory', before: true, value: false })])
  })
  it('keeps the value a host had when a setting was first held, however often it changes before the host is back', () => {
    let queue = queueSettingWrites([], [{ host: 'mini', path: 'memory', value: false, at: 1, before: true }])
    queue = queueSettingWrites(queue, [{ host: 'mini', path: 'memory', value: 'x', at: 2, before: false }])
    expect(queue).toEqual([{ host: 'mini', path: 'memory', value: 'x', at: 2, before: true }])
  })
  it('discards the held changes to some settings on one host only', () => {
    const queue = [
      { host: 'mini', path: 'memory', value: false, at: 1 },
      { host: 'mini', path: 'keepAwake', value: true, at: 1 },
      { host: 'other', path: 'memory', value: false, at: 1 },
    ]
    expect(dropSettingWrites(queue, 'mini', ['memory'])).toEqual([queue[1], queue[2]])
  })
  it('names held changes whose host was changed meanwhile, and not those it still holds as before', () => {
    const writes = [
      { host: 'mini', path: 'memory', value: false, at: 1, before: true },
      { host: 'mini', path: 'keepAwake', value: true, at: 1, before: false },
      { host: 'mini', path: 'reportsTogetherSeconds', value: 8, at: 1, before: 4 },
      { host: 'mini', path: 'language', value: 'id', at: 1 },
    ]
    const now = fields({ memory: true, keepAwake: 'later', reportsTogetherSeconds: 8, language: 'en' })
    expect(queuedConflicts(writes, now).map((write) => write.path)).toEqual(['keepAwake'])
  })
  it('keeps each host’s last-known settings, newest replacing older, and reads anything unreadable as empty', () => {
    let raw = rememberLastKnown(null, 'mini', { a: 1 }, 10)
    raw = rememberLastKnown(raw, 'server', { a: 2 }, 20)
    raw = rememberLastKnown(raw, 'mini', { a: 3 }, 30)
    expect(parseLastKnown(raw)).toEqual({ server: { at: 20, value: { a: 2 } }, mini: { at: 30, value: { a: 3 } } })
    for (let host = 0; host < 20; host++) raw = rememberLastKnown(raw, `h${host}`, {}, 100 + host)
    expect(Object.keys(parseLastKnown(raw))).toHaveLength(16)
    expect(parseLastKnown(raw).mini).toBeUndefined()
    expect(parseLastKnown('nope')).toEqual({})
    expect(parseLastKnown(JSON.stringify({ a: { at: 'x', value: 1 }, b: { at: 1, value: 2 } }))).toEqual({
      b: { at: 1, value: 2 },
    })
    expect(parseLastKnownEntry(JSON.stringify({ at: 1, value: 2 }))).toEqual({ at: 1, value: 2 })
    expect(parseLastKnownEntry('{"value":2}')).toBeUndefined()
  })
  it('frees changes v1.1.0-rc.4 held twice, which their host refused on every connection', () => {
    // As that version stored them: one save put the same setting in the queue twice.
    const held = { host: 'mini', path: 'reportsTogetherSeconds', value: 8, at: 1, before: 4 }
    const stored = parseSettingQueue(JSON.stringify([held, held]))
    expect(stored).toEqual([held])
    expect(queuedEdits(stored, fields({ reportsTogetherSeconds: 4 }))).toHaveLength(1)
    expect(queueSettingWrites([], [held, held])).toEqual([held])
  })
  it('reads a stored queue and drops anything unreadable', () => {
    expect(parseSettingQueue('nope')).toEqual([])
    expect(parseSettingQueue(JSON.stringify([{ host: 'a', path: 'b', value: 1, at: 2 }, { host: 1 }]))).toEqual([
      { host: 'a', path: 'b', value: 1, at: 2 },
    ])
  })
})

describe('status wording', () => {
  it('says where a save landed', () => {
    expect(writeStatus({ saved: ['a', 'b', 'c'], queued: [], failed: [] }, t)).toEqual({
      text: 'Saved on 3 hosts',
      tone: 'ok',
      retry: false,
    })
    expect(writeStatus({ saved: ['a', 'b'], queued: ['Ahmads-mini'], failed: [] }, t)).toEqual({
      text: 'Saved on 2 of 3 · Ahmads-mini offline, will apply when it’s back',
      tone: 'pending',
      retry: true,
    })
    expect(writeStatus({ saved: ['a'], queued: [], failed: ['b'] }, t).tone).toBe('bad')
  })
})

it('offers short value lists for overrides', () => {
  expect(overrideChoices({ type: 'boolean' })).toEqual([true, false])
  expect(overrideChoices({ anyOf: [{ type: 'integer', minimum: 1, maximum: 3 }, { type: 'null' }] })).toEqual([
    null,
    1,
    2,
    3,
  ])
  expect(overrideChoices({ type: 'string' })).toEqual([])
})

describe('changes a host refuses', () => {
  const edit = (path: string, value: unknown) => ({ path, schema: {}, before: 0, value })
  const bad = async (edits: { path: string }[]) => {
    if (edits.some((entry) => entry.path === 'bad')) throw new Error('Unsupported setting: bad')
  }

  it('saves every other change when one is refused', async () => {
    const saved: string[] = []
    const { refused } = await patchSettingEdits(
      [edit('reportsTogetherSeconds', 8), edit('bad', 1), edit('autoPull', true)],
      async (edits) => {
        await bad(edits)
        saved.push(...edits.map((entry) => entry.path))
      },
      async () => {},
    )
    expect(saved).toEqual(['reportsTogetherSeconds', 'autoPull'])
    expect(refused).toEqual([{ path: 'bad', reason: 'Unsupported setting: bad' }])
  })

  it('keeps every change while the host is unreachable or this device may not change it', async () => {
    await expect(
      patchSettingEdits([edit('bad', 1)], bad, async () => {
        throw new Error('offline')
      }),
    ).rejects.toThrow('offline')
    for (const message of [
      'This device needs the settings permission on this host (Change settings). Request it, then allow it on the host.',
      "Error invoking remote method 'x': Error: This device is a viewer. This action requires full access.",
    ])
      await expect(
        patchSettingEdits(
          [edit('autoPull', true)],
          async () => {
            throw new Error(message)
          },
          async () => {},
        ),
      ).rejects.toThrow(message)
  })

  it('turns a raw validation dump into a short host message and keeps the detail in the logs', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const dump = JSON.stringify([
        {
          expected: 'string',
          code: 'invalid_type',
          path: ['providerBinaries', 'opencode', 'binary'],
          message: 'Invalid input: expected string, received undefined',
        },
      ])
      expect(settingsSaveError('Ahmads-mini-m4', new Error(dump), t)).toBe(
        'Couldn’t save this setting on Ahmads-mini-m4',
      )
      expect(logged).toHaveBeenCalledTimes(1)
      expect(logged.mock.calls[0]![0]).toContain('Ahmads-mini-m4')
      expect(logged.mock.calls[0]![0]).toContain('providerBinaries')
      expect(settingsSaveError('Ahmads-mini-m4', new Error('Keep at least one provider turned on.'), t)).toBeNull()
      expect(refusalNotice('Ahmads-mini-m4', [{ path: 'autoPull', reason: dump }], t)).toBe(
        'Ahmads-mini-m4 didn’t accept a change to Automatic pull, so it was dropped: Couldn’t save this setting on Ahmads-mini-m4',
      )
    } finally {
      logged.mockRestore()
    }
  })

  it('sends the model sets and the picker style as one change, which released hosts accept', () => {
    const settings = [
      { path: '$models', schema: {}, value: { sets: [], defaultBarMode: 'model' }, agentMayChange: true },
      { path: '$models.defaultBarMode', schema: {}, value: 'model', agentMayChange: true },
      { path: '$models.mobileBarMode', schema: {}, value: 'effort', agentMayChange: true },
    ]
    const held = (path: string, value: unknown) => ({ host: 'mini', path, value, at: 1 })
    expect(
      queuedEdits(
        [
          held('$models.defaultBarMode', 'effort'),
          held('$models', { sets: ['a'], defaultBarMode: 'model', mobileBarMode: 'effort' }),
          held('$models.mobileBarMode', 'inherit'),
        ],
        settings,
      ),
    ).toEqual([expect.objectContaining({ path: '$models', value: { sets: ['a'], defaultBarMode: 'effort' } })])
  })
})

it('counts a view-only host that already holds the value as saved, and offers no retry for one that differs', () => {
  const locked = (id: string, value: number) => ({
    id,
    name: id,
    online: true,
    locked: true,
    settings: fields({ reportsTogetherSeconds: value }),
  })
  const own = { id: 'mine', name: 'mine', online: true, settings: fields({ reportsTogetherSeconds: 4 }) }
  const run = (other: number) => {
    const hosts = [own, locked('theirs', other)]
    const plan = planSettingWrites({
      changes: [{ path: 'reportsTogetherSeconds', value: 8 }],
      hosts,
      editing: 'mine',
      device: 'mine',
      at: 1,
    })
    return writeStatus(writeOutcome(plan, hosts, []), t)
  }
  expect(run(8)).toMatchObject({ tone: 'ok', retry: false })
  expect(run(2)).toEqual({ text: 'Saved on 1 of 2 · theirs didn’t save', tone: 'bad', retry: false })
})
