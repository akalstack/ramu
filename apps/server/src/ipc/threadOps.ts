import { waitedOnThread, waitedThreadState, type WaitedThread } from '@ramu/shared/chat/waitedThreads'
import { toolOutputFiles } from '../agent/toolOutputCap'
import type { ArchivedBy } from '@ramu/shared/archivedThreads'
import { z } from 'zod'
import { isConversation } from '@ramu/shared/chat/conversations'
import { mergeInputSummaries } from '@ramu/shared/chat/inputSummary'
import { threadLifecycle, waitsForNoThread } from '@ramu/shared/chat/threadLifecycle'
import { threadProviders, type ProviderUse } from '@ramu/shared/chat/threadProviders'
import type { TaskRemovalReview } from '@ramu/shared/chat/taskRemoval'
import type { FolderChoice, FolderOutcome } from '@ramu/shared/projectFolder'
import type { AgentSessionInfo, PausedMessages, ThreadHold, TurnPaused } from '@ramu/shared/types'
import type { ListedSession } from '../agent/sessionStore'
import type { Workspace } from '../workspace/workspace'
import { WRITING_STATES } from '../agent/constants'
import { providerAccountId } from '../providers/providerBinaries'
import type { HandlerContext } from './types'

type HostTask = ReturnType<Workspace['listTasks']>[number]
const WORKING_STATES = new Set(['starting', 'running', 'needs-input'])
/** When the main agent's current turn began, for the list's timer. */
const withTurnStart = (at: number | null, paused: (from: number) => TurnPaused | null) =>
  at === null ? {} : { turnStartedAt: at, turnPaused: paused(at) }
let lastSnapshotAt = 0
/** Never moves backwards, even if the clock does, so clients can order two reads of one task. */
const nextSnapshotAt = () => (lastSnapshotAt = Math.max(lastSnapshotAt + 1, Date.now()))

/**
 * What each thread waits for on this host: its turn on the screen or an app, or room to start. Read once per list, so
 * every row of one answer agrees. A thread whose agent is at work waits for nothing, whatever is in line after it; one
 * that already has an agent waits for room for its next turn (a goal's continuation), not to start.
 */
export function threadHolds({
  computer,
  admission,
  agents,
  commandQueue,
  pauser,
}: Pick<HandlerContext, 'computer' | 'admission' | 'agents' | 'commandQueue' | 'pauser'>) {
  return threadHoldsWith({ computer, admission, commandQueue, pauser }, (taskId) => agents.list(taskId))
}

/** `threadHolds` for a list that already read every thread's sessions, so a waiting thread costs no read of its own. */
function threadHoldsWith(
  {
    computer,
    admission,
    commandQueue,
    pauser,
  }: Pick<HandlerContext, 'computer' | 'admission' | 'commandQueue' | 'pauser'>,
  sessionsOf: (taskId: string) => AgentSessionInfo[],
) {
  const turns = computer?.holds() ?? new Map<string, ThreadHold>()
  const host = process.platform === 'darwin' ? 'mac' : 'computer'
  return (taskId: string): ThreadHold | null => {
    const turn = turns.get(taskId)
    if (turn) return turn
    // Its turn goes on, but the command it waits on stands still: the row says so instead of "Working".
    const paused = pauser?.holdOf(taskId)
    if (paused) return { kind: 'room', host, paused }
    const command = commandQueue?.holdOf(taskId)
    if (command) return command
    const wait = admission?.waitOf(taskId)
    if (!wait) return null
    const mains = sessionsOf(taskId).filter((session) => !session.parentId)
    if (mains.some((session) => WORKING_STATES.has(session.state))) return null
    return { kind: 'room', host, ...(mains.length ? { next: true } : {}), ...wait }
  }
}

/**
 * Runs work a thread action sets off once the action has answered: the person's lists show the change while
 * processes stop and resources are given back.
 */
/** A row's held messages; false is sent too, so a client that holds an older true lets it go. */
const heldQueue = (paused: PausedMessages | null) => ({
  queueHeld: !!paused,
  queueStopped: paused?.why === 'stopped',
})

const afterAnswer = (work: () => void) =>
  setImmediate(() => {
    try {
      work()
    } catch {
      // Giving back is best effort, as it is when the thread is reopened and the work starts again.
    }
  })

/** What finishing, archiving and deleting a thread involve, shared by the thread methods and cleanup. */
export function threadOps({
  workspace,
  agents,
  terminals,
  notices,
  lock,
  watchers,
  pullRequestIndex,
  testDevices,
  computer,
  testDeviceScreens,
  browser,
  hostBrowser,
  servers,
  admission,
  commandQueue,
  pauser,
  threads,
  lifecycleFacts,
  routines,
}: HandlerContext) {
  /**
   * A thread marked done gives back what its work was holding, so nothing keeps running or stays open for a thread the
   * person has finished: helpers and background commands (and the servers they run) stop, as do servers and build
   * daemons that outlived their command, and the computer, its browser
   * tabs, a test device and file watching are released. Reopening the thread starts each again as the work needs it.
   */
  const releaseThread = (taskId: string, by: 'user' | 'agent' = 'user') => {
    for (const session of agents.list(taskId))
      if (session.parentId && WRITING_STATES.includes(session.state))
        void agents.stopAndWait(session.id).catch(() => {})
    for (const command of terminals.listBackground(taskId))
      if (command.state === 'running') {
        try {
          terminals.stopBackground(taskId, command.id, false, by)
        } catch {
          // Already stopping or gone; nothing to give back.
        }
      }
    // Servers that outlived the command that started them, and build daemons, would otherwise run until the host stops.
    void servers?.release(taskId).catch(() => 0)
    computer?.revoke(taskId)
    testDeviceScreens?.revoke(taskId)
    void testDevices?.releaseThread(taskId)
    watchers.release(taskId)
    // The thread's tabs may be in the host's own browser or in the attached desktop's; close them in both.
    hostBrowser?.closeThread(taskId)
    if (browser?.isReady())
      void browser
        .view(taskId, { kind: 'list' })
        .then((tabs) =>
          Promise.all(
            z
              .array(z.object({ id: z.string() }))
              .parse(tabs)
              .map((tab) => browser.view(taskId, { kind: 'close', tabId: tab.id })),
          ),
        )
        .catch(() => {})
  }
  /**
   * Stops a thread's agents and commands, then deletes it; `review` approves the commands the person saw, and
   * `discardChanges` removes its worktree with changes the person chose to lose. Returns what became of its own folder.
   */
  const deleteThread = async (
    taskId: string,
    removeWorktrees: boolean,
    review?: TaskRemovalReview,
    discardChanges = false,
    /** Runs before anything stops and again before the record goes; throwing keeps the thread. */
    check?: () => Promise<void>,
    folder?: FolderChoice,
  ): Promise<FolderOutcome | null> => {
    const covers = workspace.explorerBindings(taskId).map((binding) => binding.cwd)
    return lock.runMany([`delete-task:${taskId}`, ...covers.map((cwd) => `checkout:${cwd}`)], async () => {
      const task = workspace.getTask(taskId)
      if (removeWorktrees && task.workspaceId && workspace.sharesWorkspace(task.workspaceId, taskId))
        throw new Error(
          'This isolated workspace is used by other threads. Delete only this thread or remove the other threads first.',
        )
      await check?.()
      const contexts = [taskId, ...(removeWorktrees && task.workspaceId ? [`worktree:${task.workspaceId}`] : [])]
      return terminals.withTaskRemoval(contexts, async () => {
        terminals.reviewRemoval(taskId, removeWorktrees, review)
        for (const session of agents.list(taskId)) agents.expireRequests(session.id)
        await Promise.all(agents.list(taskId).map((session) => agents.stopAndWait(session.id)))
        terminals.reviewRemoval(taskId, removeWorktrees, review)
        await terminals.stopForRemoval(taskId)
        terminals.closeTask(taskId, { keepHistory: true })
        if (removeWorktrees && task.workspaceId)
          terminals.closeTask(`worktree:${task.workspaceId}`, { keepHistory: true })
        // Its pull requests stay findable after it goes, with its title and last result.
        const links = pullRequestIndex?.linksOf(task).map((pullRequest) => pullRequest.url) ?? []
        await check?.()
        const outcome = await workspace.deleteTask(taskId, removeWorktrees, { discardChanges, links, folder })
        terminals.closeTask(taskId)
        routines?.threadDeleted(taskId, task.title)
        toolOutputFiles().removeTask(taskId)
        notices?.forgetTask(taskId)
        pullRequestIndex?.forget(taskId)
        lifecycleFacts?.forget(taskId)
        watchers.release(taskId)
        if (removeWorktrees && task.workspaceId) terminals.closeTask(`worktree:${task.workspaceId}`)
        return outcome
      })
    })
  }
  /** Threads as the lists show them, for the ones `pick` chooses from those `read` gives: all of them, unless named. */
  const threadSummaries = async (
    pick: (tasks: HostTask[]) => HostTask[],
    read: () => HostTask[] = () => workspace.listTasks(),
  ) => {
    // Branches are read first: everything after the snapshot is read without yielding, so it is one moment.
    const writes = workspace.writes()
    const listed = pick(read())
    const branches = listed.length ? await workspace.threadBranches(listed) : new Map<string, string>()
    const snapshotAt = nextSnapshotAt()
    // The same threads, unless something was written while the branches were read.
    const tasks = workspace.writes() === writes ? listed : pick(read())
    const helpers = tasks.length ? agents.helperSummaries() : new Map<string, never>()
    const sessionsByTask = tasks.length ? agents.listByTask() : new Map<string, ListedSession[]>()
    const uses = tasks.length ? agents.providerUses() : new Map<string, ProviderUse[]>()
    const sessionsOf = (taskId: string) => sessionsByTask.get(taskId) ?? []
    const holdOf = threadHoldsWith({ computer, admission, commandQueue, pauser }, sessionsOf)
    lifecycleFacts?.refresh(tasks, sessionsOf)
    const summarize = (task: HostTask, waitingOn: WaitedThread[] = []) => {
      const sessions = sessionsByTask.get(task.id) ?? []
      const main = sessions.at(-1)
      const inputSummary = mergeInputSummaries(sessions.map((session) => session.inputSummary))
      const goal = main ? agents.goalOf(main.id) : null
      // Resting after a turn the person stopped reads as stopped, as it does in the transcript, not as finished.
      const stopped = main ? main.state === 'idle' && agents.stoppedByPerson(main.id) : threads?.startStopped(task.id)
      const executionState = stopped ? 'stopped' : main?.state
      // A thread whose agent has not started yet runs on what its parked start says, so its row, header and pickers
      // name that provider rather than the default one.
      const startSettings = main ? undefined : (threads?.parked(task.id) ?? threads?.pendingStart(task.id))?.settings
      // The thread's cast: each session (the main agent and its helpers) at its creation, plus every provider a
      // session handed off between, with the main agent's provider leading.
      const providers = threadProviders(
        sessions.flatMap((session) => [
          { provider: session.settings.provider, at: session.createdAt },
          ...(uses.get(session.id) ?? []),
        ]),
        main?.settings.provider ?? startSettings?.provider ?? null,
      )
      const starts = main?.settings ?? startSettings
      // A thread that has not begun says which limit holds it. A stopped one waits on the person instead.
      const held = main && task.waitingUntil && !stopped ? agents.providerWait(main.id) : null
      const open = !!starts && !task.doneAt && task.status !== 'archived' && !stopped
      const refusal =
        held && held.cause !== 'network'
          ? { retryAt: held.guessed ? null : held.retryAt, refused: !!held.reason }
          : null
      const startLimit =
        open && (main ? !!refusal && !!agents.unsent(main.id) : true)
          ? agents.startLimit(starts, task.id, {
              ...(refusal ? { held: refusal } : {}),
              ...(threads ? { prefer: threads.starterLogin(task.id, starts.provider) } : {}),
            })
          : null
      const heldAt =
        refusal && main && !startLimit && open
          ? agents.startLimit(main.settings, task.id, { held: refusal, begun: true })
          : null
      const startMove = main && task.startedFrom && !task.doneAt ? agents.startMove(task.id, main.settings) : null
      // A chat's row shows its latest message; a thread's row says where its work lands instead.
      const chat = isConversation(task)
      const base = {
        ...task,
        providers,
        ...(startSettings ? { startSettings } : {}),
        ...(main
          ? { accountId: main.settings.accountId ?? 'default' }
          : startSettings
            ? { accountId: startSettings.accountId ?? providerAccountId(startSettings.provider) }
            : {}),
        ...(startLimit ? { startLimit } : {}),
        ...(heldAt ? { heldAt } : {}),
        ...(startMove ? { startMove } : {}),
        ...(held?.cause === 'network'
          ? { waitingWhy: 'network' as const }
          : held && !agents.autoResumeOf(main!.id)
            ? { waitingWhy: 'stops' as const }
            : {}),
        inputSummary,
        mainSession: main ? { id: main.id, settings: main.settings, cursor: main.cursor, lastSeq: main.lastSeq } : null,
        failure: main && task.status === 'failed' && !task.doneAt ? agents.failureReason(main.id) : null,
        executionState,
        ...heldQueue(main && !task.doneAt ? agents.pausedMessages(main.id, main.cursor) : null),
        helperSummary: helpers.get(task.id) ?? null,
        hold: holdOf(task.id),
        waitsOn: threads?.waitsOn(task.id) ?? null,
        waitingOn,
        // What it does now, for the board's live rows: read from the newest events of a working main agent only.
        step: main && WORKING_STATES.has(main.state) ? agents.currentStep(main.id, main.state) : null,
        ...(main && WORKING_STATES.has(main.state)
          ? withTurnStart(agents.turnStartedAt(main.id), (from) => agents.turnPaused(main.id, from))
          : {}),
        pullRequest: pullRequestIndex?.forTask(task) ?? null,
        branch: branches.get(task.id) ?? null,
        ...(chat ? { lastMessagePreview: main ? agents.lastMessagePreview(main.id) : null } : {}),
        snapshotAt,
      }
      // A chat has no work of its own to verify or deliver, so it never reads as verified or delivered.
      const facts = chat ? undefined : lifecycleFacts?.read(task.id)
      // A done thread's goal is closed with it: no goal mark, and nothing asked of the person.
      // A thread made to wait for the person's approval on its starter's card has no agent yet: it waits on them.
      if (!main && !task.doneAt && threads?.awaitsApproval(task.id))
        return {
          ...base,
          goalState: null,
          lifecycle: { state: 'waiting' as const, waiting: { on: 'person' as const, why: 'approval' as const } },
        }
      if (!goal || goal.status === 'completed' || goal.closed || task.doneAt)
        return { ...base, goalState: null, lifecycle: threadLifecycle(base, null, facts) }
      return {
        ...base,
        lifecycle: threadLifecycle(base, goal, facts),
        goalState: {
          status: goal.status,
          ...(goal.pausedBy ? { pausedBy: goal.pausedBy } : {}),
          ...(goal.waiting ? { waiting: goal.waiting } : {}),
          objective: goal.objective.slice(0, 300),
          sessionId: main!.id,
          ...(goal.reason ? { reason: goal.reason.slice(0, 300) } : {}),
        },
      }
    }
    const summaries = tasks.map((task) => summarize(task))
    // A row waiting on threads names them with where they stand, read here so no row fetches them; a waited thread the
    // list leaves out is read on its own.
    const byId = new Map(summaries.map((summary) => [summary.id, summary]))
    const summaryOf = (threadId: string) => {
      let summary = byId.get(threadId)
      if (!summary) {
        const task = workspace.listTasks().find((entry) => entry.id === threadId)
        if (!task) return null
        summary = summarize(task)
        byId.set(threadId, summary)
      }
      return summary
    }
    const waited = threads?.waitedOn()
    const waitingOnOf = (summary: (typeof summaries)[number]): WaitedThread[] => {
      const delivery = summary.waitsOn ? summaryOf(summary.waitsOn.threadId) : null
      // Sent empty for a done thread, since only this host sees every way its work was delivered.
      const started = waitsForNoThread(summary, summary.lifecycle.delivered) ? [] : (waited?.get(summary.id) ?? [])
      const reports = started.flatMap(({ threadId, reported }) => {
        const thread = threadId === delivery?.id ? null : summaryOf(threadId)
        if (!thread) return []
        const { title, lifecycle, doneAt } = thread
        return waitedOnThread({ threadId, title, lifecycle, reported, done: !!doneAt }) ?? []
      })
      return delivery
        ? [{ threadId: delivery.id, title: delivery.title, state: waitedThreadState(delivery.lifecycle) }, ...reports]
        : reports
    }
    return summaries.map((summary, index) => {
      const waitingOn = waitingOnOf(summary)
      return waitingOn.length ? summarize(tasks[index]!, waitingOn) : summary
    })
  }
  /**
   * Marks a thread done or not; done holds its queue and gives back what its work was holding. The person's lists
   * change as soon as the state is saved: stopping and releasing run after the answer, and not at all when the thread
   * was reopened (an Undo) in between.
   */
  const setDone = (taskId: string, done: boolean, stopTurn = false, byAgent = false) => {
    const task = workspace.setDone(taskId, done)
    // A parked thread leaves the line at once, so those behind it move up; Undo puts it back in its place.
    const waitedKey = `done-waited:${taskId}`
    if (!done) {
      threads?.rejoin(taskId)
      agents.reopenThread(taskId)
      // Its next turn waited in line when it was marked done, so its held messages go back to waiting.
      const waited = workspace.getAppState<string | null>(waitedKey, null)
      if (waited) {
        workspace.setAppState(waitedKey, null)
        if (agents.list(taskId).some((session) => session.id === waited)) agents.resumeQueue(waited)
      }
    }
    if (done) {
      const main = agents.list(taskId).find((session) => !session.parentId)
      if (main && admission?.waiting(taskId) && !agents.queuePaused(main.id)) workspace.setAppState(waitedKey, main.id)
      admission?.leave(taskId)
      notices?.settleTask(taskId)
      // Holds the queue first, so the turn that stops is not followed by the next queued message.
      agents.holdThread(taskId)
      afterAnswer(() => {
        if (!stillDone(taskId)) return
        const stopping: Promise<unknown>[] = []
        if (stopTurn)
          for (const session of agents.list(taskId))
            if (!session.parentId && WRITING_STATES.includes(session.state))
              stopping.push(agents.stopAndWait(session.id).catch(() => {}))
        releaseThread(taskId, byAgent ? 'agent' : 'user')
        void Promise.all(stopping).then(() => {
          if (!stillDone(taskId)) return
          agents.releaseIdle(taskId)
          dropEmptyFolder(taskId)
        })
      })
    }
    return task
  }
  const stillDone = (taskId: string) => {
    try {
      return !!workspace.getTask(taskId).doneAt
    } catch {
      // Deleted meanwhile: deleting stopped everything already.
      return false
    }
  }
  /**
   * Archived threads stop watching, give their test device back and stop the servers and leftover processes their work
   * started, after the answer; opening them again leases anew. Unarchiving a thread that is not archived leaves its
   * state alone.
   */
  const setArchived = (taskId: string, archived: boolean, by?: ArchivedBy) => {
    if (!archived && workspace.getTask(taskId).status !== 'archived') return workspace.getTask(taskId)
    const task = workspace.setArchived(taskId, archived, by)
    if (!archived) {
      threads?.rejoin(taskId)
      routines?.forgetArchive(taskId)
    }
    if (archived) {
      admission?.leave(taskId)
      notices?.settleTask(taskId)
      afterAnswer(() => {
        watchers.release(taskId)
        void testDevices?.releaseThread(taskId)
        void servers?.release(taskId).catch(() => 0)
        dropEmptyFolder(taskId)
      })
    }
    return task
  }
  /** Archives a thread whose person agreed to pause what sends into it; when either fails, neither happened. */
  const archivePausing = (taskId: string) => {
    const task = workspace.getTask(taskId)
    if (task.status === 'archived') return task
    routines?.pauseForArchive(taskId, task.title)
    try {
      return setArchived(taskId, true)
    } catch (error) {
      routines?.undoArchivePause(taskId)
      throw error
    }
  }
  /** Undo of that. Once the thread was unarchived some other way there is nothing left to take back. */
  const undoArchive = (taskId: string) => {
    if (workspace.getTask(taskId).status === 'archived') routines?.undoArchivePause(taskId)
    return setArchived(taskId, false)
  }
  /** A turn still running may yet write into the folder it works in, so its folder waits for the next sweep. */
  const dropEmptyFolder = (taskId: string) => {
    // A shell still open there would be left standing in a folder that is gone.
    if (terminals?.list(taskId).some((terminal) => !terminal.exited)) return
    if (agents.list(taskId).some((session) => WRITING_STATES.includes(session.state))) return
    try {
      workspace.removeEmptyThreadFolder(taskId)
    } catch {
      // Deleted meanwhile: deleting already moved its folder to the trash.
    }
  }
  return { releaseThread, deleteThread, threadSummaries, setDone, setArchived, archivePausing, undoArchive }
}
