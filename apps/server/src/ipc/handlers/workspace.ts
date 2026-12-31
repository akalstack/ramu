import type { TaskRemovalReview } from '@ramu/shared/chat/taskRemoval'
import type { FolderChoice } from '@ramu/shared/projectFolder'
import { CHAT_INSTRUCTIONS_MAX } from '@ramu/shared/chat/chatInstructions'
import { archivedOrder, archivedThreadsPage, type ArchivedBy, type ArchivedCursor } from '@ramu/shared/archivedThreads'
import { resolveWorkModel, withWorkModel, type WorkModel } from '@ramu/shared/providers/workModel'
import { branchConvention, generateBranchName } from '../../workspace/branchNaming'
import { isConversation } from '@ramu/shared/chat/conversations'
import { sentMessage } from '@ramu/shared/chat/visibleMessage'
import { hasStartedThreads } from '@ramu/shared/workspace/startAcrossRepositories'
import { currentBranch } from '../../workspace/git'
import { projectActionSchema } from '@ramu/shared/projectConfig'
import { ProjectActions } from '../../workspace/projectActions'
import { ProjectRepositories } from '../../workspace/projectRepositories'
import { ProjectIcons } from '../../workspace/projectIcons'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { inOverview } from '@ramu/shared/hostOverview'
import { homedir } from 'node:os'
import { recentRepositories } from '../../remote/recentRepos'
import { PROJECT_ICON_MAX_BYTES, PROJECT_ICON_MIMES, type ProjectIconChoice } from '@ramu/shared/projectIcon'
import { projectAgentDefaults } from '../../workspace/projectAgentDefaults'
import { createProjectFolder } from '../../workspace/projectCreate'
import { PROJECT_NAME, STACK_IDS, type StackId } from '@ramu/shared/stacks'
import { z } from 'zod'
import { projectFinishedWork, setProjectFinishedWork } from '../../workspace/finishedWork'
import type { FinishedWork, ProjectGroup, ThreadFolder } from '@ramu/shared/types'
import type { TouchedProjects } from '@ramu/shared/chat/touchedProjects'
import {
  doneOrder,
  isDoneThread,
  listedThreads,
  olderDoneThreads,
  type DoneCursor,
  type ThreadListOptions,
} from '@ramu/shared/doneThreads'
import { doneThreadsIn, type DoneFilter } from '@ramu/shared/donePages'
import {
  DEFAULT_AGENT_SETTINGS,
  type ModelPreferences,
  type AgentSettings,
  type ProjectAction,
} from '@ramu/shared/types'
import type { Workspace } from '../../workspace/workspace'
import {
  parseBranchTypes,
  validBranchName,
  validBranchPrefix,
  type BranchChoice,
  type BranchNamingIntent,
} from '@ramu/shared/workspaceDefaults'
import { routeProject } from '../../workspace/projectRouter'
import type { RoutingCandidate } from '@ramu/shared/workspace/projectRouting'
import type {
  ContinuationChatStart,
  ContinuationRepo,
  ContinuationStart,
  ContinuedEvent,
} from '@ramu/shared/continuation'
import { agentSettings, attachmentIds, id, workModel } from '../schemas'
import { GROUP_NAME_MAX } from '@ramu/shared/chat/projectGroups'
import type { RegisterHandlers } from '../types'
import { repositoryRemoval } from '../repositoryRemoval'
import { repositoryRename, type RenameRepositoryOptions } from '../repositoryRename'
import { threadOps } from '../threadOps'
import { WRITING_STATES } from '../../agent/constants'
import { connectCheckout, findCheckouts } from '../../workspace/checkouts'
import type { ThreadDoneImpact } from '@ramu/shared/chat/threadDone'

const threadListOptions = z
  .object({ recentDone: z.number().int().min(0).max(500), keep: z.array(id).max(2000).optional() })
  .strict()
const projectGroupSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().trim().min(1).max(GROUP_NAME_MAX),
    place: z.number().int().min(0).max(1_000_000),
    at: z.number().int().nonnegative(),
  })
  .strict()
const doneCursorSchema = z.object({ doneAt: z.number().int().nonnegative(), id }).strict()
const doneFilterSchema = z
  .object({
    list: z.enum(['all', 'threads', 'chat']),
    chat: id.optional(),
    roots: z.array(id).max(2000).optional(),
    // Sent by an older app for a host whose projects were off; they are always on, so it changes nothing.
    inAppChats: z.boolean().optional(),
    projects: z.array(id).max(2000).optional(),
    query: z.string().max(200).optional(),
  })
  .strict()
const archivedCursorSchema = z.object({ archivedAt: z.number().int().nonnegative(), id }).strict()
const archivedBySchema = z.union([
  z.object({ kind: z.literal('person') }).strict(),
  z.object({ kind: z.literal('ramu') }).strict(),
  z.object({ kind: z.literal('thread'), taskId: id, title: z.string().max(200) }).strict(),
])

const namingIntent = z.object({
  strategy: z.enum(['fixed', 'semantic', 'custom']),
  instructions: z.string().max(2000),
  prompt: z.string().max(6000),
})
const branchChoice = z.object({
  name: z.string().min(1).max(160).refine(validBranchName),
  source: z.enum(['manual', 'generated', 'fallback']),
})
const planSchema = z.array(
  z.object({
    repoId: id,
    repoName: z.string(),
    baseRef: z.string(),
    baseOid: z
      .string()
      .regex(/^[a-f0-9]{40,64}$/)
      .optional(),
    taskBranch: z.string(),
    path: z.string(),
  }),
)

/** Projects, folders, repositories and chats (tasks). */
/** A project on another of the client's hosts, as the router sees it: names and short descriptions only. */
const iconChoice = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('detected') }).strict(),
  z.object({ kind: z.literal('initials') }).strict(),
  z
    .object({
      kind: z.literal('upload'),
      mime: z.enum(PROJECT_ICON_MIMES),
      // Base64 of at most PROJECT_ICON_MAX_BYTES bytes.
      data: z
        .string()
        .min(1)
        .max(Math.ceil(PROJECT_ICON_MAX_BYTES / 3) * 4),
    })
    .strict(),
  z.object({ kind: z.literal('file'), path: z.string().min(1).max(4096) }).strict(),
])

const routingCandidate = z.object({
  id: z.string().min(1).max(300),
  name: z.string().min(1).max(200),
  host: z.string().max(200).optional(),
  aliases: z.array(z.string().max(100)).max(8).optional(),
  description: z.string().max(1000).optional(),
})

/** What a conversation sent here from another host carries; a thread's also names its project and branch. */
const continuedChat = z.object({
  key: z.string().uuid(),
  from: z.object({
    hostId: z.string().min(1).max(200),
    hostName: z.string().min(1).max(200),
    taskId: id,
    title: z.string().max(200),
  }),
  prompt: z.string().min(1).max(100_000),
  note: z.string().max(4000).optional(),
  settings: agentSettings,
  attachments: attachmentIds,
})

export const registerWorkspaceHandlers: RegisterHandlers = (ctx) => {
  const {
    host,
    workspace,
    agents,
    terminals,
    lock,
    hostFolders,
    watchers,
    loadPreferences,
    threadTitles,
    rules,
    ruleFiles,
    learning,
    threads,
    threadCheckpoints,
    computer,
    testDeviceScreens,
    browser,
    hostBrowser,
    reviews,
    servers,
  } = ctx
  const { deleteThread, threadSummaries, setDone, setArchived, archivePausing, undoArchive } = threadOps(ctx)
  const repositories = repositoryRemoval(ctx)
  const renames = repositoryRename(ctx)
  const continuations = () => {
    if (!threads) throw new Error('Continuing threads is unavailable on this host.')
    return threads
  }
  const pendingNames = new Map<string, AbortController>()
  const projectConfiguration = (projectId: string) => {
    const result = workspace.projectConfiguration(projectId)
    watchers.projectConfigs.ensure(
      projectId,
      workspace.listProjects().find((project) => project.id === projectId)?.root ?? null,
    )
    return result
  }
  const projectPreferences = (projectId: string) => {
    const prefs = loadPreferences()
    const { config } = projectConfiguration(projectId)
    return {
      ...prefs,
      defaultCheckoutMode: config.workspace?.defaultCheckoutMode ?? prefs.defaultCheckoutMode,
      worktreeBranchPrefix: config.workspace?.branchPrefix ?? prefs.worktreeBranchPrefix,
      worktreeBranchNaming: config.workspace?.branchNaming ?? prefs.worktreeBranchNaming,
      worktreeBranchInstructions: config.workspace?.branchInstructions ?? prefs.worktreeBranchInstructions,
      worktreeBranchTypes: config.workspace?.branchTypes?.join(', ') ?? prefs.worktreeBranchTypes,
    }
  }
  const projectActions = new ProjectActions(workspace, projectConfiguration)
  const projectIcons = new ProjectIcons(
    () => join(host.userData, 'project-icons'),
    (projectId) => {
      const project = workspace.listProjects().find((entry) => entry.id === projectId)
      return project ? workspace.projectFolder(project) : null
    },
    {
      get: (key, fallback) => workspace.getAppState(key, fallback),
      set: (key, value) => workspace.setAppState(key, value),
    },
  )
  const knownProject = (projectId: string) => {
    if (!workspace.listProjects().some((project) => project.id === projectId)) throw new Error('Unknown repository')
    return projectId
  }
  const projectRepositories = new ProjectRepositories((projectId) => workspace.listRepositories(projectId))
  /** `thread`: the model and login the thread being started will run on, which Same as thread names its branch with. */
  const generate = async (
    projectId: string,
    title: string,
    intent: BranchNamingIntent,
    options: { signal?: AbortSignal; thread?: WorkModel; prefix?: string } = {},
  ) => {
    const { signal, thread } = options
    const prefs = projectPreferences(projectId)
    const root = workspace.listRepositories(projectId)[0]?.root
    const settings = withWorkModel(
      DEFAULT_AGENT_SETTINGS,
      resolveWorkModel(prefs.intelligence.maintenanceModel, {
        thread,
        models: workspace.getAppState<ModelPreferences | null>('model-preferences', null),
      }),
    )
    return generateBranchName(
      title,
      intent,
      async (prompt, signal) =>
        (
          await agents.analyze(prompt, settings, 400, {
            timeoutMs: 15_000,
            signal,
            defer: false,
            purpose: 'branch-name',
          })
        ).message,
      15_000,
      signal,
      {
        prefix: options.prefix ?? prefs.worktreeBranchPrefix,
        types: parseBranchTypes(prefs.worktreeBranchTypes),
        convention: intent.strategy === 'semantic' && root ? await branchConvention(root) : '',
      },
    )
  }
  /** What marking a thread done would stop, so the person can confirm before running work ends. */
  const doneImpact = async (taskId: string): Promise<ThreadDoneImpact> => ({
    // Build daemons are not asked about: they only speed up the next build. A server under a running command counts
    // with that command.
    servers: new Set(
      ((await servers?.list(taskId).catch(() => [])) ?? [])
        .filter((server) => !server.daemon && (server.orphaned || server.owner.kind === 'agent'))
        .map((server) => server.pid),
    ).size,
    commands: terminals.listBackground(taskId).filter((command) => command.state === 'running').length,
    helpers: agents.list(taskId).filter((session) => session.parentId && WRITING_STATES.includes(session.state)).length,
    turn: agents.list(taskId).some((session) => !session.parentId && WRITING_STATES.includes(session.state)),
    computer: !!(computer?.session(taskId) ?? testDeviceScreens?.session(taskId)),
    browserTabs:
      (hostBrowser?.threadTabs(taskId) ?? 0) +
      (browser?.isReady()
        ? await browser
            .view(taskId, { kind: 'list' })
            .then((tabs) => z.array(z.object({ id: z.string() })).parse(tabs).length)
            .catch(() => 0)
        : 0),
  })
  return {
    'projects.list': {
      args: z.tuple([]),
      run: async () => projectRepositories.label(await workspace.listProjectsWithReach()),
    },
    'projects.route': {
      args: z.tuple([
        z.string().min(1).max(20_000),
        agentSettings,
        z
          .object({
            others: z.array(routingCandidate).max(50).optional(),
            localHost: z.string().max(200).optional(),
          })
          .optional(),
      ]),
      run: (prompt: string, settings: AgentSettings, options?: { others?: RoutingCandidate[]; localHost?: string }) =>
        routeProject(
          prompt,
          settings,
          [
            ...workspace.listProjects().map((project) => ({
              id: project.id,
              name: project.name,
              ...(options?.localHost ? { host: options.localHost } : {}),
              aliases: project.aliases,
              description: project.description,
            })),
            ...(options?.others ?? []),
          ],
          (text, routing, maxLength, analyzeOptions) =>
            agents.analyze(text, routing, maxLength, { ...analyzeOptions, purpose: 'routing' }),
        ),
    },
    'threads.startInProject': {
      args: z.tuple([
        z.object({ projectId: id, title: z.string().min(1).max(200), prompt: z.string().min(1).max(100_000) }),
        agentSettings,
      ]),
      run: async (input: { projectId: string; title: string; prompt: string }, settings: AgentSettings) => {
        if (!threads) throw new Error('Starting threads from another host is unavailable on this host.')
        await agents.validateSettings(settings)
        return threads.startInProject(input, settings)
      },
    },
    'threads.startFromChat': {
      args: z.tuple([
        id,
        z.object({ projectId: id, title: z.string().min(1).max(200), prompt: z.string().min(1).max(100_000) }),
        agentSettings,
      ]),
      run: async (
        chatSessionId: string,
        input: { projectId: string; title: string; prompt: string },
        settings: AgentSettings,
      ) => {
        if (!threads) throw new Error('Starting threads is unavailable on this host.')
        await agents.validateSettings(settings)
        return threads.startFromChat(chatSessionId, input, settings)
      },
    },
    'threads.makeChat': {
      args: z.tuple([id]),
      run: async (taskId: string) => {
        if (!threads) throw new Error('Changing threads is unavailable on this host.')
        await threads.makeChat(taskId)
      },
    },
    'threads.continuationPackage': {
      args: z.tuple([id]),
      run: (taskId: string) => continuations().continuationPackage(taskId),
    },
    'projects.cloneSource': {
      args: z.tuple([id]),
      run: (projectId: string) => continuations().cloneSource(projectId),
    },
    'threads.prepareContinuation': {
      args: z.tuple([z.object({ remoteUrl: z.string().min(1).max(2000), repoName: z.string().min(1).max(200) })]),
      run: (repo: Pick<ContinuationRepo, 'remoteUrl' | 'repoName'>) => continuations().prepareContinuation(repo),
    },
    'threads.prepareChat': {
      args: z.tuple([]),
      run: () => continuations().prepareChat(),
    },
    'threads.continueHere': {
      args: z.tuple([continuedChat.extend({ projectId: id, branch: z.string().max(250) })]),
      run: (start: ContinuationStart) => continuations().continueHere(start),
    },
    // A call of its own, so a host from before it refuses the chat instead of starting a thread.
    'threads.continueChatHere': {
      args: z.tuple([continuedChat.extend({ instructions: z.string().max(CHAT_INSTRUCTIONS_MAX).optional() })]),
      run: (start: ContinuationChatStart) => continuations().continueChatHere(start),
    },
    'threads.continueInWorktree': {
      args: z.tuple([id, agentSettings.optional()]),
      run: (sessionId: string, settings?: AgentSettings) => continuations().continueInWorktree(sessionId, settings),
    },
    'threads.changeFolder': {
      args: z.tuple([id, z.object({ projectId: id, workspaceId: id.optional() })]),
      run: (taskId: string, folder: ThreadFolder) => continuations().changeFolder(taskId, folder),
    },
    'threads.checkpoints': {
      args: z.tuple([]),
      run: () => threadCheckpoints?.list() ?? [],
    },
    'threads.continueFromCheckpoint': {
      args: z.tuple([z.string().uuid()]),
      run: (taskId: string) => {
        if (!threadCheckpoints) throw new Error('Continuing threads is unavailable on this host.')
        return threadCheckpoints.continueHere(taskId)
      },
    },
    'threads.noteContinued': {
      args: z.tuple([
        id,
        z.object({
          hostId: z.string().min(1).max(200),
          host: z.string().max(200),
          taskId: id,
          title: z.string().max(200),
        }),
      ]),
      run: (taskId: string, event: ContinuedEvent) => agents.recordContinued(taskId, event),
    },
    'projects.create': {
      // A chosen parent is checked by hostFolders.create, as the folder browser's folders are.
      args: z.tuple([
        z
          .object({
            name: z.string().max(100).regex(PROJECT_NAME),
            // Older apps may name a stack; they get the same empty project.
            stack: z.enum(STACK_IDS).optional(),
            parent: z.string().min(1).max(4096).optional(),
          })
          .strict(),
      ]),
      run: async ({ parent, stack: _legacyStack, ...input }: { name: string; stack?: StackId; parent?: string }) => {
        const path = await createProjectFolder(
          { parent: parent ?? workspace.newProjectParent(true), ...input },
          { create: (parent, name) => hostFolders.create(parent, name) },
        )
        // The place the person picked is where their next project goes too, from any device or agent.
        if (parent) workspace.rememberProjectParent(await hostFolders.inspect(parent))
        const { project } = await workspace.addProjectFromFolder(await hostFolders.inspect(path))
        return { project, path }
      },
    },
    'projects.defaultParent': { args: z.tuple([]), run: () => workspace.newProjectParent() },
    'folders.places': { args: z.tuple([]), run: () => hostFolders.places() },
    'folders.list': { args: z.tuple([z.string().max(4096)]), run: (path: string) => hostFolders.list(path) },
    'folders.search': { args: z.tuple([z.string().max(200)]), run: (query: string) => hostFolders.search(query) },
    'folders.create': {
      args: z.tuple([z.string().max(4096), z.string().max(200)]),
      run: (path: string, name: string) => hostFolders.create(path, name),
    },
    'folders.addProject': {
      args: z.tuple([z.string().max(4096)]),
      run: async (path: string) => workspace.addProjectFromFolder(await hostFolders.inspect(path)),
    },
    'folders.recentRepositories': {
      args: z.tuple([]),
      run: () =>
        recentRepositories(
          homedir(),
          workspace
            .listProjects()
            .flatMap((project) => [
              ...(project.root ? [project.root] : []),
              ...workspace.listRepositories(project.id).map((repo) => repo.root),
            ]),
        ),
    },
    'folders.findCheckouts': {
      args: z.tuple([z.string().min(3).max(200), z.string().min(1).max(260)]),
      run: (repository: string, origin: string) => findCheckouts(workspace, hostFolders, { repository, origin }),
    },
    'folders.connectCheckout': {
      args: z.tuple([z.string().max(4096), z.string().min(3).max(200), z.string().min(1).max(260)]),
      run: (path: string, repository: string, origin: string) =>
        connectCheckout(workspace, hostFolders, path, { repository, origin }),
    },
    'folders.clone': {
      args: z.tuple([z.string().max(4096), z.string().max(200), z.string().max(4096), z.string().max(64).optional()]),
      run: (parent: string, name: string, url: string, cloneId?: string) =>
        hostFolders.clone(parent, name, url, cloneId),
    },
    'folders.cloneProgress': {
      args: z.tuple([z.string().max(64)]),
      run: (cloneId: string) => hostFolders.cloneProgress(cloneId),
    },
    'folders.cancelClone': {
      args: z.tuple([z.string().max(64)]),
      run: (cloneId: string) => hostFolders.cancelClone(cloneId),
    },
    'projects.inspect': { args: z.tuple([z.string().max(4096)]), run: (dir: string) => workspace.inspectFolder(dir) },
    'projects.addFolder': {
      // An older app may send the repositories picked inside the folder; they are no longer added with it.
      args: z.tuple([z.string().max(4096), z.array(z.string().max(4096)).max(500).optional()]),
      run: (dir: string) => workspace.addProjectFromFolder(dir),
    },
    'repos.list': { args: z.tuple([id]), run: (projectId: string) => workspace.listRepositories(projectId) },
    'repos.add': {
      args: z.tuple([id, z.string().max(4096)]),
      run: async (projectId: string, dir: string) => {
        const repo = await workspace.connectRepository(projectId, dir)
        ruleFiles?.sync()
        return repo
      },
    },
    'repos.pick': {
      args: z.tuple([z.enum(['project', 'repository']).optional()]),
      run: async (purpose?: 'project' | 'repository') => {
        return host.native('pickDirectory', purpose ?? 'project')
      },
    },
    'workspaces.list': { args: z.tuple([]), run: () => workspace.listWorktrees() },
    'workspaces.rename': {
      args: z.tuple([id, z.string().trim().min(1).max(200), z.string().max(200)]),
      run: (workspaceId: string, name: string, before: string) =>
        workspace.renameWorktreeWorkspace(workspaceId, name, before),
    },
    'workspaces.remove': {
      args: z.tuple([id]),
      run: async (workspaceId: string) => {
        const context = `worktree:${workspaceId}`
        const covers = workspace.listBindings(context).map((binding) => binding.cwd)
        await lock.runMany([`remove-workspace:${workspaceId}`, ...covers.map((cwd) => `checkout:${cwd}`)], () =>
          terminals.withTaskRemoval([context], async () => {
            await terminals.stopForRemoval(context)
            terminals.closeTask(context, { keepHistory: true })
            await workspace.removeUnusedWorkspace(workspaceId)
            terminals.closeTask(context)
          }),
        )
      },
    },
    'tasks.list': {
      args: z.union([z.tuple([]), z.tuple([threadListOptions])]),
      run: (options?: ThreadListOptions) => threadSummaries((tasks) => listedThreads(tasks, options)),
    },
    'tasks.overview': {
      args: z.union([z.tuple([]), z.tuple([z.string().max(100)])]),
      run: async (known?: string) => {
        const [projects, tasks] = await Promise.all([
          workspace.listProjectsWithReach().then((list) => projectRepositories.label(list)),
          threadSummaries((all) => listedThreads(all)),
        ])
        const lists = { projects, tasks, agents: agents.all().filter(inOverview) }
        // When each thread was read says nothing about it.
        const text = JSON.stringify(lists, (name, value: unknown) => (name === 'snapshotAt' ? undefined : value))
        const key = createHash('sha256').update(text).digest('base64url')
        return key === known ? { key } : { key, lists }
      },
    },
    'tasks.olderDone': {
      args: z.tuple([doneCursorSchema, z.number().int().min(0).max(50)]),
      run: async (cursor: DoneCursor, limit: number) => {
        let remaining = 0
        const tasks = await threadSummaries((all) => {
          const older = olderDoneThreads(all, cursor, limit)
          remaining = older.remaining
          return older.page
        })
        return { tasks: tasks.sort(doneOrder), remaining }
      },
    },
    'tasks.deleted': {
      args: z.tuple([id]),
      run: (taskId: string) => workspace.deletedThread(taskId),
    },
    'tasks.donePage': {
      args: z.tuple([doneCursorSchema.nullable(), z.number().int().min(0).max(50), doneFilterSchema]),
      run: async (cursor: DoneCursor | null, limit: number, filter: DoneFilter) => {
        const names = new Map(workspace.listProjects().map((project) => [project.id, project.name]))
        const listed = doneThreadsIn(workspace.listPlaces(), filter, (projectId) => names.get(projectId))
        const { page, remaining } = olderDoneThreads(listed, cursor, limit)
        const ids = page.map((task) => task.id)
        // One that reopened since the page was picked is no longer among the finished ones.
        const tasks = ids.length
          ? await threadSummaries(
              (all) => all.filter(isDoneThread),
              () => workspace.tasksById(ids),
            )
          : []
        return { tasks: tasks.sort(doneOrder), remaining }
      },
    },
    'tasks.archived': {
      args: z.union([
        z.tuple([archivedCursorSchema.nullable(), z.number().int().min(0).max(50)]),
        z.tuple([archivedCursorSchema.nullable(), z.number().int().min(0).max(50), z.string().max(200)]),
      ]),
      run: async (cursor: ArchivedCursor | null, limit: number, query = '') => {
        let remaining = 0
        const tasks = await threadSummaries((all) => {
          const read = archivedThreadsPage(all, cursor, limit, query)
          remaining = read.remaining
          return read.page
        })
        return { tasks: tasks.sort(archivedOrder), remaining }
      },
    },
    'tasks.workspaceOptions': {
      args: z.tuple([id]),
      run: async (projectId: string) => {
        const prefs = projectPreferences(projectId)
        const { error } = projectConfiguration(projectId)
        return {
          defaultCheckoutMode: prefs.defaultCheckoutMode,
          branchPrefix: prefs.worktreeBranchPrefix,
          branchNaming: prefs.worktreeBranchNaming,
          branchInstructions: prefs.worktreeBranchInstructions,
          branchTypes: parseBranchTypes(prefs.worktreeBranchTypes),
          configError: error,
          worktreeUnavailable: await workspace.worktreeUnavailable(projectId),
          // Threads whose changes are still uncommitted in the project's own checkout, finished or not.
          uncommittedThreads: [
            ...new Set(
              (
                await Promise.all(
                  workspace
                    .listRepositories(projectId)
                    .map((repo) => reviews.uncommittedThreads(repo.root).catch(() => new Set<string>())),
                )
              ).flatMap((owners) => [...owners]),
            ),
          ].slice(0, 100),
        }
      },
    },
    'tasks.agentDefaults': {
      args: z.tuple([id, agentSettings.shape.provider]),
      run: async (projectId: string, provider: AgentSettings['provider']) => {
        const initial = projectConfiguration(projectId)
        let catalog: ReturnType<typeof agents.catalog> | undefined
        const discover = () => (catalog ??= agents.catalog())
        const result = await projectAgentDefaults(initial, provider, discover)
        const current = projectConfiguration(projectId)
        const identity = (value: typeof initial) => JSON.stringify([value.config.agent, value.source, value.error])
        return identity(initial) === identity(current) ? result : projectAgentDefaults(current, provider, discover)
      },
    },
    'tasks.plan': {
      args: z.tuple([
        id,
        z.string().max(200),
        z.array(id).max(50),
        branchChoice.optional(),
        z
          .object({
            branchPrefix: z.string().max(120).refine(validBranchPrefix),
            strategy: z.enum(['fixed', 'semantic', 'custom']),
          })
          .optional(),
      ]),
      run: (
        projectId: string,
        title: string,
        repoIds: string[],
        choice?: BranchChoice,
        naming?: { branchPrefix: string; strategy: BranchNamingIntent['strategy'] },
      ) => {
        const prefs = projectPreferences(projectId)
        return workspace.planWorktrees(
          projectId,
          title,
          repoIds,
          naming?.branchPrefix ?? prefs.worktreeBranchPrefix,
          choice,
        )
      },
    },
    'tasks.generateBranch': {
      args: z.tuple([id, z.string().max(200), namingIntent, z.string().uuid().optional(), workModel.optional()]),
      run: async (
        projectId: string,
        title: string,
        intent: BranchNamingIntent,
        requestId?: string,
        thread?: WorkModel,
      ) => {
        if (pendingNames.size >= 16) throw new Error('Branch naming is busy. Try again shortly.')
        if (requestId && pendingNames.has(requestId)) throw new Error('Branch naming request is already running')
        const key = requestId ?? crypto.randomUUID()
        const controller = new AbortController()
        pendingNames.set(key, controller)
        try {
          const reason = await workspace.worktreeUnavailable(projectId)
          if (reason) throw new Error(reason)
          return await generate(projectId, title, intent, { signal: controller.signal, thread })
        } finally {
          pendingNames.delete(key)
        }
      },
    },
    'tasks.cancelBranch': {
      args: z.tuple([z.string().uuid()]),
      run: (requestId: string) => {
        pendingNames.get(requestId)?.abort()
      },
    },
    'tasks.create': {
      args: z.tuple([
        z.object({
          requestId: z.string().min(1).max(160).optional(),
          branchPrefix: z.string().max(120).refine(validBranchPrefix).optional(),
          branchNaming: namingIntent.optional(),
          branchChoice: branchChoice.optional(),
          baseBranch: z.string().min(1).max(250).refine(validBranchName).optional(),
          checkout: z
            .object({
              repoId: id,
              branch: z.string().min(1).max(160).refine(validBranchName),
              fetchRef: z
                .string()
                .regex(/^refs\/(pull\/\d+\/head|merge-requests\/\d+\/head)$/)
                .optional(),
            })
            .optional(),
          projectId: id,
          title: z.string().max(200),
          mode: z.enum(['current', 'worktree']),
          workspaceId: id.optional(),
          /** The model and login the thread will run on, for naming its branch. */
          threadModel: workModel.optional(),
        }),
        planSchema.optional(),
      ]),
      run: (
        { threadModel, ...input }: Parameters<Workspace['createTask']>[0],
        plan?: Parameters<Workspace['createTask']>[1],
      ) => {
        const prefs = projectPreferences(input.projectId)
        const intent = input.branchNaming ?? {
          strategy: prefs.worktreeBranchNaming,
          instructions: prefs.worktreeBranchInstructions,
          prompt: input.title,
        }
        return workspace.createTask(
          {
            ...input,
            branchPrefix: input.mode === 'worktree' ? (input.branchPrefix ?? prefs.worktreeBranchPrefix) : undefined,
          },
          plan,
          intent.strategy === 'fixed' || input.checkout
            ? undefined
            : async () => {
                const reason = await workspace.worktreeUnavailable(input.projectId)
                if (reason) throw new Error(reason)
                return generate(input.projectId, input.title, intent, {
                  thread: threadModel,
                  prefix: input.branchPrefix,
                })
              },
          true,
        )
      },
    },
    'tasks.generateTitle': {
      args: z.tuple([id, agentSettings, z.boolean().optional()]),
      run: (t: string, settings: AgentSettings, force?: boolean) => {
        if (!threadTitles) throw new Error('Title generation is unavailable')
        return threadTitles.generate(t, settings, force)
      },
    },
    'tasks.suggestTitle': {
      args: z.tuple([id, agentSettings]),
      run: (t: string, settings: AgentSettings) => {
        if (!threadTitles) throw new Error('Title generation is unavailable')
        return threadTitles.suggest(t, settings)
      },
    },
    'tasks.rename': {
      args: z.tuple([id, z.string().max(200)]),
      run: (t: string, title: string) => {
        return threadTitles ? threadTitles.rename(t, title) : workspace.renameTask(t, title)
      },
    },
    'tasks.reorder': {
      args: z.tuple([z.array(z.tuple([id, z.number().int().min(0).max(1_000_000)])).max(5000)]),
      run: (places: [string, number][]) => workspace.reorderTasks(places),
    },
    'tasks.group': {
      args: z.tuple([z.array(z.tuple([id, projectGroupSchema.nullable()])).max(5000)]),
      run: (groups: [string, ProjectGroup | null][]) => workspace.groupTasks(groups),
    },
    'tasks.pin': {
      args: z.tuple([id, z.boolean()]),
      run: (t: string, pinned: boolean) => workspace.setPinned(t, pinned),
    },
    'tasks.done': {
      args: z.tuple([id, z.boolean(), z.boolean().optional(), z.boolean().optional()]),
      run: (t: string, done: boolean, stopTurn = false, byAgent = false) => {
        // Undo on the card of a thread that marks itself done after its turn keeps it open instead.
        if (!done) threads?.cancelDone(t)
        return setDone(t, done, stopTurn, byAgent)
      },
    },
    'tasks.doneImpact': { args: z.tuple([id]), run: doneImpact },
    'tasks.archive': {
      args: z.union([z.tuple([id, z.boolean()]), z.tuple([id, z.boolean(), archivedBySchema])]),
      run: (t: string, archived: boolean, by?: ArchivedBy) => {
        // Undo on the card of a thread that archives itself after its turn keeps it open instead.
        if (!archived) threads?.cancelDone(t)
        return setArchived(t, archived, by)
      },
    },
    'tasks.archivePausing': { args: z.tuple([id]), run: archivePausing },
    'tasks.undoArchive': { args: z.tuple([id]), run: undoArchive },
    'tasks.delete': {
      args: z.tuple([
        id,
        z.boolean(),
        z
          .object({ backgroundIds: z.array(z.string().uuid()).max(2000), forgetUnknown: z.boolean().optional() })
          .optional(),
        z.enum(['trash', 'keep']).optional(),
      ]),
      run: (taskId: string, removeWorktrees: boolean, review?: TaskRemovalReview, folder?: FolderChoice) =>
        deleteThread(taskId, removeWorktrees, review, false, undefined, folder),
    },
    'tasks.folderImpact': { args: z.tuple([id]), run: (taskId: string) => workspace.ownProjectFolder(taskId) },
    'trash.folders': { args: z.tuple([]), run: () => workspace.trash.folders() },
    'trash.restoreFolder': {
      args: z.tuple([z.string().uuid()]),
      run: (stepId: string) => workspace.trash.restoreFolder(stepId),
    },
    'chats.chosen': {
      args: z.tuple([
        id,
        z
          .array(z.object({ id, name: z.string().min(1).max(200) }))
          .min(2)
          .max(50),
      ]),
      run: (taskId: string, repositories: { id: string; name: string }[]) => {
        if (!isConversation(workspace.getTask(taskId))) throw new Error('That is not a project.')
        agents.recordProjectChosen(taskId, repositories)
      },
    },
    'chats.useOne': {
      args: z.tuple([id]),
      run: async (taskId: string) => {
        if (!isConversation(workspace.getTask(taskId))) throw new Error('That is not a project.')
        // The project leads what it started, so from its first thread on it stays.
        if (hasStartedThreads(taskId, workspace.listTasks()))
          throw new Error('This project already started a thread, so it stays.')
        const session = agents.list(taskId).find((entry) => !entry.parentId)
        const first = session && agents.eventsOfKinds(session.id, ['user'])[0]
        if (first?.kind !== 'user') throw new Error('This project has no message to go on with.')
        await deleteThread(taskId, false)
        return { text: sentMessage(first.text), attachments: first.attachments ?? [] }
      },
    },
    'projects.reveal': {
      args: z.tuple([id]),
      run: (projectId: string) => {
        // Only folders Ramu already knows about can be revealed.
        const project = workspace.listProjects().find((p) => p.id === projectId)
        const target = project && workspace.projectFolder(project)
        if (!target) throw new Error('This repository has no folder')
        return host.native('reveal', target)
      },
    },
    'projects.actions': {
      args: z.tuple([id]),
      run: (projectId: string) => projectActions.list(projectId),
    },
    'projects.actionSettings': {
      args: z.tuple([id]),
      run: (projectId: string) => projectActions.settings(projectId),
    },
    'projects.setActionVisibility': {
      args: z.tuple([id, z.string().min(1).max(64), z.boolean()]),
      run: (projectId: string, actionId: string, hidden: boolean) =>
        projectActions.visibility(projectId, actionId, hidden),
    },
    'projects.resetActionOrder': {
      args: z.tuple([id]),
      run: (projectId: string) => projectActions.resetOrder(projectId),
    },
    'projects.reorderActions': {
      args: z.tuple([id, z.array(z.string().min(1).max(64)).max(60)]),
      run: (projectId: string, actionIds: string[]) => projectActions.reorder(projectId, actionIds),
    },
    'projects.setActions': {
      args: z.tuple([
        id,
        z.array(projectActionSchema.extend({ source: z.enum(['ramu.json', '.ramu/config.json']).optional() })).max(60),
      ]),
      run: (projectId: string, actions: ProjectAction[]) => projectActions.save(projectId, actions),
    },
    'projects.icons': {
      args: z.tuple([]),
      run: async () =>
        Object.fromEntries(
          await Promise.all(
            workspace.listProjects().map(async (project) => [project.id, await projectIcons.info(project.id)] as const),
          ),
        ),
    },
    'projects.icon': { args: z.tuple([id]), run: (p: string) => projectIcons.image(knownProject(p)) },
    'projects.iconCandidates': { args: z.tuple([id]), run: (p: string) => projectIcons.candidates(knownProject(p)) },
    'projects.setIcon': {
      args: z.tuple([id, iconChoice]),
      run: (p: string, choice: ProjectIconChoice) => projectIcons.set(knownProject(p), choice),
    },
    'projects.reorder': {
      args: z.tuple([z.array(id).max(500)]),
      run: (ids: string[]) => workspace.reorderProjects(ids),
    },
    'projects.finishedWork': {
      args: z.tuple([id]),
      run: (p: string) => projectFinishedWork(workspace, knownProject(p)),
    },
    'projects.setFinishedWork': {
      args: z.tuple([id, z.enum(['pull-request', 'branch'])]),
      run: (p: string, choice: FinishedWork) => {
        setProjectFinishedWork(workspace, knownProject(p), choice)
        return projectFinishedWork(workspace, p)
      },
    },
    'projects.setRouting': {
      args: z.tuple([id, z.array(z.string().max(80)).max(16), z.string().max(1000)]),
      run: (p: string, aliases: string[], description: string) => workspace.setProjectRouting(p, aliases, description),
    },
    'projects.rename': {
      args: z.tuple([
        id,
        z.string().max(200),
        z.object({ folder: z.boolean().optional(), folderName: z.string().max(200).optional() }).optional(),
      ]),
      run: (p: string, name: string, options?: RenameRepositoryOptions) => renames.rename(p, name, options),
    },
    'projects.folderRename': {
      args: z.tuple([id, z.string().max(200)]),
      run: (p: string, name: string) => renames.plan(p, name),
    },
    'projects.remove': {
      args: z.tuple([id, z.object({ deleteThreads: z.literal(true) }).optional()]),
      run: async (p: string, options?: { deleteThreads: true }) => {
        const roots = workspace.listRepositories(p).map((repo) => repo.root)
        // The person confirmed the whole project, archived threads included, so every command each thread has is
        // approved. Files stay: worktrees and branches are kept, as removing a project keeps its folders.
        if (options?.deleteThreads)
          for (const task of workspace.listTasks(p))
            await deleteThread(task.id, false, {
              backgroundIds: terminals.listBackground(task.id).map((command) => command.id),
              forgetUnknown: true,
            })
        workspace.removeProject(p)
        projectIcons.forget(p)
        rules?.removeForProject(p)
        ruleFiles?.sync(roots)
        learning?.removeProject(p)
        watchers.projectConfigs.retain(workspace.listProjects().map((project) => project.id))
      },
    },
    'repos.removalReview': { args: z.tuple([id]), run: (r: string) => repositories.review(r) },
    'repos.remove': {
      args: z.tuple([id, z.object({ detach: z.array(id).max(5000) }).optional()]),
      run: async (r: string, options?: { detach: string[] }) => {
        const { root } = workspace.getRepository(r)
        await repositories.remove(r, options?.detach)
        ruleFiles?.sync([root])
      },
    },
    'tasks.setup': {
      args: z.tuple([id]),
      run: async (taskId: string) => {
        const roots = workspace.listBindings(taskId).map((b) => workspace.getRepository(b.repoId).root)
        // Worktree creation touches shared refs, so lock on each repository root.
        return lock.runMany(
          roots.map((root) => `repo:${root}`),
          () => workspace.setupTask(taskId),
        )
      },
    },
    'chats.touched': {
      args: z.tuple([id]),
      run: async (chatId: string): Promise<TouchedProjects> => {
        const threads: TouchedProjects['threads'] = []
        const gone: TouchedProjects['gone'] = []
        for (const taskId of workspace.startedThreadIds(chatId)) {
          // A thread deleted since it started has no row; it is simply not listed.
          let title: string
          try {
            title = workspace.getTask(taskId).title
          } catch {
            continue
          }
          const present = await workspace.checkoutsOnDisk(taskId)
          if (!present.length) {
            gone.push({ taskId, title })
            continue
          }
          threads.push({
            taskId,
            checkouts: await Promise.all(
              present.map(async (binding) => ({
                repoId: binding.repoId,
                repoName: binding.repoName,
                branch:
                  binding.mode === 'worktree'
                    ? binding.taskBranch
                    : binding.folderOnly
                      ? null
                      : await currentBranch(binding.cwd).catch(() => null),
              })),
            ),
          })
        }
        return { threads, gone, remote: ctx.remoteThreads?.touchedBy(chatId) ?? [] }
      },
    },
    'tasks.folder': {
      args: z.tuple([id]),
      run: (taskId: string) => workspace.ownFolder(taskId),
    },
    'tasks.bindings': {
      args: z.tuple([id]),
      run: async (taskId: string) => {
        // Opening a finished thread must not bring back the empty folder it gave up.
        const bindings = workspace.explorerBindings(taskId)
        for (const b of bindings) if (b.setupState === 'ready') watchers.ensure(b.cwd, taskId)
        // A current-checkout thread has no branch of its own; the one checked out is where its work lands.
        return Promise.all(
          bindings.map(async (b) =>
            b.mode === 'current' && !b.folderOnly ? { ...b, checkedOut: await currentBranch(b.cwd) } : b,
          ),
        )
      },
    },
  }
}
