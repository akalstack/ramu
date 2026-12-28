import type { BranchChoice, WorkspaceChoice } from '@ramu/shared/workspaceDefaults'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import {
  AUTO_PROJECT,
  DEFAULT_AGENT_SETTINGS,
  NO_PROJECT,
  type Attachment,
  type FileContext,
  type AgentSettings,
} from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  projectOptions: [] as { value: string; label: string }[],
  prompt: 'Fix login',
  failMethod: '',
  openedTasks: [] as string[],
  returnedTo: [] as string[],
  route: { kind: 'unknown' } as Record<string, unknown>,
  setupFailed: false,
  identities: null as unknown,
  saved: null as { candidates: unknown; whole?: string } | null,
  farFails: '',
  offered: [] as unknown[],
  consumed: 0,
  draftUnchanged: true,
  draftPersisted: true,
  model: null as AgentSettings | null,
  modelFailure: '',
  modelConsumed: 0,
  draft: {
    choice: {
      mode: null as 'current' | 'worktree' | null,
      workspaceId: undefined as string | undefined,
      name: undefined as string | undefined,
    } as WorkspaceChoice,
    confirmed: true,
    problem: undefined as string | undefined,
    choose: vi.fn(),
    retry: vi.fn(),
  },
  editor: undefined as { choice?: BranchChoice; onChange: (choice?: BranchChoice) => void } | undefined,
  composer: undefined as { onSubmit: (context: FileContext[], files?: Attachment[]) => Promise<void> } | undefined,
  calls: [] as { method: string; args: unknown[] }[],
  elsewhere: [] as { host: string; method: string; args: unknown[] }[],
  announced: [] as { host: string; key: string; text: string }[],
  opened: [] as { host: string; taskId: string }[],
  workspaces: [] as { id: string; projectId: string; name: string }[],
  tasks: [] as { projectId: string; mode: 'current' | 'worktree'; status: string }[],
  buttons: [] as { children?: ReactNode; onClick?: () => void }[],
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (value: string, args: Record<string, string> = {}) =>
    value.replace(/\{(\w+)\}/g, (_, key: string) => args[key] ?? `{${key}}`),
}))
vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({ preferences: {} }),
}))
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({ initialSettings: DEFAULT_AGENT_SETTINGS, catalogs: [] }),
  settingsNames: () => ({ model: '', effort: '' }),
}))
vi.mock('../src/settings/Usage', () => ({ useUsage: () => [] }))
vi.mock('../src/workspace/workspace', () => ({
  publishedStore: () => null,
  useHostRuntime: () => ({ on: () => () => {} }),
  useWorkspacesOf: () => [],
  useWorkspace: () => ({
    projects: [
      { id: 'p', name: 'Project' },
      { id: 'q', name: 'Account' },
    ],
    repos: { p: [{ id: 'repo', name: 'Repo' }] },
    workspaces: state.workspaces,
    tasks: state.tasks,
    composing: 'p',
    composingWorkspace: null,
    ui: { sidebar: 'threads' },
    refresh: async () => {},
    showTask() {},
    openTask(taskId: string) {
      state.openedTasks.push(taskId)
    },
    openView() {},
    newTask(projectId: string) {
      state.returnedTo.push(projectId)
    },
  }),
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({
    id: 'a',
    status: 'connected',
    invoke: async (method: string, ...args: unknown[]) => {
      state.calls.push({ method, args })
      if (method === state.failMethod) throw new Error('Delivery rejected')
      // The host makes the thread and starts its agent itself: recorded as the calls it runs there.
      if (method === 'thread.begin') {
        const [input, , ...start] = args
        state.calls.push({ method: 'tasks.create', args: [input] })
        if (state.failMethod === 'tasks.create') throw new Error('Delivery rejected')
        state.calls.push({ method: 'agent.start', args: ['created', ...start.slice(0, 4)] })
        return { task: { id: 'created' } }
      }
      if (method === 'projects.route') return state.route
      if (method === 'chats.start') return { taskId: 'project' }
      if (method === 'attachments.chunk') return { data: btoa('photo'), size: 5 }
      if (method === 'tasks.workspaceOptions')
        return {
          defaultCheckoutMode: 'current',
          branchPrefix: 'ramu/',
          branchNaming: 'fixed',
          branchInstructions: '',
          worktreeUnavailable: null,
        }
      if (method === 'tasks.setup' && state.setupFailed) return [{ setupState: 'failed' }]
      return method === 'tasks.setup' ? [] : { id: method === 'agent.start' ? 'session' : 'created' }
    },
  }),
}))
vi.mock('../src/workspace/HostSelection', () => ({
  useHostSelection: () => ({
    activeHost: 'a',
    select: (host: string, destination: { taskId: string }) => state.opened.push({ host, taskId: destination.taskId }),
  }),
}))
vi.mock('../src/workspace/otherHostTargets', () => ({
  useOtherHostTargets: () => ({
    targets: new Map([['host0:jobs', { hostId: 'vps', projectId: 'jobs', name: 'Jobs', hostName: 'vps' }]]),
    candidates: [{ id: 'host0:jobs', name: 'Jobs', host: 'vps' }],
  }),
}))
vi.mock('../src/workspace/addProject', () => ({ useAddProject: () => ({ busy: false }) }))
vi.mock('../src/chat/newChat', () => ({ openedChatOn() {} }))
vi.mock('../src/navigation/SidebarChats', () => ({ useInAppChatHosts: () => () => true }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null, StatusDot: () => null }))
vi.mock('../src/composer/useWorkspaceDraft', () => ({ useWorkspaceDraft: () => state.draft }))
vi.mock('../src/composer/useAgentDraft', () => ({
  useAgentDraft: (_project: string, settings: unknown) => ({
    settings: state.model ?? settings,
    choice: { version: 1 },
    defaults: undefined,
    verify: async () => {
      if (state.modelFailure) throw Error(state.modelFailure)
      return state.model ?? settings
    },
    consume() {
      state.modelConsumed++
    },
  }),
}))
vi.mock('../src/composer/drafts', () => ({
  clearDraft() {},
  draftKey: { newChat: (id: string) => id },
  draftStore: () => null,
  loadDraft: () => state.prompt,
  loadJsonDraft: (_key: string, _host: string, _valid: unknown, empty: unknown) => empty,
  loadSentPrompts: () => [],
  saveDraft: () => true,
  saveJsonDraft() {},
  saveSentPrompt: () => [],
  useDraftPersistence: () => () => {
    state.consumed++
    return { unchanged: state.draftUnchanged, persisted: state.draftPersisted }
  },
  afterSentElsewhere: (current: string) => current,
  announceDraftSent: (host: string, key: string, text: string) => state.announced.push({ host, key, text }),
  useDraftSentElsewhere() {},
}))
vi.mock('../src/composer/routeChoice', () => ({
  loadRouteChoice: () => state.saved?.candidates ?? null,
  routeWhole: () => state.saved?.whole,
  saveRouteChoice: (_store: unknown, _prompt: string, candidates: unknown) => state.offered.push(candidates),
}))
vi.mock('../src/hostStorage', () => ({ hostStorageFor: () => ({ getItem: () => null, setItem() {} }) }))
vi.mock('../src/ipc', () => ({
  ramu: {
    invokeOn: async (host: string, method: string, ...args: unknown[]) => {
      state.elsewhere.push({ host, method, args })
      if (method === 'identities.get') return state.identities
      if (method === state.farFails) throw new Error('Connection lost')
      if (method === 'attachments.begin') return 'token'
      if (method === 'attachments.finish') return { id: 'far-photo' }
      if (method === 'tasks.workspaceOptions') return { defaultCheckoutMode: 'current', worktreeUnavailable: null }
      if (method === 'chats.start') return { taskId: 'far-project' }
      return method === 'thread.begin' ? { task: { id: 'far-thread' } } : null
    },
  },
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError() {} }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
vi.mock('../src/Brand', () => ({ AnimatedMark: () => null }))
vi.mock('../src/views/agent/components/AgentHeader', () => ({ StartingAgentHeader: () => null }))
vi.mock('../src/views/agent/components/StartingThread', () => ({ StartingTranscript: () => null }))
vi.mock('../src/dataQueries', () => ({ ipcQueryKeyOn: (...key: unknown[]) => key }))
vi.mock('../src/chat/AgentControls', () => ({ AgentControls: () => null }))
vi.mock('../src/composer/Composer', () => ({
  Composer: (props: { onSubmit: (context: FileContext[], files?: Attachment[]) => Promise<void> }) => {
    state.composer = props
    return null
  },
}))
vi.mock('../src/composer/ComposerTray', () => ({ ComposerTray: ({ children }: { children?: ReactNode }) => children }))
vi.mock('../src/workspace/BranchNameEditor', () => ({
  BranchNameEditor: (props: { choice?: BranchChoice; onChange: (choice?: BranchChoice) => void }) => {
    state.editor = props
    return null
  },
}))
vi.mock('../src/Menu', () => ({ Menu: () => null }))
vi.mock('../src/components/combobox', () => ({
  Combobox: (props: { options: { value: string; label: string }[] }) => {
    state.projectOptions = props.options
    return null
  },
}))
vi.mock('../src/components/desktop-button', () => ({
  Button: (props: { children?: ReactNode; onClick?: () => void }) => {
    state.buttons.push(props)
    return createElement('button', null, props.children)
  },
}))
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: async () => {}, setQueryData() {} }),
  useQuery: ({ queryKey }: { queryKey: readonly unknown[] }) => ({
    data:
      queryKey[0] === 'workspace-options'
        ? {
            defaultCheckoutMode: 'current',
            branchPrefix: 'ramu/',
            branchNaming: 'fixed',
            branchInstructions: '',
            worktreeUnavailable: null,
          }
        : queryKey[0] === 'start-route'
          ? null
          : queryKey[0] === 'forge-issues'
            ? { issues: [], truncated: [] }
            : [],
  }),
}))
import { NewThread } from '../src/NewThread'
import { sendingThreads, startingThreads } from '../src/workspace/startingThreads'

beforeEach(() => {
  state.openedTasks = []
  state.tasks = []
  state.buttons = []
  state.returnedTo = []
  state.prompt = 'Fix login'
  state.failMethod = ''
  state.farFails = ''
  state.identities = null
  state.offered = []
  state.elsewhere = []
  state.opened = []
  state.route = { kind: 'unknown' }
  state.setupFailed = false
  state.consumed = 0
  state.announced = []
  state.draftUnchanged = true
  state.draftPersisted = true
  state.model = null
  state.modelFailure = ''
  state.modelConsumed = 0
  state.calls = []
  state.workspaces = []
  state.composer = undefined
  state.editor = undefined
  state.draft.choose.mockImplementation((choice: WorkspaceChoice) => {
    state.draft.choice = choice
  })
  state.draft.choice = { mode: null, workspaceId: undefined, name: undefined }
  state.draft.confirmed = true
  state.draft.problem = undefined
})
const render = (projectId = 'p') => {
  sendingThreads.open('a')
  sendingThreads.setInFront({ hostId: 'a', page: projectId })
  return renderToStaticMarkup(createElement(NewThread, { projectId, onProjectChange() {} }))
}

it('refuses creation until an unreadable draft workspace choice is reviewed', async () => {
  state.draft.confirmed = false
  state.draft.problem = 'storage'
  expect(render()).toContain('saved workspace choice could not be restored')
  await expect(state.composer!.onSubmit([])).rejects.toThrow('saved workspace choice could not be restored')
  expect(state.calls).toEqual([])
})

it('keeps a removed workspace visible and refuses to replace it with a new checkout', async () => {
  state.draft.choice = { mode: 'worktree', workspaceId: 'removed', name: 'Login' }
  state.workspaces = [{ id: 'removed', projectId: 'another-project', name: 'Login' }]
  expect(render()).toContain('Saved workspace is unavailable')
  await expect(state.composer!.onSubmit([])).rejects.toThrow('Saved workspace is unavailable')
  expect(state.calls).toEqual([])
})

it('reuses the restored workspace ID and exact mode through the existing creation boundary', async () => {
  state.draft.choice = { mode: 'worktree', workspaceId: 'w', name: 'Login' }
  state.workspaces = [{ id: 'w', projectId: 'p', name: 'Login' }]
  render()
  await state.composer!.onSubmit([])
  expect(state.calls.find((call) => call.method === 'tasks.create')?.args[0]).toMatchObject({
    projectId: 'p',
    mode: 'worktree',
    workspaceId: 'w',
  })
  expect(state.calls.some((call) => call.method === 'agent.start')).toBe(true)
})

it('keeps no-project threads usable when workspace metadata storage is unavailable', async () => {
  state.draft.confirmed = false
  state.draft.problem = 'storage'
  render(NO_PROJECT)
  await state.composer!.onSubmit([])
  expect(state.calls.find((call) => call.method === 'tasks.create')?.args[0]).toMatchObject({
    projectId: NO_PROJECT,
    mode: 'current',
    workspaceId: undefined,
  })
})

it('retains the unsent snapshot and reports rejection when the host refuses the thread', async () => {
  state.failMethod = 'thread.begin'
  render()
  await expect(state.composer!.onSubmit([])).rejects.toThrow('Delivery rejected')
  expect(state.consumed).toBe(0)
  expect(state.openedTasks).toEqual([])
})

it('hands the opened thread its first message to draw until the host has it, and keeps none when it is refused', async () => {
  render()
  await state.composer!.onSubmit([])
  // The thread draws the message from the send to the host's copy; the thread view lets it go when that copy arrives.
  expect(startingThreads.get('created')).toMatchObject({ text: 'Fix login', attachments: [] })
  startingThreads.delete('created')

  state.failMethod = 'thread.begin'
  render()
  await expect(state.composer!.onSubmit([])).rejects.toThrow('Delivery rejected')
  expect(startingThreads.get('created')).toBeUndefined()
})

it('opens a worktree thread at once and leaves its setup to the host, which keeps the message if setup fails', async () => {
  state.draft.choice.mode = 'worktree'
  render()
  await state.composer!.onSubmit([])
  expect(state.consumed).toBe(1)
  expect(state.openedTasks).toContain('created')
  // Other New thread screens on this draft (a project pane kept mounted while hidden) let the sent message go.
  expect(state.announced).toEqual([expect.objectContaining({ key: expect.any(String), text: state.prompt })])
  // Setting up and starting happen on the host; nothing here deletes the thread or sets it up again.
  expect(state.calls.some((call) => call.method === 'tasks.delete' || call.method === 'tasks.setup')).toBe(false)
})

it('lists a thread that started after the person left, and changes nothing on screen', async () => {
  render()
  const sent = state.composer!.onSubmit([])
  expect(sendingThreads.shown('a', 'p')).toMatchObject({ title: 'Fix login', kind: 'thread' })
  sendingThreads.setInFront(null)
  await sent
  expect(state.openedTasks).toEqual([])
  expect(state.returnedTo).toEqual([])
  expect(sendingThreads.all().at(-1)).toMatchObject({ taskId: 'created', done: true })
  // The message is gone from the box all the same.
  expect(state.consumed).toBe(1)
})

it('leaves the person where they are when a start they left fails, with the message and its reason on its row', async () => {
  state.failMethod = 'thread.begin'
  render()
  const sent = state.composer!.onSubmit([], [photo]).catch(() => {})
  sendingThreads.setInFront(null)
  await sent
  expect(state.returnedTo).toEqual([])
  expect(sendingThreads.all().at(-1)).toMatchObject({
    text: 'Fix login',
    attachments: [photo],
    returned: { reason: expect.stringContaining('Delivery rejected') },
  })
})

it('supports a deliberate file-only first message through the existing context boundary', async () => {
  state.prompt = ''
  const context: FileContext[] = [{ repoId: 'repo', path: 'src/login.ts', source: 'mention' }]
  render()
  await state.composer!.onSubmit(context)
  expect(state.calls.find((call) => call.method === 'tasks.create')?.args[0]).toMatchObject({
    title: 'Discuss login.ts',
  })
  expect(state.calls.find((call) => call.method === 'agent.start')?.args.at(-1)).toEqual(context)
  expect(state.consumed).toBe(1)
})

it('restores branch edits and saves new candidates with their naming request before submission', async () => {
  state.draft.choice = {
    mode: 'worktree',
    branch: {
      title: 'Earlier request',
      intent: { strategy: 'semantic', instructions: '', prompt: 'Earlier request' },
      choice: { name: 'mine/login', source: 'manual' },
    },
  }
  render()
  expect(state.editor?.choice?.name).toBe('mine/login')
  state.editor!.onChange({ name: 'manual/reviewed', source: 'manual' })
  expect(state.draft.choice.branch).toEqual({
    title: 'Fix login',
    intent: { strategy: 'fixed', instructions: '', prompt: 'Fix login' },
    choice: { name: 'manual/reviewed', source: 'manual' },
  })
  render()
  await state.composer!.onSubmit([])
  expect(state.calls.find((call) => call.method === 'tasks.create')?.args[0]).toMatchObject({
    branchChoice: { name: 'manual/reviewed', source: 'manual' },
  })
})

it('expires a generated snapshot with changed request inputs and preserves invalid manual edits for correction', async () => {
  state.draft.choice = {
    mode: 'worktree',
    branch: {
      title: 'Earlier request',
      intent: { strategy: 'fixed', instructions: '', prompt: 'Earlier request' },
      choice: { name: 'old/generated', source: 'generated' },
    },
  }
  render()
  expect(state.editor?.choice).toBeUndefined()
  state.editor!.onChange({ name: 'unfinished/', source: 'manual' })
  render()
  expect(state.editor?.choice?.name).toBe('unfinished/')
  await expect(state.composer!.onSubmit([])).rejects.toThrow('Invalid Git branch name')
  expect(state.calls).toEqual([])
  state.editor!.onChange(undefined)
  render()
  expect(state.draft.choice.branch).toBeUndefined()
  await state.composer!.onSubmit([])
  expect(state.calls.some((call) => call.method === 'tasks.create')).toBe(true)
})

it('revalidates model defaults before allocating a thread and preserves the draft when they need review', async () => {
  state.modelFailure = 'Repository model defaults changed. Review the model before sending.'
  render()
  await expect(state.composer!.onSubmit([])).rejects.toThrow('Repository model defaults changed')
  expect(state.calls).toEqual([])
  expect(state.consumed).toBe(0)
  expect(state.modelConsumed).toBe(0)
  expect(state.prompt).toBe('Fix login')
})

it('starts with the reviewed effective model settings and consumes model intent only after successful delivery', async () => {
  state.model = {
    ...DEFAULT_AGENT_SETTINGS,
    provider: 'codex',
    model: 'reviewed-model',
    effort: 'high',
    access: 'edits',
  }
  render()
  await state.composer!.onSubmit([])
  expect(state.calls.find((call) => call.method === 'agent.start')!.args[2]).toEqual(state.model)
  expect(state.modelConsumed).toBe(1)
})

it('retains model intent when newer text survives a send acknowledgement or text persistence failed', async () => {
  state.model = { ...DEFAULT_AGENT_SETTINGS, provider: 'codex', model: 'keep-for-newer-draft' }
  state.draftUnchanged = false
  render()
  await state.composer!.onSubmit([])
  expect(state.modelConsumed).toBe(0)
  state.draftUnchanged = true
  state.draftPersisted = false
  render()
  await state.composer!.onSubmit([])
  expect(state.modelConsumed).toBe(0)
})

it('keeps Auto in the project picker once a project is selected', () => {
  render('p')
  expect(state.projectOptions.map((option) => option.value)).toContain(AUTO_PROJECT)
})

it('Auto creates the thread in the project the router resolved, without a speculative thread first', async () => {
  state.route = { kind: 'resolved', projectId: 'p', reason: 'Mentions “Project”', via: 'name' }
  render(AUTO_PROJECT)
  await state.composer!.onSubmit([])
  const methods = state.calls.map((call) => call.method)
  expect(methods.indexOf('projects.route')).toBeLessThan(methods.indexOf('tasks.create'))
  expect(state.calls.find((call) => call.method === 'tasks.create')?.args[0]).toMatchObject({
    projectId: 'p',
    mode: 'current',
  })
  expect(methods).toContain('agent.start')
})

it('Auto creates nothing and keeps the draft when the router cannot pick one project', async () => {
  for (const route of [
    { kind: 'ambiguous', candidates: [{ projectId: 'p', reason: 'x' }] },
    { kind: 'unknown' },
    { kind: 'unavailable', reason: 'ai-failed' },
  ]) {
    state.calls = []
    state.consumed = 0
    state.route = route
    render(AUTO_PROJECT)
    await state.composer!.onSubmit([])
    expect(state.calls.map((call) => call.method)).toEqual(['projects.route'])
    expect(state.consumed).toBe(0)
  }
})

it('Auto sends a request for something new in the person’s own words, with no project', async () => {
  state.route = { kind: 'new', reason: 'A new site', name: 'recipe-site' }
  render(AUTO_PROJECT)
  await state.composer!.onSubmit([])
  expect(state.calls.find((call) => call.method === 'tasks.create')?.args[0]).toMatchObject({ projectId: NO_PROJECT })
  expect(state.calls.find((call) => call.method === 'agent.start')?.args[1]).toBe('Fix login')
  expect(state.calls.map((call) => call.method)).not.toContain('projects.create')
})

it('Auto starts a request that belongs to a project on another host there, and opens it', async () => {
  state.route = { kind: 'resolved', projectId: 'host0:jobs', reason: 'Mentions “Jobs”', via: 'name' }
  state.elsewhere = []
  state.opened = []
  render(AUTO_PROJECT)
  await state.composer!.onSubmit([])
  const route = state.calls.find((call) => call.method === 'projects.route')
  expect(route?.args[2]).toEqual({ others: [{ id: 'host0:jobs', name: 'Jobs', host: 'vps' }], localHost: '' })
  expect(state.calls.some((call) => call.method === 'tasks.create')).toBe(false)
  const begun = state.elsewhere.find((call) => call.method === 'thread.begin')
  expect(begun).toMatchObject({ host: 'vps' })
  expect(begun!.args[0]).toMatchObject({ projectId: 'jobs', title: 'Fix login', mode: 'current' })
  expect(begun!.args[2]).toBe('Fix login')
  expect(state.opened).toEqual([{ host: 'vps', taskId: 'far-thread' }])
  expect(state.consumed).toBe(1)
})

const photo = { id: 'photo', name: 'crash.png', size: 5, mimeType: 'image/png', path: '' } as Attachment
const pointed: FileContext = { repoId: 'repo', path: 'src/login.ts', source: 'mention' }
const several = (...ids: string[]) => ({
  kind: 'several',
  parts: ids.map((projectId) => ({ projectId, reason: 'Mentions it' })),
})

it('Auto copies files to the other host and says there which files were pointed at', async () => {
  state.route = { kind: 'resolved', projectId: 'host0:jobs', reason: 'Mentions “Jobs”', via: 'name' }
  render(AUTO_PROJECT)
  await state.composer!.onSubmit([pointed], [photo])
  const begun = state.elsewhere.find((call) => call.method === 'thread.begin')!
  expect(begun.args[2]).toContain('src/login.ts')
  expect(begun.args[4]).toEqual(['far-photo'])
  expect(state.elsewhere.find((call) => call.method === 'attachments.part')?.args).toEqual(['token', 0, btoa('photo')])
})

it('Auto keeps the message when the other host fails half way', async () => {
  state.route = { kind: 'resolved', projectId: 'host0:jobs', reason: 'Mentions “Jobs”', via: 'name' }
  state.farFails = 'attachments.finish'
  render(AUTO_PROJECT)
  await expect(state.composer!.onSubmit([], [photo])).rejects.toThrow('Connection lost')
  expect(state.elsewhere.some((call) => call.method === 'thread.begin')).toBe(false)
  expect(state.consumed).toBe(0)
})

it('Auto starts one project with the message when several repositories need changes', async () => {
  state.route = several('p', 'q')
  render(AUTO_PROJECT)
  await state.composer!.onSubmit([pointed], [photo])
  const called = (method: string) => state.calls.find((call) => call.method === method)?.args
  expect(called('chats.setContext')).toEqual([
    'project',
    [
      { kind: 'repository', id: 'p' },
      { kind: 'repository', id: 'q' },
    ],
  ])
  expect(called('chats.chosen')).toEqual([
    'project',
    [
      { id: 'p', name: 'Project' },
      { id: 'q', name: 'Account' },
    ],
  ])
  expect(called('agent.start')?.slice(0, 5)).toEqual(['project', 'Fix login', expect.anything(), ['photo'], [pointed]])
  expect(state.calls.some((call) => call.method === 'tasks.create')).toBe(false)
  expect(state.consumed).toBe(1)
})

it('Auto takes back a project whose agent does not start and keeps the message', async () => {
  state.route = several('p', 'q')
  state.failMethod = 'agent.start'
  render(AUTO_PROJECT)
  await expect(state.composer!.onSubmit([], [photo])).rejects.toThrow('Delivery rejected')
  expect(state.calls.at(-1)).toEqual({ method: 'tasks.delete', args: ['project', false] })
  expect(state.consumed).toBe(0)
})

it('Auto asks before mixing identities, and never starts apart threads for repositories on different hosts', async () => {
  state.route = several('p', 'q')
  state.identities = {
    settings: { identities: [{ id: 'work', isDefault: true }, { id: 'home' }] },
    projects: [{ projectId: 'q', identityId: 'home' }],
  }
  render(AUTO_PROJECT)
  await state.composer!.onSubmit([])
  expect(state.offered.at(-1)).toMatchObject([
    { projectId: 'p', together: true },
    { projectId: 'q', together: true },
  ])
  state.route = several('p', 'host0:jobs')
  await state.composer!.onSubmit([])
  expect(state.offered.at(-1)).toEqual(several('p', 'host0:jobs').parts)
  expect(state.calls.some(({ method }) => method === 'chats.start' || method === 'thread.begin')).toBe(false)
  expect(state.elsewhere.map(({ method }) => method)).toEqual(['identities.get'])
  expect(state.consumed).toBe(0)
})

it('Auto offers a project beside the likely repository when it cannot tell one from several', async () => {
  const candidates = ['p', 'q'].map((projectId) => ({ projectId, reason: 'Fits' }))
  state.route = { kind: 'ambiguous', candidates, together: ['p', 'q'] }
  render(AUTO_PROJECT)
  await state.composer!.onSubmit([])
  expect(state.offered.at(-1)).toEqual(candidates.map((choice) => ({ ...choice, together: true })))
  expect(state.calls.some(({ method }) => method === 'chats.start' || method === 'thread.begin')).toBe(false)
  state.route = { kind: 'ambiguous', candidates }
  await state.composer!.onSubmit([])
  expect(state.offered.at(-1)).toEqual(candidates)
})

it('Auto never sends a stale or missing destination to the server', async () => {
  state.route = { kind: 'resolved', projectId: 'gone', reason: 'Mentions “Gone”', via: 'name' }
  render(AUTO_PROJECT)
  await expect(state.composer!.onSubmit([])).rejects.toThrow('no longer available')
  expect(state.calls.some((call) => call.method === 'tasks.create')).toBe(false)
})

it('offers a new worktree when the default checkout already has a thread at work', () => {
  expect(render()).not.toContain('working in this checkout')
  state.tasks = [
    { projectId: 'p', mode: 'current', status: 'running' },
    { projectId: 'p', mode: 'worktree', status: 'running' },
  ]
  expect(render()).toContain('Another thread is working in this checkout.')
  state.buttons.find((button) => button.children === 'Use a new worktree')!.onClick!()
  expect(state.draft.choose).toHaveBeenCalledWith({ mode: 'worktree', branch: undefined })
})
