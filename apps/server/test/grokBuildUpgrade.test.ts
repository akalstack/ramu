import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { providerName } from '@ramu/shared/providers/providers'
import { settingsSchema } from '../src/background/routines'
import { openDb } from '../src/db'
import { SessionStore } from '../src/agent/sessionStore'
import { choiceFrom } from '../src/cli/print'
import { agentSettings } from '../src/ipc/schemas'
import { cursorApiKey } from '../src/providers/cursor'
import { configureProviderAccounts, configureProviderBinaries } from '../src/providers/providerBinaries'
import { SettingsStore } from '../src/settings/settingsStore'

let dir: string
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-grok-build-')))
})
afterEach(() => {
  vi.unstubAllEnvs()
  configureProviderBinaries({})
  rmSync(dir, { recursive: true, force: true })
})

// What 1.1.0-rc.8 wrote while the provider was called Cursor. It keeps the id `cursor`, so nothing is migrated.
const step = { id: 's', name: 'Fast', provider: 'cursor', model: 'composer-2.5', effort: null, accountId: 'work' }
const threadSettings = {
  provider: 'cursor',
  accountId: 'work',
  model: 'composer-2.5',
  effort: null,
  serviceTier: 'standard',
  access: 'full',
  autoFallback: true,
}

it('loads the settings, logins and model choices rc.8 saved, and stays signed in', () => {
  const warn = vi.fn()
  writeFileSync(
    join(dir, 'settings.json'),
    JSON.stringify({
      providerBinaries: {
        cursor: { binary: '/opt/cursor-agent', accounts: [{ id: 'work', name: 'Work' }], accountOrder: ['work'] },
      },
      favoriteModels: ['cursor:composer-2.5'],
      visibleModels: { cursor: ['composer-2.5'] },
      startedThreads: { providers: ['cursor'], strong: { ...step, id: undefined, name: undefined } },
      models: {
        defaultBarMode: 'effort',
        defaultSetId: 'set',
        defaultStepId: 's',
        sets: [{ id: 'set', name: 'Mine', steps: [step] }],
      },
    }),
  )
  const store = new SettingsStore(dir, warn)
  try {
    const saved = store.preferences()
    expect(warn).not.toHaveBeenCalled()
    expect(saved.providerBinaries?.cursor).toMatchObject({ binary: '/opt/cursor-agent', accounts: [{ id: 'work' }] })
    expect(saved.favoriteModels).toEqual(['cursor:composer-2.5'])
    expect(saved.visibleModels).toEqual({ cursor: ['composer-2.5'] })
    expect(saved.startedThreads).toMatchObject({ providers: ['cursor'], strong: { accountId: 'work' } })

    // The login file is where rc.8 left it, so nobody signs in again.
    vi.stubEnv('CURSOR_API_KEY', '')
    configureProviderAccounts(join(dir, 'accounts'))
    configureProviderBinaries(saved.providerBinaries ?? {})
    const sdk = join(dir, 'accounts', 'cursor', 'work', 'sdk')
    mkdirSync(sdk, { recursive: true })
    writeFileSync(join(sdk, 'auth.json'), JSON.stringify({ version: 1, apiKey: 'saved-key' }))
    expect(cursorApiKey('work')).toBe('saved-key')
  } finally {
    store.close()
  }
})

it('opens rc.8 threads and routines, and takes the id older phones and hosts send', () => {
  const db = openDb(join(dir, 'ramu.db'))
  try {
    db.exec(`INSERT INTO projects (id,name,created_at) VALUES ('p','P',0);
      INSERT INTO tasks (id,project_id,title,mode,status,created_at) VALUES ('t','p','T','current','idle',0);`)
    db.prepare(
      `INSERT INTO agent_sessions (id,task_id,provider,cwd,state,provider_session_id,created_at,settings)
       VALUES ('a','t','cursor',?,'idle','agent-1',0,?)`,
    ).run(dir, JSON.stringify(threadSettings))
    const session = new SessionStore({ onEvent: () => {} }, db).get('a')
    expect(session).toMatchObject({ provider: 'cursor', settings: { model: 'composer-2.5', accountId: 'work' } })
    expect(providerName(session.provider)).toBe('Grok Build')
  } finally {
    db.close()
  }
  expect(agentSettings.parse(threadSettings)).toEqual(threadSettings)
  expect(settingsSchema.parse(threadSettings).provider).toBe('cursor')
  expect(choiceFrom({ provider: 'cursor' })).toEqual({ provider: 'cursor' })
  expect(choiceFrom({ provider: 'grok-build' })).toEqual({ provider: 'cursor' })
})
