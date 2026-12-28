import { beforeEach, expect, it, vi } from 'vitest'
import { NO_PROJECT, type Task } from '@ramu/shared/types'
import { registerTidyUpHandlers } from '../src/ipc/handlers/tidyUp'
import type { HandlerContext } from '../src/ipc/types'

const OLD = Date.now() - 60 * 24 * 60 * 60_000
const project = (id: string, extra: Partial<Task> = {}) =>
  ({
    id,
    projectId: NO_PROJECT,
    title: `Title ${id}`,
    status: 'idle',
    createdAt: OLD,
    lastActiveAt: OLD,
    pinnedAt: null,
    group: null,
    channel: { id: 'ramu-chat', name: 'Ramu', inApp: true },
    ...extra,
  }) as Task

let tasks: Task[]
let answer: string
let preferences: Record<string, unknown>
let identities: unknown
let analyze: ReturnType<typeof vi.fn>
const suggest = () =>
  registerTidyUpHandlers({
    workspace: {
      listTasks: () => tasks,
      getAppState: (key: string, fallback: unknown) =>
        key === 'model-preferences'
          ? {
              sets: [],
              defaultSetId: '',
              defaultStepId: '',
              defaultModel: { provider: 'claude-code', model: 'claude-opus-5-6', effort: 'high' },
            }
          : fallback,
    },
    agents: {
      analyze,
      catalog: async () => [
        {
          provider: 'claude-code',
          models: ['claude-opus-5-6', 'claude-haiku-5-5'].map((id) => ({
            provider: 'claude-code',
            id,
            name: id,
            efforts: ['low', 'high'],
            defaultEffort: 'high',
          })),
        },
      ],
    },
    identities,
    chatContext: {
      view: (id: string) =>
        id === 'a'
          ? [
              { kind: 'repository', id: 'r1', name: 'garden' },
              { kind: 'repository', id: 'r2', name: 'client-app' },
              { kind: 'folder', path: '/secret/place', name: 'place' },
            ]
          : [],
    },
    storedPreferences: () => preferences,
  } as unknown as HandlerContext)['projects.suggestGroups']!.run() as Promise<unknown>
const sent = () => analyze.mock.calls[0] as [string, Record<string, unknown>]

beforeEach(() => {
  tasks = [project('a'), project('b')]
  answer = '{"groups":[{"name":"Garden","projects":[1,2]}],"archive":[]}'
  preferences = {}
  identities = undefined
  analyze = vi.fn(async () => ({ message: answer, provider: 'claude-code', model: 'm' }))
})

it('sends names only, on a light model, and answers with the projects’ ids', async () => {
  tasks.push(
    project('gone', { status: 'archived' }),
    project('thread', { projectId: 'p' }),
    project('telegram', { channel: { id: 'tg', name: 'Telegram' } as Task['channel'] }),
  )
  expect(await suggest()).toEqual({ groups: [{ name: 'Garden', projects: ['a', 'b'] }], archive: [] })
  const [prompt, settings] = sent()
  expect(prompt).toContain('"name":"Title a","repositories":["garden","client-app"]')
  for (const absent of ['gone', 'thread', 'telegram', '/secret', 'place"']) expect(prompt).not.toContain(absent)
  expect(settings).toMatchObject({ provider: 'claude-code', model: 'claude-haiku-5-5', effort: 'low' })
  expect(analyze).toHaveBeenCalledTimes(1)
})

it('uses the title model the person chose', async () => {
  preferences = { titleModel: { provider: 'claude-code', model: 'claude-opus-5-6', effort: 'high' } }
  await suggest()
  expect(sent()[1]).toMatchObject({ model: 'claude-opus-5-6', effort: 'low' })
})

it('names only quiet, idle, unpinned projects as ones to archive', async () => {
  tasks = [
    project('old'),
    project('pinned', { pinnedAt: 1 }),
    project('recent', { lastActiveAt: Date.now() }),
    project('busy', { status: 'running' }),
  ]
  answer = '{"groups":[],"archive":[1,2,3,4]}'
  expect(await suggest()).toEqual({ groups: [], archive: ['old'] })
})

it('keeps another identity’s repositories out, and uses a login of the projects’ own', async () => {
  const home = { id: 'home' }
  identities = {
    settings: () => ({ identities: [home, { id: 'client' }] }),
    defaultIdentity: () => home,
    forProject: (id: string) => (id === 'r2' ? { id: 'client' } : home),
    allowed: () => false,
    ownAccount: () => 'provider:claude-code:mine',
  }
  await suggest()
  expect(sent()[0]).toContain('"repositories":["garden"]')
  expect(sent()[0]).not.toContain('client-app')
  expect(sent()[1]).toMatchObject({ accountId: 'mine' })
  identities = { ...(identities as object), ownAccount: () => null }
  await expect(suggest()).rejects.toThrow('No login of this identity')
  expect(analyze).toHaveBeenCalledTimes(1)
})

it('says so when the model fails or answers with no groups', async () => {
  answer = 'Sorry, no.'
  await expect(suggest()).rejects.toThrow('The model gave no groups')
  analyze = vi.fn(async () => Promise.reject(new Error('Usage limit')))
  await expect(suggest()).rejects.toThrow('Usage limit')
})
