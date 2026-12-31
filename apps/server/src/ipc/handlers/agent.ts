import { isWorkspaceContext } from '@ramu/shared/resources'
import { assertAdminister } from '../administer'
import { MAX_WORK_ROWS } from '@ramu/shared/chat/earlierWork'
import type { PageRequest } from '@ramu/shared/transcriptPage'
import { changesOf, pageOf, tailOf } from '../../agent/transcriptQueries'
import { toolPictureOf, toolTextOf, type ToolPicture } from '@ramu/shared/chat/toolPictures'
import { readFile, rm, stat } from 'node:fs/promises'
import { z } from 'zod'
import { threadSources } from '@ramu/shared/chat/threadSources'
import { FILES_THREADS } from '@ramu/shared/chat/workContents'
import type { AgentSettings, FileContext, PermissionScope, SecretAnswer, SecretInput } from '@ramu/shared/types'
import type { SecretReference } from '@ramu/shared/secrets'
import { ENVIRONMENT_KEY_PATTERN, reservedEnvironmentKey } from '@ramu/shared/providers/environment'
import type { ModelViewerLabels } from '@ramu/shared/interactive'
import { INLINE_UI_LIMITS, type InlineUiActionEvent } from '@ramu/shared/chat/inlineUi'
import { MAX_VIDEO_BYTES, attachmentLimit } from '../../attachments'
import { ATTACHMENT_STREAM_PATH } from '../../attachmentStream'
import { modelViewerHtml } from '../../interactive/modelViewer'
import { chooseDuplicate, DUPLICATE_CHOICE_KEY, type DuplicateChoices } from '../../connectors/mcp/duplicates'
import { cursorArg, limitArg } from '../../paging'
import { PROVIDER_MANAGED_KEY, type ProviderManaged } from '../../agent/projectSetup'
import { buildSetupSnapshot, providerManagedServers } from '../../agent/effectiveSetup'
import {
  accountEnvironment,
  sharedSessionServers,
  sharedSessionSkills,
  SKILL_SHARING_KEY,
  type SkillSharing,
} from '../../agent/projectSetup'
import {
  bulkModelChoiceFromSettings,
  classifyBulkConfigureError,
  mergeBulkModelChoice,
  sameBulkModelChoice,
  validateBulkAccountOnConfig,
  type BulkModelChangeResult,
  type BulkModelItemRequest,
  type BulkModelItemResult,
} from '@ramu/shared/chat/bulkModelChange'
import { lockCheckouts, lockSession } from '../helpers'
import { agentSettings, attachmentIds, bulkModelChoice, fileContext, id, modelViewerLabels, text } from '../schemas'
import type { RegisterHandlers } from '../types'
import { WRITING_STATES } from '../../agent/constants'

const pageRequest = z
  .object({
    held: z
      .object({ cursor: z.number().int().min(0), mark: z.string().max(200), from: z.number().int().min(0) })
      .strict()
      .optional(),
    before: z.enum(['page', 'wide']).optional(),
  })
  .strict()
  .refine(({ held, before }) => !before || !!held, 'Name the rows to read before.')

/** Chat sessions: sending prompts, interrupting, answering questions and permissions, and attachments. */
/** An archived thread takes no new messages; it is unarchived first, which is what both apps offer instead. */
function assertOpen(workspace: { getTask(id: string): { status: string } }, taskId: string) {
  if (workspace.getTask(taskId).status === 'archived')
    throw new Error('This thread is archived. Unarchive it to continue.')
}

/**
 * Who a new thread's first message comes from when another thread or someone in a chat app started it, so the thread
 * shows it as their message rather than as the person's. A message so marked never sets a goal.
 */
const startedBy = z
  .discriminatedUnion('kind', [
    z
      .object({
        kind: z.literal('thread-message'),
        taskId: z.string().min(1).max(100).optional(),
        title: z.string().max(300),
        host: z.string().max(100).optional(),
        detail: z.string().max(20_000).optional(),
        hops: z.number().int().min(0).max(1000).optional(),
        reply: z.literal(true).optional(),
      })
      .strict(),
    z
      .object({
        kind: z.literal('channel-message'),
        channel: z.string().max(100),
        sender: z.string().max(300),
        conversation: z.string().max(300).optional(),
        detail: z.string().max(20_000),
        quote: z
          .object({
            sender: z.string().max(300),
            ramu: z.literal(true).optional(),
            text: z.string().max(2000),
            files: z
              .array(z.enum(['image', 'file', 'audio', 'voice', 'video', 'sticker']))
              .max(100)
              .optional(),
          })
          .strict()
          .optional(),
        personId: z.string().max(100).optional(),
        owner: z.literal(true).optional(),
      })
      .strict(),
    z
      .object({
        kind: z.literal('ramu'),
        title: z.string().max(300),
        values: z.record(z.string(), z.string().max(300)).optional(),
        detail: z.string().max(20_000).optional(),
      })
      .strict(),
  ])
  .optional()

const toolReference = z.object({
  sessionId: id,
  seq: z.number().int().min(1),
  index: z.number().int().min(0).max(1000),
  toolUseId: z.string().min(1).max(500),
})

export const registerAgentHandlers: RegisterHandlers = (ctx) => {
  const {
    host,
    workspace,
    agents,
    attachmentStore,
    withContext,
    rules,
    getMcpConnector,
    threadChatApp,
    environment,
    submittedRequests,
  } = ctx
  // Just that one event, read as a thread's are, so a reference reaches nothing a reader of the thread could not.
  /** Secrets also kept as environment variables of new threads, replacing any of the same name. */
  const keepVariables = async (kept: { key: string; value: string }[]) => {
    if (!kept.length) return
    // Like API keys, kept variables are entered only on the host running Ramu.
    assertAdminister(host)
    const status = environment.status(true)
    if (status.state === 'unavailable') throw new Error('The host credential store is locked. Unlock it and try again.')
    const current = status.values ?? {}
    await environment.save({
      ...current,
      global: [...(current.global ?? []).filter((entry) => !kept.some((keep) => keep.key === entry.key)), ...kept],
    })
  }
  const submit = async (
    s: string,
    t: string,
    mode: 'queue' | 'steer',
    attachmentIds?: string[],
    context?: FileContext[],
    messageId?: string,
  ): Promise<void> => {
    const taskId = agents.get(s).taskId
    assertOpen(workspace, taskId)
    workspace.setDone(taskId, false)
    t = await withContext(workspace, taskId, t, context)
    return lockSession(ctx, s, async () => {
      workspace.getTask(taskId)
      ctx.terminals?.assertTaskAvailable(taskId)
      // How the message reached the thread stays on the server; the API answers nothing.
      await agents.submit(
        s,
        t,
        mode,
        attachmentStore.resolve(attachmentIds),
        undefined,
        true,
        undefined,
        false,
        messageId,
      )
    })
  }
  const start = async (
    taskId: string,
    prompt: string,
    settings?: AgentSettings,
    attachmentIds?: string[],
    context?: FileContext[],
    from?: z.infer<typeof startedBy>,
    messageId?: string,
  ) => {
    if (isWorkspaceContext(taskId)) throw new Error('Start a thread to run the agent.')
    assertOpen(workspace, taskId)
    if (settings) await agents.validateSettings(settings)
    prompt = await withContext(workspace, taskId, prompt, context)
    // A parked thread starts with its own brief and settings, the person's message after them.
    const parked = ctx.threads?.startParked(taskId, prompt, attachmentIds)
    if (parked) return parked
    const scope = workspace.agentScope(taskId)
    return lockCheckouts(ctx, scope.covers, () => {
      workspace.getTask(taskId)
      ctx.terminals?.assertTaskAvailable(taskId)
      return agents.startReviewed(
        taskId,
        scope,
        prompt,
        settings,
        attachmentStore.resolve(attachmentIds),
        from,
        messageId,
      )
    })
  }
  const toolEvent = ({ sessionId, seq }: ToolPicture) =>
    agents.changes(sessionId, 0, 0, 1, undefined, true, seq - 1).events.find((row) => row.seq === seq)?.event
  return {
    'agent.all': { args: z.tuple([]), run: () => agents.all() },
    'agent.list': { args: z.tuple([id]), run: (taskId: string) => agents.list(taskId) },
    // What a thread drew on: the connectors' servers and the skills its agents used, for the thread's summary.
    'agent.sources': {
      args: z.tuple([id]),
      run: (taskId: string) => {
        const used = agents.toolsUsed(taskId)
        return threadSources(used.names, used.skillInputs)
      },
    },
    'agent.files': {
      args: z.tuple([z.array(id).max(FILES_THREADS)]),
      run: (taskIds: string[]) => agents.readPooled({ kind: 'files', taskIds }),
    },
    // The calls behind them, for the Sources tab; what one returned is read when it is opened.
    'agent.sourceCalls': { args: z.tuple([id]), run: (taskId: string) => agents.sourceCalls(taskId) },
    'agent.sourceDetail': {
      args: z.tuple([id, z.string().min(1).max(500)]),
      run: (sessionId: string, toolUseId: string) => agents.sourceDetail(sessionId, toolUseId),
    },
    'agent.counts': { args: z.tuple([]), run: () => agents.counts() },
    'agent.get': { args: z.tuple([id]), run: (sessionId: string) => agents.get(sessionId) },
    'agent.goal': { args: z.tuple([id]), run: (s: string) => agents.getGoal(s) },
    'agent.goal.control': {
      args: z.tuple([id, z.enum(['pause', 'resume', 'clear'])]),
      run: (s: string, action: 'pause' | 'resume' | 'clear') => {
        // Resuming is the person continuing the thread, so a done thread reopens.
        const { taskId } = agents.get(s)
        if (action === 'resume') workspace.setDone(taskId, false)
        // Clearing a goal says nothing about the thread being done: without this, whatever the goal held back (a merged
        // pull request, a done parent) would close the thread on the next look.
        if (action === 'clear' && !workspace.getTask(taskId).doneAt) ctx.threads?.keepOpen(taskId)
        return agents.controlGoal(s, action)
      },
    },
    // Released apps still send these two, from when Ramu ran goal checks itself: accepted, and nothing changes.
    'agent.goal.verify': {
      args: z.tuple([id, z.string().max(2000).nullable()]),
      run: (s: string) => agents.getGoal(s)!,
    },
    'agent.goal.quick': {
      args: z.tuple([id, z.boolean()]),
      run: (s: string) => agents.getGoal(s)!,
    },
    // The person raises or lowers how many automatic turns this one goal may take, without changing Settings.
    'agent.goal.limit': {
      args: z.tuple([id, z.union([z.number().int().min(1).max(1000), z.null(), z.literal('default')])]),
      run: (s: string, limit: number | null | 'default') => agents.setGoalTurnLimit(s, limit),
    },
    'agent.changes': {
      args: z.tuple([
        id,
        z.number().int().min(0),
        z.number().int().min(0),
        z.boolean().optional(),
        z.number().int().min(0).optional(),
        z.literal('later').optional(),
      ]),
      run: async (
        sessionId: string,
        cursor: number,
        knownLastSeq: number,
        paged?: boolean,
        snapshotAfter?: number,
        pictures?: 'later',
      ) => {
        const { read, revision } = await agents.readAside({
          kind: 'changes',
          sessionId,
          cursor,
          knownLastSeq,
          paged: paged === true,
          snapshotAfter,
          later: !!pictures,
        })
        return changesOf(read, revision)
      },
    },
    'agent.page': {
      args: z.tuple([id, pageRequest]),
      run: async (sessionId: string, request: PageRequest) => {
        const { read, revision } = await agents.readAside({ kind: 'page', sessionId, request, later: true })
        return pageOf(read, revision)
      },
    },
    'agent.newest': {
      args: z.tuple([id]),
      run: (sessionId: string) => agents.newestRows(sessionId),
    },
    'agent.work': {
      args: z
        .tuple([id, z.number().int().min(1), z.number().int().min(1)])
        .refine(([, from, to]) => to >= from && to - from < MAX_WORK_ROWS, 'Ask for fewer steps at a time.'),
      run: async (sessionId: string, from: number, to: number) =>
        (await agents.readAside({ kind: 'work', sessionId, from, to, later: true })).read.events,
    },
    'agent.picture': {
      args: z.tuple([toolReference]),
      run: (picture: ToolPicture) => toolPictureOf(toolEvent(picture), picture),
    },
    'agent.toolText': {
      args: z.tuple([toolReference]),
      run: (reference: ToolPicture) => toolTextOf(toolEvent(reference), reference),
    },
    'agent.commandOutput': {
      args: z.tuple([id, z.string().min(1).max(64)]),
      run: (sessionId: string, commandId: string) => agents.commandOutput(sessionId, commandId),
    },
    'agent.tail': {
      args: z.tuple([id, z.literal('later').optional()]),
      run: async (sessionId: string, pictures?: 'later') =>
        tailOf((await agents.readAside({ kind: 'tail', sessionId, later: !!pictures })).read),
    },
    'agent.events': {
      args: z.tuple([id]),
      run: async (sessionId: string) =>
        (await agents.readAside({ kind: 'events', sessionId })).read.events.map((row) => row.event),
    },
    'agent.searchMessages': {
      args: z.tuple([z.string().max(200)]),
      run: (query: string) => agents.searchMessages(query),
    },
    'agent.searchMessagesPage': {
      args: z.tuple([z.string().max(200), cursorArg, limitArg]),
      run: (query: string, cursor: string | null, limit: number) => agents.searchMessagesPage(query, cursor, limit),
    },
    'agent.mcpStatus': { args: z.tuple([id]), run: (s: string) => agents.mcpStatus(s) },
    /** What this thread has from Ramu's agent setup, from the resolvers a launch uses. Names and states only. */
    'agent.setup': {
      args: z.tuple([id]),
      run: async (sessionId: string) => {
        const session = agents.get(sessionId)
        let projectId: string | null = null
        try {
          projectId = workspace.getTask(session.taskId).projectId
        } catch {
          // A thread outside a project resolves host-wide setup only.
        }
        const accountId = session.settings.accountId ?? 'default'
        const dirs = [...new Set([session.cwd, ...session.additionalDirs, ...session.covers])]
        const env = accountEnvironment(session.provider, accountId)
        let runtimeServers: { name: string; status: string }[] | undefined
        try {
          const status = await agents.mcpStatus(sessionId)
          if (status.live) runtimeServers = status.servers
        } catch {
          // The runtime could not be asked; its servers stay unconfirmed.
        }
        const servers = sharedSessionServers(dirs, session.provider, env, { projectId })
        let own: ReturnType<NonNullable<typeof ctx.mcpDuplicates>> = { duplicates: new Set(), hidden: [] }
        try {
          own = ctx.mcpDuplicates?.(session) ?? own
        } catch {
          // Unreadable agent files show up in Customize; they must not hide the thread's own setup.
        }
        const skills = sharedSessionSkills(
          dirs,
          session.provider,
          env,
          workspace.getAppState<SkillSharing>(SKILL_SHARING_KEY, {}),
          { projectId },
        )
        const connections =
          getMcpConnector?.().sessionConnections(
            session.provider,
            accountId,
            projectId,
            threadChatApp?.(session.taskId) ?? undefined,
          ) ?? []
        if (runtimeServers) {
          const seen = workspace.getAppState<ProviderManaged>(PROVIDER_MANAGED_KEY, {})
          const names = providerManagedServers({
            addedServers: servers.map((server) => server.name),
            connections,
            runtimeServers,
          }).map((server) => server.name)
          if (JSON.stringify(seen[session.provider] ?? []) !== JSON.stringify(names))
            workspace.setAppState(PROVIDER_MANAGED_KEY, { ...seen, [session.provider]: names })
        }
        return buildSetupSnapshot({
          sessionId,
          provider: session.provider,
          accountId,
          projectId,
          startedAt: session.createdAt,
          rules: rules?.list() ?? [],
          addedServers: servers.map((server) => server.name),
          changedSources: [
            ...servers.filter((server) => (server.changedAt ?? 0) > session.createdAt).map((s) => `server:${s.name}`),
            ...skills.filter((skill) => skill.changedAt > session.createdAt).map((s) => `skill:${s.name}`),
          ],
          ...(runtimeServers ? { runtimeServers } : {}),
          sharedSkills: skills.map((skill) => skill.name),
          skillTools: Object.fromEntries(skills.map((skill) => [skill.name, skill.tools])),
          connections,
          ...own,
          now: Date.now(),
        })
      },
    },
    'agent.chooseDuplicate': {
      args: z.tuple([id, id, z.enum(['native', 'both'])]),
      run: (sessionId: string, connectionId: string, use: 'native' | 'both') => {
        agents.get(sessionId)
        workspace.setAppState(
          DUPLICATE_CHOICE_KEY,
          chooseDuplicate(
            workspace.getAppState<DuplicateChoices>(DUPLICATE_CHOICE_KEY, {}),
            sessionId,
            connectionId,
            use,
          ),
        )
      },
    },
    'agent.reloadMcp': { args: z.tuple([id]), run: (s: string) => agents.reloadMcp(s) },
    'agent.reconnectMcp': {
      args: z.tuple([id, z.string().min(1).max(500)]),
      run: (s: string, name: string) => agents.reconnectMcp(s, name),
    },
    'agent.signInMcp': {
      args: z.tuple([id, z.string().min(1).max(500)]),
      run: (s: string, name: string) => agents.signInMcp(s, name),
    },
    'agent.finishMcpSignIn': {
      args: z.tuple([id, z.string().min(1).max(500), z.string().url().max(8192)]),
      run: (s: string, name: string, callbackUrl: string) => agents.finishMcpSignIn(s, name, callbackUrl),
    },
    'agent.scope': { args: z.tuple([id]), run: (taskId: string) => workspace.readScope(taskId) },
    'agent.catalog': { args: z.tuple([z.boolean().optional()]), run: (refresh?: boolean) => agents.catalog(refresh) },
    'agent.configure': {
      args: z.tuple([id, agentSettings, z.enum(['now', 'next']).optional()]),
      run: (s: string, settings: AgentSettings, when?: 'now' | 'next') =>
        lockSession(ctx, s, () => agents.configure(s, settings, when)),
    },
    'agent.configureBulk': {
      args: z.tuple([
        z
          .array(z.object({ taskId: id, choice: bulkModelChoice }).strict())
          .min(1)
          .max(200),
      ]),
      run: async (items: BulkModelItemRequest[]): Promise<BulkModelChangeResult> => {
        if (host.callerIsViewer?.()) throw new Error('This device is view-only on this host.')
        const config = ctx.loadPreferences?.().providerBinaries
        const results: BulkModelItemResult[] = []
        for (const item of items) {
          const { taskId, choice } = item
          let task: { status: string; doneAt?: number | null }
          try {
            task = workspace.getTask(taskId)
          } catch {
            results.push({ taskId, status: 'skipped', reason: 'not-found', message: 'Thread not found.' })
            continue
          }
          if (task.status === 'archived') {
            results.push({ taskId, status: 'skipped', reason: 'archived', message: 'This thread is archived.' })
            continue
          }
          // Done threads stay as they finished, even when an older client still sends them.
          if (task.doneAt) {
            results.push({ taskId, status: 'skipped', reason: 'done', message: 'This thread is done.' })
            continue
          }
          const accountCheck = validateBulkAccountOnConfig(config, choice.provider, choice.accountId)
          if (!accountCheck.ok) {
            results.push({
              taskId,
              status: 'skipped',
              reason: accountCheck.reason,
              message: accountCheck.message,
            })
            continue
          }
          const resolvedChoice = {
            ...choice,
            ...(accountCheck.accountId ? { accountId: accountCheck.accountId } : {}),
          }
          const main = agents
            .list(taskId)
            .filter((session) => !session.parentId)
            .at(-1)
          if (main) {
            try {
              const outcome = await lockSession(ctx, main.id, () => {
                const session = agents.get(main.id)
                const nextSettings = mergeBulkModelChoice(session.settings, resolvedChoice)
                return agents.configureForBulk(main.id, nextSettings)
              })
              if (!outcome.changed) {
                results.push({
                  taskId,
                  status: 'skipped',
                  reason: 'unchanged',
                  message: 'Already using this model and login.',
                })
              } else {
                results.push({
                  taskId,
                  status: 'applied',
                  ...(outcome.deferred ? { deferred: true } : {}),
                  previous: bulkModelChoiceFromSettings(outcome.previous),
                  applied: bulkModelChoiceFromSettings(outcome.applied),
                })
              }
            } catch (error) {
              const classified = classifyBulkConfigureError(error, choice.provider)
              results.push({ taskId, status: 'skipped', reason: classified.reason, message: classified.message })
            }
            continue
          }
          const parked = ctx.threads?.parked(taskId)
          if (parked) {
            try {
              const nextSettings = mergeBulkModelChoice(parked.settings, resolvedChoice)
              const previous = bulkModelChoiceFromSettings(parked.settings)
              const applied = bulkModelChoiceFromSettings(nextSettings)
              if (sameBulkModelChoice(previous, applied)) {
                results.push({
                  taskId,
                  status: 'skipped',
                  reason: 'unchanged',
                  message: 'Already using this model and login.',
                })
              } else {
                await agents.validateSettings(nextSettings)
                ctx.threads!.editParked(taskId, { settings: nextSettings }, true)
                results.push({ taskId, status: 'applied', previous, applied })
              }
            } catch (error) {
              const classified = classifyBulkConfigureError(error, choice.provider)
              results.push({ taskId, status: 'skipped', reason: classified.reason, message: classified.message })
            }
            continue
          }
          results.push({
            taskId,
            status: 'skipped',
            reason: 'no-session',
            message: 'This thread has not started yet.',
          })
        }
        return { results }
      },
    },
    'agent.retryLimitNow': {
      args: z.tuple([id]),
      run: (s: string) => agents.retryLimitNow(s),
    },
    'agent.setAutoResume': {
      args: z.tuple([id, z.boolean().nullable()]),
      run: (s: string, value: boolean | null) => agents.setAutoResume(s, value),
    },
    'attachments.pick': {
      args: z.tuple([]),
      run: async () => {
        const filePaths = (await host.native('pickAttachments')) as string[]
        if (filePaths.length > 10) throw new Error('Attach up to 10 files per message.')
        for (const path of filePaths)
          if ((await stat(path)).size > attachmentLimit(path))
            throw new Error(
              attachmentLimit(path) > 10 * 1024 * 1024
                ? 'A video or 3D model must be no larger than 100 MB.'
                : 'Each attachment must be no larger than 10 MB.',
            )
        const added = []
        for (const path of filePaths) added.push(await attachmentStore.save(path, await readFile(path)))
        return added
      },
    },
    'attachments.add': {
      args: z.tuple([
        z.string().min(1).max(255),
        z
          .string()
          .min(1)
          .max(14_000_000)
          .regex(/^[A-Za-z0-9+/]*={0,2}$/),
      ]),
      run: (name: string, base64: string) => attachmentStore.save(name, Buffer.from(base64, 'base64')),
    },
    // A file too large for one request (a phone's video) arrives in parts: begin, each part in order, then finish.
    'attachments.begin': {
      args: z.tuple([z.string().min(1).max(255), z.number().int().positive().max(MAX_VIDEO_BYTES)]),
      run: (name: string, size: number) => attachmentStore.beginUpload(name, size),
    },
    'attachments.part': {
      args: z.tuple([
        id,
        z.number().int().nonnegative().max(10_000),
        z
          .string()
          .min(1)
          .max(6_000_000)
          .regex(/^[A-Za-z0-9+/]*={0,2}$/),
      ]),
      run: (token: string, index: number, base64: string) =>
        attachmentStore.appendUpload(token, index, Buffer.from(base64, 'base64')),
    },
    'attachments.finish': { args: z.tuple([id]), run: (token: string) => attachmentStore.finishUpload(token) },
    // A single-file address a player streams a video or audio attachment from; the loopback one serves this computer.
    'attachments.stream': {
      args: z.tuple([id]),
      run: (attachmentId: string) => {
        const path = `${ATTACHMENT_STREAM_PATH}${attachmentStore.streamToken(attachmentId)}`
        const port = host.loopbackPort?.()
        return { path, ...(port ? { local: `http://127.0.0.1:${port}${path}` } : {}) }
      },
    },
    // The same kind of address for any file, served only to be saved.
    'attachments.download': {
      args: z.tuple([id]),
      run: (attachmentId: string) => ({
        path: `${ATTACHMENT_STREAM_PATH}${attachmentStore.downloadToken(attachmentId)}`,
      }),
    },
    // The same bytes in parts over the call connection itself, for a phone whose connection is sealed (a URL is not).
    'attachments.chunk': {
      args: z.tuple([id, z.number().int().min(0)]),
      run: (attachmentId: string, offset: number) => attachmentStore.chunk(attachmentId, offset),
    },
    'attachments.status': {
      args: z.tuple([z.array(id).max(10)]),
      run: (ids: string[]) => attachmentStore.status(ids),
    },
    'attachments.text': { args: z.tuple([id]), run: (attachmentId: string) => attachmentStore.text(attachmentId) },
    'attachments.preview': {
      args: z.tuple([id]),
      run: (attachmentId: string) => attachmentStore.preview(attachmentId),
    },
    'attachments.modelViewer': {
      args: z.tuple([id, modelViewerLabels]),
      run: async (attachmentId: string, labels: ModelViewerLabels) =>
        modelViewerHtml(await attachmentStore.model(attachmentId), labels),
    },
    // A message sent under the device's own id is taken once per id: sent again after a lost answer, it neither starts
    // a second agent nor queues a second copy.
    'agent.start': {
      args: z.tuple([
        id,
        z.string().max(1_000_000),
        agentSettings.optional(),
        attachmentIds,
        fileContext,
        startedBy,
        id.optional(),
      ]),
      run: async (
        taskId: string,
        prompt: string,
        settings?: AgentSettings,
        attachmentIds?: string[],
        context?: FileContext[],
        from?: z.infer<typeof startedBy>,
        messageId?: string,
      ) => {
        const run = () => start(taskId, prompt, settings, attachmentIds, context, from, messageId)
        if (!submittedRequests || !messageId) return run()
        let started: Awaited<ReturnType<typeof run>> | undefined
        await submittedRequests.once(taskId, messageId, async () => {
          started = await run()
        })
        // A repeat answers with the session the first one made.
        return started ?? agents.list(taskId).at(-1)!
      },
    },
    'agent.submit': {
      args: z.tuple([
        id,
        z.string().max(1_000_000),
        z.enum(['queue', 'steer']),
        attachmentIds,
        fileContext,
        id.optional(),
      ]),
      run: (
        s: string,
        t: string,
        mode: 'queue' | 'steer',
        attachmentIds?: string[],
        context?: FileContext[],
        messageId?: string,
      ) =>
        submittedRequests && messageId
          ? submittedRequests.once(s, messageId, () => submit(s, t, mode, attachmentIds, context, messageId))
          : submit(s, t, mode, attachmentIds, context, messageId),
    },
    'agent.removeQueued': {
      args: z.tuple([id, id]),
      run: (s: string, messageId: string) => agents.removeQueued(s, messageId),
    },
    'agent.deferQueued': {
      args: z.tuple([id, id]),
      run: (s: string, messageId: string) => agents.deferQueued(s, messageId),
    },
    'agent.holdQueued': {
      args: z.tuple([id, id, z.boolean()]),
      run: (s: string, messageId: string, held: boolean) => agents.holdQueued(s, messageId, held),
    },
    'agent.editQueued': {
      args: z.tuple([id, id, text, attachmentIds]),
      run: (s: string, messageId: string, t: string, files?: string[]) =>
        agents.editQueued(s, messageId, t, files && attachmentStore.resolve(files)),
    },
    'agent.reorderQueued': {
      args: z.tuple([id, z.array(id).max(1000)]),
      run: (s: string, order: string[]) => lockSession(ctx, s, async () => agents.reorderQueued(s, order)),
    },
    'agent.send': {
      args: z.tuple([id, text]),
      run: (s: string, t: string) => {
        assertOpen(workspace, agents.get(s).taskId)
        workspace.setDone(agents.get(s).taskId, false)
        return lockSession(ctx, s, () => agents.send(s, t))
      },
    },
    'agent.resumeQueue': {
      args: z.tuple([id]),
      run: (s: string) => {
        workspace.setDone(agents.get(s).taskId, false)
        return agents.resumeQueue(s)
      },
    },
    'agent.sendQueuedNow': {
      args: z.tuple([id, id, z.boolean().optional()]),
      run: (s: string, messageId: string, interrupt?: boolean) => {
        assertOpen(workspace, agents.get(s).taskId)
        workspace.setDone(agents.get(s).taskId, false)
        return lockSession(ctx, s, () => agents.sendQueuedNow(s, messageId, interrupt))
      },
    },
    'agent.sendAllQueuedNow': {
      args: z.tuple([id, z.array(id).max(1000)]),
      run: (s: string, messageIds: string[]) => {
        assertOpen(workspace, agents.get(s).taskId)
        workspace.setDone(agents.get(s).taskId, false)
        return lockSession(ctx, s, () => agents.sendAllQueuedNow(s, messageIds))
      },
    },
    'agent.steerAllQueued': {
      args: z.tuple([id, z.array(id).max(1000)]),
      run: (s: string, messageIds: string[]) => {
        assertOpen(workspace, agents.get(s).taskId)
        workspace.setDone(agents.get(s).taskId, false)
        return lockSession(ctx, s, () => agents.steerAllQueued(s, messageIds))
      },
    },
    'agent.continuationPrompt': { args: z.tuple([id]), run: (s: string) => agents.continuationPrompt(s) },
    'agent.interrupt': {
      args: z.tuple([id]),
      run: async (s: string) => {
        ctx.pullRequestWatches?.stopForSession(s)
        const session = agents.get(s)
        await agents.interrupt(s)
        // The helpers this turn started stop with it.
        if (!session.parentId) await ctx.threads?.stopHelpers(session.taskId).catch(() => {})
      },
    },
    'agent.stop': {
      args: z.tuple([id]),
      run: async (s: string) => {
        ctx.pullRequestWatches?.stopForSession(s)
        const { taskId, state } = agents.get(s)
        // Closing a resting agent only frees its memory (Stop idle agents, the resources list): the threads it started
        // go on. Stopping one with work going stops what it set going too.
        const working = WRITING_STATES.includes(state) || agents.isRecoveryPending(s) || agents.hasRunningTasks(s)
        const result = await agents.stopAndWait(s)
        // Only its helpers stop with it, as with agent.interrupt: threads it started work on and report to it later.
        if (working) await ctx.threads?.stopHelpers(taskId).catch(() => {})
        return result
      },
    },
    'agent.rewind': {
      args: z.tuple([id, z.number().int().positive()]),
      run: (s: string, userSeq: number) => lockSession(ctx, s, () => agents.rewind(s, userSeq)),
    },
    'agent.context': { args: z.tuple([id]), run: (s: string) => agents.context(s) },
    'agent.holdProvider': {
      args: z.tuple([id, z.enum(['message', 'chat']).nullable()]),
      run: (s: string, scope: 'message' | 'chat' | null) => agents.holdProvider(s, scope),
    },
    'agent.providerHold': { args: z.tuple([id]), run: (s: string) => agents.providerHold(s) },
    'agent.nextRoute': { args: z.tuple([id]), run: (s: string) => agents.nextRoute(s) },
    'agent.startRoute': {
      args: z.tuple([agentSettings]),
      run: async (settings: AgentSettings) => {
        const route = await agents.route(settings)
        return route ? { settings: agents.withStep(settings, route.step), reason: route.reason } : null
      },
    },
    'agent.backgroundTool': {
      args: z.tuple([id, z.string().min(1).max(300)]),
      run: (s: string, toolUseId: string) => agents.backgroundTool(s, toolUseId),
    },
    'agent.stopTask': {
      args: z.tuple([id, z.string().min(1).max(200)]),
      run: (s: string, agentId: string) => agents.stopTask(s, agentId),
    },
    'agent.messageTask': {
      args: z.tuple([id, z.string().min(1).max(200), z.string().min(1).max(100_000)]),
      run: (s: string, agentId: string, text: string) =>
        lockSession(ctx, s, () => agents.messageFromPerson(s, agentId, text)),
    },
    'agent.replyPermission': {
      args: z.tuple([
        id,
        id,
        z.boolean(),
        z.string().max(10_000).nullish(),
        z.enum(['once', 'thread', 'project', 'user', 'destination', 'server']).optional(),
        z.string().max(300).optional(),
      ]),
      run: (s: string, r: string, allow: boolean, message?: string | null, scope?: PermissionScope, pattern?: string) =>
        agents.replyPermission(s, r, allow, message ?? undefined, scope, pattern),
    },
    'agent.forgetPermission': {
      args: z.tuple([id, id, z.enum(['project', 'user', 'destination'])]),
      run: (s: string, r: string, scope: 'project' | 'user' | 'destination') => agents.forgetPermission(s, r, scope),
    },
    // Owner devices only: it names a host folder. A viewer can still approve the location the card shows.
    'agent.createProjectIn': {
      args: z.tuple([id, z.string().min(1).max(300), z.string().min(1).max(4096)]),
      run: async (s: string, r: string, parent: string) => {
        const folder = await ctx.hostFolders.inspect(parent)
        agents.createProjectIn(s, r, folder)
      },
    },
    'agent.replyQuestion': {
      args: z.tuple([id, z.string().min(1).max(300), z.record(z.string().max(10_000), z.string().max(10_000))]),
      run: (s: string, r: string, answers: Record<string, string>) => agents.replyQuestion(s, r, answers),
    },
    'agent.replyElicitation': {
      args: z.tuple([
        id,
        z.string().min(1).max(300),
        z.enum(['accept', 'decline', 'cancel']),
        z.record(z.string().max(10000), z.string().max(10000)),
      ]),
      run: (s: string, r: string, action: 'accept' | 'decline' | 'cancel', answers: Record<string, string>) =>
        agents.replyElicitation(s, r, action, answers),
    },
    'agent.elicitationDraft': {
      args: z.tuple([id, z.string().min(1).max(300), z.record(z.string().max(10000), z.string().max(10000))]),
      run: (s: string, r: string, drafts: Record<string, string>) => agents.saveElicitationDraft(s, r, drafts),
    },
    'agent.questionDraft': {
      args: z.tuple([id, z.string().min(1).max(300), z.record(z.string().max(10000), z.string().max(10000))]),
      run: (s: string, r: string, drafts: Record<string, string>) => agents.saveQuestionDraft(s, r, drafts),
    },
    // Owner devices only: a press starts the agent's turn, as sending a message does.
    'agent.inlineUiAction': {
      args: z.tuple([
        id,
        z
          .object({
            name: z.string().min(1).max(100),
            surfaceId: z.string().min(1).max(100),
            sourceComponentId: z.string().min(1).max(100),
            timestamp: z.string().max(40),
            context: z.record(z.string().max(100), z.unknown()),
            userMessage: z.string().max(500).optional(),
            dataModel: z.record(z.string().max(200), z.unknown()).optional(),
          })
          .strict()
          .refine(
            (action) => JSON.stringify(action).length <= INLINE_UI_LIMITS.modelBytes * 2,
            'The card sent too much.',
          ),
      ]),
      run: (s: string, action: InlineUiActionEvent) => {
        assertOpen(workspace, agents.get(s).taskId)
        workspace.setDone(agents.get(s).taskId, false)
        return lockSession(ctx, s, () => agents.inlineUiAction(s, action))
      },
    },
    'agent.dismissQuestion': {
      args: z.tuple([id, z.string().min(1).max(300)]),
      run: (s: string, r: string) => agents.closeQuestion(s, r, 'dismissed'),
    },
    // Owner devices only (absent from the viewer allowlist). Values are never logged or recorded in a thread: the
    // composer puts the returned paths in the message instead.
    'agent.saveSecrets': {
      args: z.tuple([
        id.nullable(),
        z
          .array(
            z.object({
              label: z.string().trim().min(1).max(100),
              secret: z
                .string()
                .max(64 * 1024)
                .refine((value) => value.trim().length > 0, 'Enter the secret.'),
              keepAs: z
                .string()
                .regex(ENVIRONMENT_KEY_PATTERN)
                .refine((name) => !reservedEnvironmentKey(name), 'RAMU_ variables are reserved')
                .optional(),
            }),
          )
          .min(1)
          .max(10),
      ]),
      run: async (taskId: string | null, secrets: SecretInput[]): Promise<SecretReference[]> => {
        if (taskId !== null) assertOpen(workspace, taskId)
        const values = secrets.map((entry) => ({ ...entry, secret: entry.secret.trim() }))
        const files = await agents.writeSecrets(values.map((entry) => entry.secret))
        try {
          await keepVariables(
            values.flatMap((entry) => (entry.keepAs ? [{ key: entry.keepAs, value: entry.secret }] : [])),
          )
        } catch (error) {
          await Promise.all(files.map((file) => rm(file, { force: true })))
          throw error
        }
        return values.map((entry, index) => ({
          label: entry.label,
          file: files[index]!,
          ...(entry.keepAs ? { savedAs: entry.keepAs } : {}),
        }))
      },
    },
    // Owner devices only (absent from the viewer allowlist). The value is never logged or recorded in the thread.
    'agent.answerSecret': {
      args: z.tuple([
        id,
        z.string().min(1).max(300),
        z.discriminatedUnion('type', [
          z.object({
            type: z.literal('save'),
            secret: z
              .string()
              .max(64 * 1024)
              .refine((value) => value.trim().length > 0),
            remember: z.boolean().optional(),
            more: z
              .array(
                z.object({
                  secret: z
                    .string()
                    .max(64 * 1024)
                    .refine((value) => value.trim().length > 0),
                  remember: z.boolean().optional(),
                }),
              )
              .max(9)
              .optional(),
          }),
          z.object({ type: z.literal('decline') }),
        ]),
      ]),
      run: async (s: string, r: string, answer: SecretAnswer) => {
        const request = agents.pendingSecret(s, r)
        if (answer.type === 'decline') return agents.answerSecret(s, r, null)
        const fields = [request, ...(request.more ?? [])]
        const values = [{ secret: answer.secret, remember: answer.remember }, ...(answer.more ?? [])].map((value) => ({
          secret: value.secret.trim(),
          remember: !!value.remember,
        }))
        if (values.length !== fields.length)
          throw new Error(
            fields.length > 1
              ? `This card asks for ${fields.length} values. Update Ramu on this device to answer it.`
              : 'This card asks for one value.',
          )
        const kept = values.flatMap((value, index) => {
          if (!value.remember) return []
          const name = fields[index]!.envName
          if (!name) throw new Error('This request has no environment variable to keep.')
          return [{ key: name, value: value.secret }]
        })
        await keepVariables(kept)
        return agents.answerSecret(
          s,
          r,
          values.map((value, index) => ({
            secret: value.secret,
            ...(value.remember ? { savedAs: fields[index]!.envName! } : {}),
          })),
        )
      },
    },
  }
}
