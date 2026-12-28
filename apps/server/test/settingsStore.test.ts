import { mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, expect, it, vi } from 'vitest'

// These tests rely on the OS file-watch service, which can drop events when many test workers run at once.
const watched = (name: string, fn: () => unknown) => it(name, { retry: 2 }, fn)
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import { openDb } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { SettingsStore } from '../src/settings/settingsStore'

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return { ...fs, renameSync: vi.fn(fs.renameSync) }
})

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const close of cleanup.splice(0).reverse()) close()
})

function fixture(preferences: unknown = {}, models: unknown = null) {
  const directory = mkdtempSync(join(tmpdir(), 'ramu-settings-'))
  cleanup.push(() => rmSync(directory, { recursive: true, force: true }))
  const db = openDb(join(directory, 'ramu.db'))
  cleanup.push(() => db.close())
  const workspace = new Workspace(db, join(directory, 'worktrees'))
  const warn = vi.fn()
  writeFileSync(join(directory, 'settings.json'), JSON.stringify({ ...(preferences as object), models }))
  const store = new SettingsStore(directory, warn)
  workspace.settingsStore = store
  cleanup.push(() => store.close())
  return { directory, workspace, store, warn }
}

const models = {
  defaultBarMode: 'effort',
  defaultSetId: 'set',
  defaultStepId: 'step',
  sets: [
    {
      id: 'set',
      name: 'My models',
      steps: [{ id: 'step', name: 'Coder', provider: 'codex', model: 'custom-model', effort: 'high' }],
    },
  ],
}
it('loads a settings file saved with abilities, leaving them out of the preferences', () => {
  const { store, warn } = fixture({
    editorFontSize: 15,
    abilities: {
      choices: { image_generation: { media: 'gemini' }, web_search: 'off' },
      autoMcp: { model_3d: { connectionId: 'c1', tool: 'make' } },
      askBeforeOtherProvider: true,
    },
  })
  const preferences = store.preferences()
  expect(preferences.editorFontSize).toBe(15)
  expect(preferences).not.toHaveProperty('abilities')
  expect(warn).not.toHaveBeenCalled()
})

it('loads a settings file that still limits agents and commands at once, ignoring both', () => {
  const { store, warn } = fixture({ editorFontSize: 15, agentsAtOnce: 4, heavyCommandsAtOnce: 'many' })
  const preferences = store.preferences()
  expect(preferences.editorFontSize).toBe(15)
  expect(preferences).not.toHaveProperty('agentsAtOnce')
  expect(preferences).not.toHaveProperty('heavyCommandsAtOnce')
  expect(warn).not.toHaveBeenCalled()
})

it('defaults Switch providers to only at a limit, keeps saved rules, and validates them', () => {
  expect(fixture({ balanceProviders: false }).store.preferences().startedThreads.switchProviders).toBe('limit')
  expect(fixture({ balanceProviders: true }).store.preferences().startedThreads.switchProviders).toBe('limit')
  expect(fixture().store.preferences().startedThreads).toEqual(DEFAULT_APP_PREFERENCES.startedThreads)
  const saved = fixture({
    balanceProviders: false,
    startedThreads: {
      providers: ['codex'],
      strong: { provider: 'claude-code', model: 'opus', effort: 'high', accountId: 'work' },
      switchProviders: 'never',
    },
  }).store.preferences().startedThreads
  expect(saved).toMatchObject({ providers: ['codex'], mid: null, switchProviders: 'never' })
  expect(saved.strong).toEqual({ provider: 'claude-code', model: 'opus', effort: 'high', accountId: 'work' })
  // An unknown provider or switch rule is not valid settings.
  const { warn } = fixture({ startedThreads: { providers: ['nobody'], switchProviders: 'sometimes' } })
  expect(warn).toHaveBeenCalled()
})

watched('defaults new browser installs to integrated and preserves explicit provider choices', () => {
  expect(fixture().store.preferences().agentBrowser?.agentBrowser).toBe('integrated')
  expect(
    fixture({
      agentBrowser: {
        agentBrowser: 'integrated',
        providerOverrides: { codex: 'provider' },
        defaultProfileId: 'default',
      },
    }).store.preferences().agentBrowser,
  ).toMatchObject({ agentBrowser: 'integrated', providerOverrides: { codex: 'provider' } })
})

watched('keeps preferences and models in settings.json across restarts, beside runtime state', () => {
  const f = fixture({ ...DEFAULT_APP_PREFERENCES, accent: 'teal', worktreeBranchPrefix: 'team/' }, models)
  f.workspace.setAppState('runtime-example', { active: true })
  const document = JSON.parse(readFileSync(f.store.path, 'utf8'))
  expect(document).toMatchObject({ accent: 'teal', worktreeBranchPrefix: 'team/', models })
  f.workspace.setAppState('app-preferences', { ...DEFAULT_APP_PREFERENCES, accent: 'violet' })
  expect(f.workspace.getAppState('app-preferences', {})).toMatchObject({ accent: 'violet' })
  f.store.close()
  const restarted = new SettingsStore(f.directory)
  cleanup.push(() => restarted.close())
  expect(restarted.preferences().accent).toBe('violet')
  expect(restarted.models()).toEqual(models)
  expect(f.workspace.getAppState('runtime-example', null)).toEqual({ active: true })
})

watched('reflects external editor renames and notifies subscribers once per valid change', async () => {
  const f = fixture()
  const changed = vi.fn()
  f.store.subscribe(changed)
  writeFileSync(join(f.directory, 'editor.tmp'), JSON.stringify({ accent: 'teal', models }))
  renameSync(join(f.directory, 'editor.tmp'), f.store.path)
  await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1), { timeout: 5000 })
  expect(f.workspace.getAppState('app-preferences', {})).toMatchObject({ accent: 'teal' })
  expect(f.workspace.getAppState('model-preferences', null)).toEqual(models)
  f.store.reload()
  expect(changed).toHaveBeenCalledTimes(1)
  f.store.close()
  writeFileSync(f.store.path, JSON.stringify({ accent: 'violet' }))
  expect(changed).toHaveBeenCalledTimes(1)
})

watched('keeps last good settings on malformed or invalid edits and refuses to overwrite them', () => {
  const f = fixture({ accent: 'teal' })
  for (const invalid of ['{', '[]', '{"accent":"invalid"}', '{"models":{"sets":[]}}']) {
    writeFileSync(f.store.path, invalid)
    f.store.reload()
    expect(f.store.preferences().accent).toBe('teal')
    expect(() => f.store.set({ accent: 'blue' })).toThrow()
    expect(readFileSync(f.store.path, 'utf8')).toBe(invalid)
  }
  expect(f.warn).toHaveBeenCalled()
  f.store.close()
  const restarted = new SettingsStore(f.directory, f.warn)
  cleanup.push(() => restarted.close())
  expect(restarted.preferences()).toEqual(DEFAULT_APP_PREFERENCES)
  expect(readFileSync(restarted.path, 'utf8')).toBe('{"models":{"sets":[]}}')
})

watched('validates a combined preference/model save before replacing the file and preserves external fields', () => {
  const f = fixture()
  const original = readFileSync(f.store.path, 'utf8')
  expect(() => f.store.set({ accent: 'teal' }, { ...models, defaultStepId: 'missing' })).toThrow()
  expect(readFileSync(f.store.path, 'utf8')).toBe(original)
  writeFileSync(f.store.path, JSON.stringify({ accent: 'blue', fontSize: 16, futureOption: { keep: true } }))
  f.store.set({ accent: 'teal' }, models)
  expect(JSON.parse(readFileSync(f.store.path, 'utf8'))).toMatchObject({
    accent: 'teal',
    fontSize: 16,
    models,
    futureOption: { keep: true },
  })
  expect(readdirSync(f.directory).filter((name) => name.includes('.tmp.'))).toEqual([])
})

watched('ignores abandoned temporary writes on restart', () => {
  const f = fixture({ accent: 'teal' })
  f.store.close()
  writeFileSync(`${f.store.path}.tmp.interrupted`, '{"accent":')
  const restarted = new SettingsStore(f.directory)
  cleanup.push(() => restarted.close())
  expect(restarted.preferences().accent).toBe('teal')
})

watched('preserves the committed file and cache if atomic replacement fails and cleans up the temporary file', () => {
  const f = fixture({ accent: 'teal' })
  const original = readFileSync(f.store.path, 'utf8')
  vi.mocked(renameSync).mockImplementationOnce(() => {
    throw new Error('Simulated interrupted replacement')
  })
  expect(() => f.store.set({ accent: 'violet' })).toThrow('Simulated interrupted replacement')
  expect(readFileSync(f.store.path, 'utf8')).toBe(original)
  expect(f.store.preferences().accent).toBe('teal')
  expect(readdirSync(f.directory).filter((name) => name.includes('.tmp.'))).toEqual([])
})

it('preserves provider browser setup on upgrade and persists explicit host browser routing independently', () => {
  const { store } = fixture(DEFAULT_APP_PREFERENCES)
  expect(store.preferences().agentBrowser).toEqual({
    agentBrowser: 'integrated',
    providerOverrides: {},
    defaultProfileId: 'default',
  })
  store.set({
    ...store.preferences(),
    agentBrowser: {
      agentBrowser: 'integrated',
      providerOverrides: { codex: 'provider' },
      defaultProfileId: 'temporary',
    },
  })
  expect(store.preferences().agentBrowser).toEqual({
    agentBrowser: 'integrated',
    providerOverrides: { codex: 'provider' },
    defaultProfileId: 'temporary',
  })
  const previous = store.preferences()
  expect(() =>
    store.set({ ...previous, agentBrowser: { ...previous.agentBrowser, defaultProfileId: '../other-profile' } }),
  ).toThrow()
  expect(store.preferences().agentBrowser).toEqual(previous.agentBrowser)
})
