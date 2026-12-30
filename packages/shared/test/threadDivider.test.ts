import { expect, it } from 'vitest'
import {
  compactionsAtWork,
  dividerEvent,
  dividerFit,
  dividerShown,
  threadDivider,
  withoutOpeningChanges,
  type DividerEvent,
  type DividerNames,
} from '../src/chat/threadDivider'
import { clockFor } from '../src/chat/deviceClock'
import { RESUME_ON_CHOICE, WAIT_ON_CHOICE } from '../src/chat/settingsChanges'
import { translate } from '../src/i18n'
import { DEFAULT_AGENT_SETTINGS, type AgentEvent, type AgentSettings } from '../src/types'

const opus: AgentSettings = {
  ...DEFAULT_AGENT_SETTINGS,
  provider: 'claude-code',
  model: 'Opus 5.6',
  effort: 'medium',
  access: 'auto',
}
const high: AgentSettings = { ...opus, effort: 'high' }
const gpt: AgentSettings = { ...opus, provider: 'codex', model: 'GPT-5.5', effort: 'high' }
const at = (hour: number, minute = 0, day = 10) => new Date(2026, 9, day, hour, minute).getTime()
const clock = clockFor('en-US', true)
const names: DividerNames = {
  model: (settings) => settings.model,
  effort: (settings) => (settings.effort ? settings.effort[0]!.toUpperCase() + settings.effort.slice(1) : ''),
  login: (settings) => (settings.accountId === 'hidden' ? null : (settings.accountId ?? 'Main')),
  access: (settings) => ({ edits: 'Allow edits', auto: 'Auto', full: 'Full access' })[settings.access],
  range: (from, to) => clock.range(from, to, at(12)),
}
const say = (text: string, values: Record<string, unknown> = {}) =>
  text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]))
const change = (previous: AgentSettings | undefined, settings: AgentSettings, extra = {}): DividerEvent => ({
  kind: 'settings',
  settings,
  ...(previous ? { previous } : {}),
  reason: 'Changed conversation settings',
  handoff: false,
  ...extra,
})
const compacted = (extra = {}): DividerEvent => ({
  kind: 'compaction',
  state: 'completed',
  beforeTokens: 373_000,
  afterTokens: 16_000,
  ...extra,
})
const slept = (from: number, to: number): DividerEvent => ({ kind: 'host-slept', from, to })
const line = (...events: DividerEvent[]) => threadDivider(events, names, say)

it('names a model once when only its effort changed, with the provider mark on it', () => {
  const divider = line(change(opus, high))!
  expect(divider.text).toBe('Opus 5.6 · Medium → High')
  expect(divider.parts[0]).toMatchObject([
    { text: 'Opus 5.6', provider: 'claude-code', cut: 'first' },
    { text: ' · ' },
    { text: 'Medium', cut: 'first' },
    { text: ' → ' },
    { text: 'High', cut: 'last' },
  ])
  expect(divider.back).toEqual({ settings: opus, label: 'Medium' })
})

it('marks both providers of a move between them, and nothing else that has no model in it', () => {
  const divider = line(change(high, gpt, { handoff: true, reason: 'Claude usage limit reached' }))!
  expect(divider.text).toBe('Switched to GPT-5.5 · limit reached')
  expect(divider.parts[0]!.filter((word) => word.provider)).toEqual([
    { text: 'GPT-5.5', provider: 'codex', cut: 'last' },
  ])
  expect(divider.errors).toEqual([])
  const chosen = line(change(high, gpt, { handoff: true }))!
  expect(chosen.parts[0]!.map((word) => word.provider)).toEqual(['claude-code', undefined, 'codex'])
  const access = line(change(opus, { ...opus, access: 'full' }))!
  expect(access.text).toBe('Access: Full access')
  expect(access.parts.flat().some((word) => word.provider)).toBe(false)
})

it('says a login changed, by name where names show', () => {
  expect(line(change(opus, { ...opus, accountId: 'Work' }))!.text).toBe('Main → Work')
  const hidden = line(change(opus, { ...opus, accountId: 'hidden' }))!
  expect(hidden.text).toBe('Login changed')
  expect(hidden.back!.label).toBe('the earlier login')
})

it('reads several events with nothing between them as one line', () => {
  expect(line(change(opus, high), compacted())!.text).toBe('Opus 5.6 · Medium → High · Compacted 373K → 16K')
  expect(line(compacted())!.text).toBe('Compacted · 373K → 16K')
  expect(line(compacted({ automatic: true }))!.text).toBe('Compacted automatically · 373K → 16K')
  expect(line(change(opus, opus, { movedTo: '/work/other' }), compacted())!.text).toBe(
    'Moved to other · Compacted 373K → 16K',
  )
})

it('shows only the first and last of a setting changed again, and nothing once it is back', () => {
  const max: AgentSettings = { ...opus, effort: 'max' }
  expect(line(change(opus, high), change(high, max))!.text).toBe('Opus 5.6 · Medium → Max')
  expect(dividerShown([change(opus, high), change(high, opus)])).toBe(false)
  expect(line(change(opus, high), change(high, opus))).toBeNull()
  // What else happened between the two still shows.
  expect(line(change(opus, high), compacted(), change(high, opus))!.text).toBe('Compacted · 373K → 16K')
})

it('keeps a handoff with the same settings, and what a compaction kept to read', () => {
  const resumed = line(change(opus, opus, { handoff: true, reason: 'Could not resume the saved session' }))!
  expect(resumed.text).toBe('Context handoff')
  expect(resumed.errors).toEqual(['Could not resume the saved session'])
  expect(resumed.back).toBeNull()
  expect(line(compacted({ summary: [{ type: 'text', text: 'We fixed the menu.' }] }))!.summary).toBe(
    'We fixed the menu.',
  )
})

it('leaves work, failures and what the person must act on to rows', () => {
  const failed = { kind: 'compaction', state: 'failed' } as AgentEvent
  const omitted = { kind: 'recovery', setupOmissions: [{}] } as unknown as AgentEvent
  for (const event of [{ kind: 'text', text: 'Hi' }, { kind: 'error', message: 'No' }, failed, omitted] as AgentEvent[])
    expect(dividerEvent(event)).toBeNull()
  expect(dividerEvent({ kind: 'recovery' } as AgentEvent)).not.toBeNull()
})

it('drops a change made before anything was said, unless something needs the person', () => {
  const rows: (DividerEvent | string)[] = [change(opus, high), 'Hello', change(high, opus)]
  const eventsOf = (row: DividerEvent | string) => (typeof row === 'string' ? null : [row])
  expect(withoutOpeningChanges(rows, eventsOf)).toEqual(rows.slice(1))
  expect(withoutOpeningChanges(rows.slice(0, 1), eventsOf)).toEqual([])
  const asks = change(opus, high, { mcpAttention: [{ name: 'Jira', status: 'sign-in-required' }] })
  expect(withoutOpeningChanges([asks, 'Hello'], eventsOf)).toEqual([asks, 'Hello'])
})

it('folds a compaction only when the agent went on after it', () => {
  const is = { compaction: (item: string) => item.startsWith('c'), work: (item: string) => item.startsWith('w') }
  expect([...compactionsAtWork(['w1', 'c1', 'w2', 'c2'], is)]).toEqual(['c1'])
  expect(compactionsAtWork(['c1'], is).size).toBe(0)
})

/** Each line the host's events come to, short enough for a narrow panel, with the rest in what opens. */
const host = (reason: string, previous = opus, next = previous, extra: object = {}) =>
  change(previous, next, { reason, handoff: true, ...extra } as Partial<Extract<DividerEvent, { kind: 'settings' }>>)
const cause = (name: string) => ({ handoffInfo: { cause: name, mode: 'full' } })
const LINES: [string, DividerEvent, string, string][] = [
  [
    'limit reached',
    host(
      'Claude Code usage limit reached (5-hour limit was reached (resets 14:00)) — continuing with Codex',
      high,
      gpt,
    ),
    'Switched to GPT-5.5 · 5-hour limit reached',
    'Beralih ke GPT-5.5 · batas 5 jam tercapai',
  ],
  [
    'limit near',
    host("Claude Code's weekly limit had 8% left (resets Mon 09:00) — continuing with Codex", high, gpt),
    'Switched to GPT-5.5 · weekly limit almost reached',
    'Beralih ke GPT-5.5 · batas mingguan hampir tercapai',
  ],
  [
    'way back',
    host('Claude Code has room again — switching back', gpt, high),
    'Back to Opus 5.6 · limit reset',
    'Kembali ke Opus 5.6 · batas direset',
  ],
  [
    'login off',
    host('Claude Code login turned off — continuing on your other Claude Code login', opus, {
      ...opus,
      accountId: 'hidden',
    }),
    'Switched to another login · login turned off',
    'Beralih ke login lain · login dimatikan',
  ],
  [
    'rewound',
    host(
      'Rewound to before an edited message — the next message continues from the conversation above',
      opus,
      opus,
      cause('rewind'),
    ),
    'Rewound to an earlier message',
    'Kembali ke pesan sebelumnya',
  ],
  [
    'session lost',
    host(
      'Claude could not resume its saved session — continuing from the conversation',
      opus,
      opus,
      cause('resume-unavailable'),
    ),
    'Saved session lost · started a fresh one',
    'Sesi tersimpan hilang · mulai sesi baru',
  ],
  ['access', change(opus, { ...opus, access: 'full' }), 'Access: Full access', 'Akses: Full access'],
  [
    'fresh',
    host('Started a fresh session — the last few messages carry over', opus, opus, cause('fresh')),
    'Started a fresh session',
    'Mulai sesi baru',
  ],
  ['worktree gone', host('Its worktree was removed to free up space'), 'Worktree removed', 'Worktree dihapus'],
  ['repository gone', host('Its repository was disconnected'), 'Repository disconnected', 'Repositori dilepas'],
  ['project again', host('Made a project again'), 'Made a project again', 'Kembali jadi proyek'],
  ['new repository', host('Moved into the new repository shop'), 'Moved to shop', 'Pindah ke shop'],
  ['unknown handoff', host('The saved session could not be read'), 'Context handoff', 'Serah terima konteks'],
  [
    'folder',
    host('Moved to /work/copies/other', opus, opus, { movedTo: '/work/copies/other' }),
    'Moved to other',
    'Pindah ke other',
  ],
  [
    'branch',
    host('Moved to /w/a', opus, opus, { movedTo: '/w/a', movedBranch: 'feat/summary-threads' }),
    'Moved to feat/summary-threads',
    'Pindah ke feat/summary-threads',
  ],
  [
    'continued',
    host('Continued in a fresh session', opus, opus, cause('continued')),
    'Continued in a fresh session',
    'Dilanjutkan di sesi baru',
  ],
  ['restarted', { kind: 'recovery', state: 'resumed' }, 'Resumed after restart', 'Dilanjutkan setelah mulai ulang'],
  ['slept', slept(at(14), at(15)), 'Host slept 2:00–3:00 PM', 'Host tertidur 2:00–3:00 PM'],
  ['files', { kind: 'file-restore', userSeq: 9, fileCount: 3 }, 'Restored 3 files', '3 file dipulihkan'],
  ['compacted', compacted(), 'Compacted · 373K → 16K', 'Diringkas · 373K → 16K'],
  [
    'idle compaction',
    compacted({ automatic: true }),
    'Compacted automatically · 373K → 16K',
    'Diringkas otomatis · 373K → 16K',
  ],
  ['cancelled', compacted({ state: 'cancelled' }), 'Compaction cancelled', 'Peringkasan dibatalkan'],
  [
    'unknown end',
    compacted({ state: 'unknown', providerStatus: 'stopped_by_policy_of_the_provider' }),
    'Compaction ended',
    'Peringkasan berakhir',
  ],
]

it.each(LINES)('%s: one short fact in English and Indonesian', (name, event, english, indonesian) => {
  const divider = threadDivider([event], names, say)!
  expect(divider.text).toBe(english)
  // The line holds the whole meaning, so there is nothing to open; only words it has none for are kept to read.
  expect(divider.errors).toHaveLength(name === 'unknown handoff' ? 1 : 0)
  expect(divider.summary).toBe('')
  expect(threadDivider([event], names, (text, values) => translate('id', text, values))!.text).toBe(indonesian)
  for (const text of [english, indonesian]) expect(text.length).toBeLessThanOrEqual(54)
})

it('says which limit it was, also for one model, and leaves emails out', () => {
  const opusOnly = host("Claude's Opus weekly limit was reached (resets Mon 09:00) — continuing with Codex", high, gpt)
  expect(line(opusOnly)!.text).toBe('Switched to GPT-5.5 · weekly Opus limit reached')
  const work = { ...opus, accountId: 'Work' }
  const login = host('Claude usage limit reached on this Claude login — continuing on another Claude login', opus, work)
  expect(line(login)!.text).toBe('Switched to Work · limit reached')
  expect(line(change(opus, { ...opus, accountId: 'me@example.com' }))!.text).toBe('Login changed')
})

it('says when the choice made at a limit waits for its own, and nothing more when work goes on', () => {
  expect(line(change(high, gpt, { reason: WAIT_ON_CHOICE }))!.text).toBe('Opus 5.6 → GPT-5.5 · waits for its limit')
  expect(line(change(high, gpt, { reason: RESUME_ON_CHOICE }))!.text).toBe('Opus 5.6 → GPT-5.5')
})

it("keeps an error's own text and a compaction's summary to read", () => {
  expect(line(compacted({ state: 'cancelled', error: 'The request timed out.' }))!.errors).toEqual([
    'The request timed out.',
  ])
  expect(line(host('Something new happened', high, gpt))!.errors).toEqual(['Something new happened'])
})

it('puts the most important first: model, login, place, access, effort, then the compaction', () => {
  const all = line(compacted(), change(opus, opus, { movedTo: '/w/other' }), change(opus, { ...gpt, access: 'full' }))!
  expect(all.text).toBe(
    'Opus 5.6 → GPT-5.5 · Moved to other · Access: Full access · Medium → High · Compacted 373K → 16K',
  )
})

it('leaves out the least important parts that do not fit, never the first', () => {
  expect(dividerFit([100, 50, 40], 240, 10, 15)).toEqual({ count: 3, cut: false })
  expect(dividerFit([100, 50, 40], 200, 10, 15)).toEqual({ count: 2, cut: false })
  // "+2" needs room of its own.
  expect(dividerFit([100, 50, 40], 165, 10, 15)).toEqual({ count: 1, cut: false })
  expect(dividerFit([300, 50], 200, 10, 15)).toEqual({ count: 1, cut: true })
  expect(dividerFit([300], 200, 10, 15)).toEqual({ count: 1, cut: true })
})

it('reads sleeps that touch, or have about a minute awake between them, as one', () => {
  const touching = line(slept(at(9), at(9, 13)), slept(at(9, 13), at(9, 24)))!
  expect(touching).toMatchObject({ text: 'Host slept 9:00–9:24 AM', details: [] })
  // The host's clock is read a moment late, so a minute awake is a little over one.
  expect(line(slept(at(9), at(9, 13)), slept(at(9, 14) + 40, at(9, 24)))!.text).toBe('Host slept 9:00–9:24 AM')
  expect(line(slept(at(9), at(9, 13)), slept(at(9, 15), at(9, 24)))!.text).toBe('Host slept 2 times, 9:00–9:24 AM')
})

it('counts separate sleeps after joining those that touch, and keeps the exact times to read', () => {
  const events = [slept(at(9), at(9, 13)), slept(at(9, 13), at(9, 24)), slept(at(9, 27), at(9, 33))]
  expect(line(...events)).toMatchObject({
    text: 'Host slept 2 times, 9:00–9:33 AM',
    parts: [[{ text: 'Host slept 2 times, 9:00–9:33 AM' }]],
    details: ['9:00–9:24 AM', '9:27–9:33 AM'],
  })
  const indonesian = { ...names, range: (from: number, to: number) => clockFor('id-ID', false).range(from, to, at(12)) }
  expect(threadDivider(events, indonesian, (text, values) => translate('id', text, values))!.text).toBe(
    'Host tertidur 2 kali, 09.00–09.33',
  )
})

it('keeps sleeps apart that have something else of the thread between them', () => {
  expect(line(slept(at(9), at(9, 13)), { kind: 'recovery', state: 'resumed' }, slept(at(9, 13), at(9, 24)))!.text).toBe(
    'Host slept 9:00–9:13 AM · Resumed after restart · Host slept 9:13–9:24 AM',
  )
})

it('counts files restored several times once, with each to read', () => {
  const restored = (fileCount: number): DividerEvent => ({ kind: 'file-restore', userSeq: 9, fileCount })
  expect(line(restored(1), restored(3))).toMatchObject({
    text: 'Restored files 2 times',
    details: ['Restored 1 file', 'Restored 3 files'],
  })
  expect(line(restored(3), restored(3))).toMatchObject({ text: 'Restored 3 files', details: [] })
})
