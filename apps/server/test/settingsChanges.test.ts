import { beforeEach, expect, it } from 'vitest'
import { portableSettings, type SettingEdit, type SettingsSnapshot } from '@ramu/shared/settingsCompatibility'
import { DEFAULT_APP_PREFERENCES, type AgentSessionInfo, type ProviderCatalog } from '@ramu/shared/types'
import { AGENT_SETTINGS } from '@ramu/shared/settingsCatalog'
import { appPreferences, appPreferencesSchema } from '../src/ipc/preferences'
import { openDb } from '../src/db'
import { registerSettingsTools } from '../src/settings/settingsTools'
import { RepositorySettings } from '../src/settings/repositorySettings'
import type { RepositoryReach } from '../src/workspace/agentRepositories'
import { finishedWorkChoice } from '../src/workspace/finishedWork'
import { Workspace } from '../src/workspace/workspace'
import { applySettingEdits } from '../src/sharedSettings'
import { SettingsChanges } from '../src/settings/settingsChanges'

let saved: ReturnType<typeof appPreferences.parse>
let state: Map<string, unknown>
/** The newest card's state each time the cards were saved. */
let cardStates: string[]
let access: AgentSessionInfo['settings']['access']
let shown: string[]
let changes: SettingsChanges
let workspace: Workspace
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
  cardStates = []
  access = 'auto'
  shown = []
  workspace = new Workspace(openDb(':memory:'), '/tmp/ramu-settings-worktrees')
  changes = new SettingsChanges(
    {
      getAppState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
      setAppState: (key, value) => {
        state.set(key, structuredClone(value))
        if (key === 'settings-change-cards') cardStates.push((value as { state: string }[]).at(-1)!.state)
      },
    },
    {
      get: () => ({ taskId: 'task', settings: { access } }) as AgentSessionInfo,
      settingsChangeShown: (_session, cardId) => void shown.push(cardId),
    },
    { snapshot, patch },
    () => 'Tidy settings',
    () => {},
    new RepositorySettings(workspace),
  )
})

it('refuses settings only the person may change, and still finds them with the page to open', async () => {
  await expect(
    changes.request('session', [{ path: 'defaultAccess', value: 'full' }], 'Asked for Full access'),
  ).rejects.toThrow(/Only the person can change “Default access”.*Permissions/)
  await expect(changes.request('session', [{ path: 'threadsStartThreads', value: false }], 'x')).rejects.toThrow(
    /Only the person/,
  )
  expect(shown).toEqual([])
  expect(saved.defaultAccess).toBe(DEFAULT_APP_PREFERENCES.defaultAccess)
  const found = await changes.find('default access')
  expect(found[0]).toMatchObject({ path: 'defaultAccess', change: 'yourself', page: 'Permissions' })
  expect((await changes.find('connect device'))[0]).toMatchObject({ title: 'Connect a device', change: 'yourself' })
  expect((await changes.find('suggest next message'))[0]).toMatchObject({
    path: 'suggestNextMessage',
    change: 'agent',
    current: false,
  })
})

it('refuses unknown settings and values the setting does not allow, changing nothing', async () => {
  await expect(changes.request('session', [{ path: 'sidebarWidth', value: 300 }], 'x')).rejects.toThrow(/settings_find/)
  await expect(changes.request('session', [{ path: 'editorFontSize', value: 99 }], 'x')).rejects.toThrow(
    /Nothing was changed/,
  )
  expect(shown).toEqual([])
})

it('applies at once outside Full access too, and marks the rows with the thread', async () => {
  const outcome = await changes.request(
    'session',
    [
      { path: 'suggestNextMessage', value: true },
      { path: 'editorFontSize', value: 12 },
    ],
    'You asked to stop next-message suggestions',
  )
  expect(outcome).toMatchObject({ state: 'applied' })
  // The card is there only once the change is made, so it never asked for anything.
  expect(cardStates).toEqual(['applied'])
  expect(saved).toMatchObject({ suggestNextMessage: true, editorFontSize: 12 })
  expect(changes.marks().map((mark) => [mark.path, mark.thread])).toEqual([
    ['suggestNextMessage', 'Tidy settings'],
    ['editorFontSize', 'Tidy settings'],
  ])
  await personSaves('editorFontSize', 18)
  expect(changes.marks().map((mark) => mark.path)).toEqual(['suggestNextMessage'])
})

it('refuses Apply for a row that changed after the agent asked', async () => {
  access = 'full'
  const path = 'goals.mode'
  await changes.request('session', [{ path, value: 'manual' }], 'x')
  await personSaves(path, 'manual')
  const card = await changes.apply(shown[0]!)
  expect(card).toMatchObject({ state: 'waiting', error: expect.stringMatching(/changed after the agent asked/) })
  expect(saved.goals.mode).toBe('manual')
})

it('applies at once in Full access, and Undo restores the values from before', async () => {
  access = 'full'
  const outcome = await changes.request('session', [{ path: 'suggestNextMessage', value: true }], 'x')
  expect(outcome).toMatchObject({ state: 'applied' })
  expect(saved.suggestNextMessage).toBe(true)
  const card = await changes.undo(shown[0]!)
  expect(card.state).toBe('undone')
  expect(saved.suggestNextMessage).toBe(false)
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
    ['agentBrowser.agentBrowser', 'provider'],
    ['agentBrowser.defaultProfileId', 'signed-in'],
    ['goals.mode', 'manual'],
  ] as const) {
    const before = structuredClone(saved)
    // A harmless setting beside it never carries it through.
    const outcome = await changes.request(
      'session',
      [
        { path: 'suggestNextMessage', value: true },
        { path, value },
      ],
      'x',
    )
    expect([path, outcome.state]).toEqual([path, 'waiting'])
    expect(saved).toEqual(before)
  }
  expect((await changes.find('automatic goals'))[0]).toMatchObject({ change: 'agent', alwaysAsks: true })
  expect((await changes.find('suggest next message'))[0]).not.toHaveProperty('alwaysAsks')
  const mode = saved.goals.mode
  expect((await changes.apply(shown.at(-1)!)).state).toBe('applied')
  expect(saved.goals.mode).toBe('manual')
  expect((await changes.undo(shown.at(-1)!)).state).toBe('undone')
  expect(saved.goals.mode).toBe(mode)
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

it('finds and changes the default commit action, refusing values they do not allow', async () => {
  expect((await changes.find('commit action'))[0]).toMatchObject({
    path: 'defaultCommitAction',
    change: 'agent',
    current: 'commit',
    allowed: { enum: ['commit', 'push', 'sync'] },
    page: 'Git',
  })
  await expect(changes.request('session', [{ path: 'defaultCommitAction', value: 'amend' }], 'x')).rejects.toThrow(
    /Nothing was changed/,
  )
  access = 'full'
  const outcome = await changes.request('session', [{ path: 'defaultCommitAction', value: 'sync' }], 'x')
  expect(outcome.state).toBe('applied')
  expect(saved).toMatchObject({ defaultCommitAction: 'sync' })
})

it('says a retired setting is no longer one, changing nothing and still applying the rest', async () => {
  const alone = await changes.request('session', [{ path: 'browserControl', value: false }], 'Turn off the browser')
  expect(alone).toMatchObject({ state: 'unchanged', retired: [{ path: 'browserControl' }] })
  expect(alone.retired?.[0]?.note).toMatch(/no longer a setting/)
  expect(shown).toEqual([])
  const mixed = await changes.request(
    'session',
    [
      { path: 'browserControl', value: false },
      { path: 'suggestNextMessage', value: true },
    ],
    'Tidy up',
  )
  expect(mixed).toMatchObject({ state: 'applied', retired: [{ path: 'browserControl' }] })
  expect(saved.suggestNextMessage).toBe(true)
  expect(saved).not.toHaveProperty('browserControl')
})

it('reads a stored value of a retired setting as gone', () => {
  expect(appPreferences.parse({ ...DEFAULT_APP_PREFERENCES, browserControl: false })).not.toHaveProperty(
    'browserControl',
  )
})

it("changes a repository's own settings, waits before threads push by themselves, and keeps to repositories it may name", async () => {
  const web = workspace.createProject('web', '/tmp/web').id
  const other = workspace.createProject('client', '/tmp/client').id
  const reach: RepositoryReach = {
    own: null,
    usual: [{ id: web, name: 'web' }],
    apart: () => null,
    named: (name) => {
      if (name !== web && name !== 'web') throw new Error('client belongs to another identity')
      return { id: web, name: 'web' }
    },
    one: () => ({ id: web, name: 'web' }),
  }
  const handlers = new Map<string, (input: unknown) => Promise<{ content: { text: string }[] }>>()
  registerSettingsTools(
    { registerTool: (name: string, _: unknown, run: never) => handlers.set(name, run) } as never,
    'session',
    changes,
    () => reach,
  )
  const call = async (name: string, input: unknown) => {
    const text = (await handlers.get(name)!(input)).content[0]!.text
    return text.startsWith('{') ? JSON.parse(text) : text
  }
  const { settings } = await call('settings_find', { query: 'finished work' })
  expect(settings[0]).toMatchObject({ repository: 'web', page: 'Repositories', current: null, alwaysAsks: true })
  const finished = settings[0].path as string

  const asked = await call('settings_change', { changes: [{ path: finished, value: 'pull-request' }], reason: 'x' })
  expect(asked.state).toBe('waiting')
  expect(finishedWorkChoice(workspace, web)).toBeNull()
  expect(changes.get(asked.cardId)!.rows[0]).toMatchObject({ title: 'Finished work', repository: 'web' })
  await changes.apply(asked.cardId)
  expect(finishedWorkChoice(workspace, web)).toBe('pull-request')
  await changes.undo(asked.cardId)
  expect(finishedWorkChoice(workspace, web)).toBeNull()

  const names = `repository.${web}.aliases`
  const named = await call('settings_change', { changes: [{ path: names, value: [' shop ', 'shop'] }], reason: 'x' })
  expect(named.state).toBe('applied')
  expect(workspace.listProjects().find(({ id }) => id === web)!.aliases).toEqual(['shop'])
  expect((await changes.undo(named.cardId)).state).toBe('undone')

  expect(await call('settings_change', { changes: [{ path: finished, value: 'push' }], reason: 'x' })).toMatch(
    /does not take that value/,
  )
  expect(
    await call('settings_change', { changes: [{ path: `repository.${other}.aliases`, value: [] }], reason: 'x' }),
  ).toContain('another identity')
})
