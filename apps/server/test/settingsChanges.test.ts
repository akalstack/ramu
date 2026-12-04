import { beforeEach, expect, it } from 'vitest'
import { portableSettings, type SettingEdit, type SettingsSnapshot } from '@ramu/shared/settingsCompatibility'
import { DEFAULT_APP_PREFERENCES, type AgentSessionInfo, type ProviderCatalog } from '@ramu/shared/types'
import { AGENT_SETTINGS } from '@ramu/shared/settingsCatalog'
import { appPreferences, appPreferencesSchema } from '../src/ipc/preferences'
import { applySettingEdits } from '../src/sharedSettings'
import { SettingsChanges } from '../src/settings/settingsChanges'

let saved: ReturnType<typeof appPreferences.parse>
let state: Map<string, unknown>
let access: AgentSessionInfo['settings']['access']
let shown: string[]
let changes: SettingsChanges
const catalogs = [
  {
    provider: 'codex',
    models: ['gpt-a', 'gpt-b'].map((id) => ({ provider: 'codex', id, efforts: [], isDefault: id === 'gpt-a' })),
  },
] as unknown as ProviderCatalog[]

const snapshot = async (): Promise<SettingsSnapshot> => ({
  protocol: 1,
  preferences: saved,
  catalogs,
  settings: portableSettings(appPreferencesSchema, saved as unknown as Record<string, unknown>),
  agentMarks: changes.marks(),
})
/** A save from Settings, as `settings.app.patch` does it: checked against `before`, and the person's own. */
const personSaves = async (path: string, value: unknown) => {
  const field = (await snapshot()).settings.find((entry) => entry.path === path)!
  await patch([{ path, schema: field.schema, before: field.value, value }])
}
const patch = async (edits: SettingEdit[]) => {
  saved = applySettingEdits(appPreferencesSchema, appPreferences, saved, edits)
  changes.personChanged(edits.map((edit) => edit.path))
  return snapshot()
}

beforeEach(() => {
  saved = appPreferences.parse(DEFAULT_APP_PREFERENCES)
  state = new Map()
  access = 'auto'
  shown = []
  changes = new SettingsChanges(
    {
      getAppState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
      setAppState: (key, value) => void state.set(key, structuredClone(value)),
    },
    {
      get: () => ({ taskId: 'task', settings: { access } }) as AgentSessionInfo,
      settingsChangeShown: (_session, cardId) => void shown.push(cardId),
    },
    { snapshot, patch },
    () => 'Tidy settings',
    () => {},
  )
})

it('refuses settings only the person may change, and still finds them with the page to open', async () => {
  await expect(
    changes.request('session', [{ path: 'defaultAccess', value: 'full' }], 'Asked for Full access'),
  ).rejects.toThrow(/Only the person can change “Default access”.*Rules and environment/)
  await expect(changes.request('session', [{ path: 'threadsStartThreads', value: false }], 'x')).rejects.toThrow(
    /Only the person/,
  )
  expect(shown).toEqual([])
  expect(saved.defaultAccess).toBe(DEFAULT_APP_PREFERENCES.defaultAccess)
  const found = await changes.find('default access')
  expect(found[0]).toMatchObject({ path: 'defaultAccess', change: 'yourself', page: 'Rules and environment' })
  expect((await changes.find('connect device'))[0]).toMatchObject({ title: 'Connect a device', change: 'yourself' })
  expect((await changes.find('suggest next message'))[0]).toMatchObject({
    path: 'suggestNextMessage',
    change: 'agent',
    current: true,
  })
})

it('refuses unknown settings and values the setting does not allow, changing nothing', async () => {
  await expect(changes.request('session', [{ path: 'sidebarWidth', value: 300 }], 'x')).rejects.toThrow(/settings_find/)
  await expect(changes.request('session', [{ path: 'editorFontSize', value: 99 }], 'x')).rejects.toThrow(
    /Nothing was changed/,
  )
  expect(shown).toEqual([])
})

it('waits for Apply outside Full access, then saves and marks the rows with the thread', async () => {
  const outcome = await changes.request(
    'session',
    [
      { path: 'suggestNextMessage', value: false },
      { path: 'editorFontSize', value: 12 },
    ],
    'You asked to stop next-message suggestions',
  )
  expect(outcome).toMatchObject({ state: 'waiting' })
  expect(saved.suggestNextMessage).toBe(true)
  const card = await changes.apply(shown[0]!)
  expect(card.state).toBe('applied')
  expect(saved).toMatchObject({ suggestNextMessage: false, editorFontSize: 12 })
  expect(changes.marks().map((mark) => [mark.path, mark.thread])).toEqual([
    ['suggestNextMessage', 'Tidy settings'],
    ['editorFontSize', 'Tidy settings'],
  ])
  await personSaves('editorFontSize', 18)
  expect(changes.marks().map((mark) => mark.path)).toEqual(['suggestNextMessage'])
})

it('refuses Apply for a row that changed after the agent asked', async () => {
  await changes.request('session', [{ path: 'editorFontSize', value: 12 }], 'x')
  await personSaves('editorFontSize', 17)
  const card = await changes.apply(shown[0]!)
  expect(card).toMatchObject({ state: 'waiting', error: expect.stringMatching(/changed after the agent asked/) })
  expect(saved.editorFontSize).toBe(17)
})

it('applies at once in Full access, and Undo restores the values from before', async () => {
  access = 'full'
  const outcome = await changes.request('session', [{ path: 'suggestNextMessage', value: false }], 'x')
  expect(outcome).toMatchObject({ state: 'applied' })
  expect(saved.suggestNextMessage).toBe(false)
  const card = await changes.undo(shown[0]!)
  expect(card.state).toBe('undone')
  expect(saved.suggestNextMessage).toBe(true)
  expect(changes.marks()).toEqual([])
})

it('refuses Undo once the person changed the row, leaving their value', async () => {
  access = 'full'
  await changes.request('session', [{ path: 'editorFontSize', value: 12 }], 'x')
  await personSaves('editorFontSize', 15)
  const card = await changes.undo(shown[0]!)
  expect(card).toMatchObject({ state: 'applied', error: expect.stringMatching(/Open it in Settings/) })
  expect(saved.editorFontSize).toBe(15)
})

it('waits for Apply even in Full access for an agent’s own limits, its browser and its tools', async () => {
  access = 'full'
  for (const [path, value] of [
    ['goals.maxTurns', (saved.goals.maxTurns ?? 0) + 1],
    ['agentBrowser.agentBrowser', 'provider'],
    ['agentBrowser.defaultProfileId', 'signed-in'],
    ['abilities.choices.web_search', { provider: 'codex', model: 'gpt-b' }],
  ] as const) {
    const before = structuredClone(saved)
    // A harmless setting beside it never carries it through.
    const outcome = await changes.request(
      'session',
      [
        { path: 'suggestNextMessage', value: false },
        { path, value },
      ],
      'x',
    )
    expect([path, outcome.state]).toEqual([path, 'waiting'])
    expect(saved).toEqual(before)
  }
  expect((await changes.find('web search'))[0]).toMatchObject({ change: 'agent', alwaysAsks: true })
  expect((await changes.find('suggest next message'))[0]).not.toHaveProperty('alwaysAsks')
  expect((await changes.apply(shown.at(-1)!)).state).toBe('applied')
  expect(saved.abilities.choices.web_search).toEqual({ provider: 'codex', model: 'gpt-b' })
  expect((await changes.undo(shown.at(-1)!)).state).toBe('undone')
  expect(saved.abilities.choices.web_search).toBeUndefined()
})

it('never sends an ability to a MCP connector tool or a media service, nor shows or clears the person’s own', async () => {
  const route = { connectionId: 'private', tool: 'search', arguments: { key: 'secret' } }
  for (const value of [route, { ...route, provider: 'codex' }, { media: 'elevenlabs' }])
    await expect(changes.request('session', [{ path: 'abilities.choices.web_search', value }], 'x')).rejects.toThrow(
      /Only the person/,
    )
  expect(JSON.stringify(await changes.find('web search'))).not.toContain('connectionId')
  await personSaves('abilities.choices.web_search', route)
  expect(JSON.stringify(await changes.find('web search'))).not.toMatch(/secret|private/)
  await expect(
    changes.request('session', [{ path: 'abilities.choices.web_search', value: 'off' }], 'x'),
  ).rejects.toThrow(/Only the person/)
  expect(saved.abilities.choices.web_search).toEqual(route)
  expect(shown).toEqual([])
})

it('changes the picker’s models and favorites, refusing one this host does not list', async () => {
  access = 'full'
  await changes.request(
    'session',
    [
      { path: 'favoriteModels', value: ['codex:gpt-b'] },
      { path: 'visibleModels', value: { codex: ['gpt-b'] } },
    ],
    'x',
  )
  expect(saved).toMatchObject({ favoriteModels: ['codex:gpt-b'], visibleModels: { codex: ['gpt-b'] } })
  for (const [path, value] of [
    ['favoriteModels', ['codex:typo']],
    ['visibleModels', { codex: ['typo'] }],
    ['visibleModels', { codex: [] }],
    ['visibleModels', { unknown: ['gpt-a'] }],
  ] as const)
    await expect(changes.request('session', [{ path, value }], 'x')).rejects.toThrow(/does not list/)
  await changes.request('session', [{ path: 'fallback.autoResume', value: false }], 'x')
  expect(saved.fallback.autoResume).toBe(false)
})

it('lets the host itself keep providers, their updates and browser overrides to the person', async () => {
  const fields = (await snapshot()).settings
  for (const path of [
    'providerBinaries.codex.enabled',
    'providerBinaries.codex.autoUpdate',
    'agentBrowser.providerOverrides.codex',
  ])
    expect([path, fields.find((field) => field.path === path)?.agentMayChange]).toEqual([path, false])
})

it('finds every setting kept for agents on this host', async () => {
  const fields = new Set((await snapshot()).settings.map((field) => field.path))
  expect(AGENT_SETTINGS.filter((entry) => !fields.has(entry.path!))).toEqual([])
})

it('finds and changes the default commit action and terminal tab position, refusing values they do not allow', async () => {
  expect((await changes.find('commit action'))[0]).toMatchObject({
    path: 'defaultCommitAction',
    change: 'agent',
    current: 'commit',
    allowed: { enum: ['commit', 'push', 'sync'] },
    page: 'Git',
  })
  expect((await changes.find('terminal tabs'))[0]).toMatchObject({
    path: 'terminalTabPosition',
    change: 'agent',
    current: 'top',
    allowed: { enum: ['top', 'right'] },
    page: 'Editor and terminal',
  })
  await expect(changes.request('session', [{ path: 'defaultCommitAction', value: 'amend' }], 'x')).rejects.toThrow(
    /Nothing was changed/,
  )
  await expect(changes.request('session', [{ path: 'terminalTabPosition', value: 'left' }], 'x')).rejects.toThrow(
    /Nothing was changed/,
  )
  access = 'full'
  const outcome = await changes.request(
    'session',
    [
      { path: 'defaultCommitAction', value: 'sync' },
      { path: 'terminalTabPosition', value: 'right' },
    ],
    'x',
  )
  expect(outcome.state).toBe('applied')
  expect(saved).toMatchObject({ defaultCommitAction: 'sync', terminalTabPosition: 'right' })
})
