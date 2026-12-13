import { pendingThreads, withRecalled, type PendingThread } from './composer/pendingThreads'
import { routeStale } from '@ramu/shared/chat/routeStale'
import { ProjectIcon } from './components/project-icon'
import { QueuedThreads } from './composer/WaitingThreads'
import { sendingThreads, startingThreads, useSendingThread, type SendingThread } from './workspace/startingThreads'
import { StartingAgentHeader } from './views/agent/components/AgentHeader'
import { StartingTranscript } from './views/agent/components/StartingThread'
import { COMPOSER_DOCK_CLASS } from './views/agent/styles'
import { CHAT_MOTION, SENT_MOTION } from '@ramu/shared/chat/presentation'
import { splitHiddenContext, withHiddenContext } from '@ramu/shared/chat/visibleMessage'
import { prefillPrompt } from '@ramu/shared/promptLink'
import { reducedMotion } from './workspace/panelMotion'
import { BranchNameEditor } from './workspace/BranchNameEditor'
import { WorkspaceNameDialog } from './workspace/WorkspaceNameDialog'
import { t, useLanguage } from './i18n'
import { clipText } from '@ramu/shared/text'
import { settingsNames, useModelSets } from './models/ModelSets'
import { useUsage } from './settings/Usage'
import { providerName } from '@ramu/shared/providers/providers'
import {
  ChevronRight,
  CircleDot,
  FolderClosed,
  GitBranch,
  Laptop,
  Monitor,
  Network,
  Settings,
  Sparkles,
  X,
} from '@/icons'
import { Button } from '@/components/desktop-button'
import { CHIP_CLASS } from '@/components/button-classes'
import { Spinner } from '@/components/ui/spinner'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  resolveCheckoutMode,
  checkoutBusyForDefault,
  checkoutBusyNote,
  currentBranchChoice,
  validBranchName,
  type BranchChoice,
  type BranchNamingIntent,
} from '@ramu/shared/workspaceDefaults'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AUTO_PROJECT,
  ISSUE_CHOICES,
  NO_PROJECT,
  type AgentSettings,
  type FileContext,
  type Attachment,
  type CheckoutMode,
  type IssueLink,
  type Repository,
  type WorktreeWorkspace,
} from '@ramu/shared/types'
import { AgentControls } from './chat/AgentControls'
import { Composer } from './composer/Composer'
import { ComposerTray } from './composer/ComposerTray'
import { StartNotice } from './composer/StartNotice'
import { ComposerStack } from './composer/ComposerStack'
import { ramu } from './ipc'
import { ownHostId } from './hosts'
import { Menu } from './Menu'
import { Combobox } from '@/components/combobox'
import { StartMark } from '@/components/start-mark'
import { startMark } from '@ramu/shared/startMark'
import { errorText } from './workspace/TaskPane'
import { useHostRuntime, useWorkspace, useWorkspacesOf } from './workspace/workspace'
import { sameProjectOn } from '@ramu/shared/repositoryIdentity'
import type { Computer } from '@ramu/shared/types'
import { bringProjectTo, connectSshHost, useSshAliases } from './workspace/runOnHost'
import { hostStorageFor } from './hostStorage'
import {
  draftKey,
  draftStore,
  afterSentElsewhere,
  announceDraftSent,
  loadDraft,
  loadJsonDraft,
  loadSentPrompts,
  saveDraft,
  saveSentPrompt,
  saveJsonDraft,
  useDraftPersistence,
  useDraftSentElsewhere,
} from './composer/drafts'
import { useJsonDraft } from './composer/useJsonDraft'
import { isAttachmentList } from './composer/pendingAttachments'
import { notifyError } from './chat/Notifications'
import { useWorkspaceDraft } from './composer/useWorkspaceDraft'
import { loadRouteChoice, saveRouteChoice, type RouteCandidate } from './composer/routeChoice'
import { useAgentDraft } from './composer/useAgentDraft'
import { clearWorkspaceDraft } from './composer/workspaceDraft'
import { useHost } from './workspace/HostProvider'
import { useAddProject } from './workspace/addProject'
import { askDelivery } from './live/DeliveryDialogs'
import { useHostSelection } from './workspace/HostSelection'
import { StatusDot, useComputers } from './workspace/computers'
import { clearDraftDestination, rememberDraftDestination } from './startProject'
import { partPrompt, routingLabels, type RoutingOutcome } from '@ramu/shared/workspace/projectRouting'
import { useOtherHostTargets } from './workspace/otherHostTargets'
import { routedAgentSettings } from '@ramu/shared/workspace/agentDefaults'
import { PROJECT_NAME } from '@ramu/shared/stacks'
import { NewProjectFields } from './composer/NewProjectFields'
import {
  EMPTY_PROJECT_DRAFT,
  newProjectRequest,
  ramuMakesProject,
  type NewProjectDraft,
} from './composer/newProjectDraft'
import { useProjectParent } from './workspace/ProjectParentField'
import { threadWorkModel } from '@ramu/shared/providers/workModel'
import { canOpenOffline } from './workspace/selectionRoute'

/**
 * The message being written when the person picks another project or host. Each project on each host keeps its own
 * draft, and switching hosts mounts this screen again, so what is on screen is handed over here.
 */
const handover: {
  message: { text: string; fromKey: string; fromHost: string; at: number } | null
  /** Why the thread that was just opened could not start. That thread is deleted and this screen comes back for it. */
  failure: { text: string; at: number } | null
} = { message: null, failure: null }
/** A handover not picked up this soon was for a switch that did not happen (the host was unreachable). */
const CARRY_MS = 20_000

/**
 * A thread asked for from elsewhere, waiting for this screen to open on its project: an issue in Work → Issues, or a
 * `ramu://new` link. A link that names no project waits for whichever project New thread opens on.
 */
let threadRequest: {
  issueId: string | null
  prompt: string
  host: string
  projectId: string | null
  at: number
} | null = null
const REQUEST_EVENT = 'ramu:new-thread-request'

function askForThread(request: { issueId: string | null; prompt: string; host: string; projectId: string | null }) {
  threadRequest = { ...request, at: Date.now() }
  window.dispatchEvent(new Event(REQUEST_EVENT))
}

/** Opens on a new thread whose box holds the issue's brief; the thread is linked to the issue once it starts. */
export function newThreadFromIssue(request: { id: string; prompt: string; host: string; projectId: string }) {
  askForThread({ issueId: request.id, prompt: request.prompt, host: request.host, projectId: request.projectId })
}

/** Opens on a new thread with a link's prompt in the box, above anything being written there. It never sends itself. */
export function newThreadFromLink(request: { prompt: string; host: string; projectId: string | null }) {
  askForThread({ ...request, issueId: null })
}

function takeThreadRequest(host: string, projectId: string, composing: string | null) {
  const asked = threadRequest
  if (!asked || asked.host !== host || (asked.projectId ?? composing) !== projectId || Date.now() - asked.at > CARRY_MS)
    return null
  threadRequest = null
  // An issue's brief carries context for the agent alone. Everything a link holds shows in the box, so nobody can send
  // text the person did not see.
  return asked.issueId
    ? { ...splitHiddenContext(asked.prompt), id: asked.issueId }
    : { typed: asked.prompt, hidden: '', id: null }
}

/** A task's title is the first line of what you asked for. */

/** A choice that starts in No project and asks the agent to create the project. */
const NEW_PROJECT = '__new-project__'
export function titleFrom(prompt: string): string {
  const line = prompt.trim().split('\n')[0]!.trim()
  if (line.length <= 60) return line
  const cut = clipText(line, 60)
  return `${clipText(cut, cut.lastIndexOf(' ') > 30 ? cut.lastIndexOf(' ') : 60)}…`
}

const issueValue = (issue: { repoId: string; number: number }) => `${issue.repoId}#${issue.number}`

/**
 * Open issues of every GitHub repository in the project, newest first. Repositories that are not on
 * GitHub, or a missing or signed-out GitHub CLI, contribute nothing, so the picker simply stays hidden.
 */
function useProjectIssues(repos: Repository[]) {
  const host = useHost().id
  const query = useQuery({
    queryKey: ['forge-issues', host, ...repos.map((repo) => repo.id)],
    enabled: repos.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const lists = await Promise.all(
        repos.map((repo) =>
          (host === ownHostId()
            ? ramu.invoke('forge.issueChoices', repo.id, '')
            : ramu.invokeOn(host, 'forge.issueChoices', repo.id, '')
          ).then(
            (found) => ({
              issues: found.issues.map((issue) => ({ ...issue, repoId: repo.id, repoName: repo.name })),
              truncated: found.truncated ? [repo.name] : [],
            }),
            () => ({ issues: [], truncated: [] }),
          ),
        ),
      )
      return {
        issues: lists.flatMap((list) => list.issues).sort((a, b) => b.updatedAt - a.updatedAt),
        truncated: lists.flatMap((list) => list.truncated),
      }
    },
  })
  return query.data ?? { issues: [], truncated: [] }
}

// The tray's chips are quiet like the message box's own controls: no outline and no fill until pointed at or open.
const CHIP = `chip-btn ${CHIP_CLASS} rounded-(--radius-full)! bg-transparent! shadow-none hover:bg-hover! aria-expanded:bg-hover! [&.on]:bg-hover! [&.on]:text-foreground [&.on]:shadow-none [&_svg]:text-muted-foreground`

const MODES: { id: CheckoutMode; label: string; hint: string; Icon: typeof Laptop }[] = [
  {
    id: 'current',
    label: 'Current checkout',
    hint: 'Work on your existing branches and files. Nothing is changed.',
    Icon: Laptop,
  },
  {
    id: 'worktree',
    label: 'New isolated worktree',
    hint: 'A new branch and worktree for every repository.',
    Icon: GitBranch,
  },
]

/** What the checkout chip calls a new worktree: one per repository, so a project with several makes several. */
const worktreeLabel = (repos: number) => (repos > 1 ? 'New isolated worktrees' : 'New isolated worktree')

/**
 * The new worktrees' details, opened from the checkout chip: branch names, bases and paths. Sending always asks the
 * server to plan against the current repository state.
 */
function NewWorktreeSummary({
  projectId,
  repos,
  title,
  creating,
  choice,
  children,
  namingKey,
  open,
  onClose,
}: {
  projectId: string
  repos: Repository[]
  title: string
  creating: boolean
  namingKey: string
  /** Shown; a branch name the person typed keeps it shown, so the name a thread will get is never hidden. */
  open: boolean
  /** Absent while a typed branch name keeps the details shown. */
  onClose?: () => void
  choice?: BranchChoice
  children?: React.ReactNode
}) {
  const { id: host, invoke } = useHost()
  const [previewTitle, setPreviewTitle] = useState(title)
  useEffect(() => {
    const timer = setTimeout(() => setPreviewTitle(title), 250)
    return () => clearTimeout(timer)
  }, [title])
  const preview = useQuery({
    queryKey: [
      'worktree-plan',
      host,
      projectId,
      previewTitle,
      namingKey,
      choice?.name,
      choice?.source,
      ...repos.map((repo) => repo.id),
    ],
    enabled: !!previewTitle && repos.length > 0,
    retry: false,
    queryFn: () =>
      choice
        ? invoke(
            'tasks.plan',
            projectId,
            previewTitle,
            repos.map((repo) => repo.id),
            choice,
          )
        : invoke(
            'tasks.plan',
            projectId,
            previewTitle,
            repos.map((repo) => repo.id),
          ),
  })
  const plan = previewTitle === title ? preview.data : undefined
  const bases = [...new Set(plan?.map((entry) => entry.baseRef))]
  return (
    <section
      hidden={!open}
      className="worktree-preview px-3 text-caption text-muted-foreground"
      aria-label={t('Worktree details')}
      title={t('Worktrees separate files and the Git index. They do not sandbox processes, ports or credentials.')}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 py-0.5">
        {creating ? <Spinner className="size-3.5" aria-hidden="true" /> : <GitBranch size={13} aria-hidden="true" />}
        <span className="font-medium text-muted-foreground">{t('Worktree details')}</span>
        {bases.length === 1 && <span>· {t('from {0}', { '0': bases[0]! })}</span>}
        {repos.length > 1 && <span>· {t('{0} repositories', { '0': repos.length })}</span>}
        {onClose && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="ml-auto"
            aria-label={t('Close worktree details')}
            onClick={onClose}
          >
            <X size={12} />
          </Button>
        )}
      </div>
      <div className="worktree-preview-details space-y-2 pt-1 pb-1 pl-5">
        {children}
        {!title ? (
          t('Enter a message to preview branch names and paths.')
        ) : previewTitle === title && preview.error ? (
          <p className="m-0 text-bad">{errorText(preview.error)}</p>
        ) : !plan ? (
          t('Loading…')
        ) : (
          plan.map((entry) => (
            <div key={entry.repoId}>
              <span className="font-medium text-muted-foreground">{entry.repoName}</span>:{' '}
              <code>{entry.taskBranch}</code> · {t('from {0}', { '0': entry.baseRef })}
              <div className="break-all">{entry.path}</div>
            </div>
          ))
        )}
      </div>
    </section>
  )
}

/**
 * Start of a task, Codex-style. A task always covers every repository in the project and the
 * agent works on the whole workspace. Sending the first message creates the task.
 * `feed` gives the box its own full page; it is off when the box is docked beside an open file.
 */
export function NewThread({
  projectId,
  onProjectChange,
  feed = true,
}: {
  projectId: string
  onProjectChange: (id: string) => void
  feed?: boolean
}) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const runtime = useHostRuntime()
  const addProject = useAddProject()
  const [folderOver, setFolderOver] = useState(false)
  const auto = projectId === AUTO_PROJECT
  // Start something new: the next message starts in No project and asks the agent to create the project.
  const [startingNew, setStartingNew] = useState(false)
  // The new worktrees' details, opened from the checkout chip.
  const [worktreeDetails, setWorktreeDetails] = useState(false)
  // A new project starts outside the last chosen one, so nothing of that project (its name, repositories, checkout or
  // workspace) applies to it.
  const general = projectId === NO_PROJECT || auto || startingNew
  // Auto drafts share the project-free model and workspace scope until a destination is resolved.
  const scopeProject = general ? NO_PROJECT : projectId
  const [choices, setChoicesState] = useState<RouteCandidate[] | null>(null)
  // The router thought the request starts something new, so No project is offered as the suggestion.
  const [suggestNew, setSuggestNew] = useState(false)
  // With a name, Ramu creates the project itself and the thread starts in it; without one the agent creates it.
  const [newProject, setNewProject] = useState<NewProjectDraft>(EMPTY_PROJECT_DRAFT)
  const projectParent = useProjectParent(host.id)
  // A project made for a send that then failed is reused by the retry instead of colliding with its own folder.
  const madeProject = useRef<{ name: string; projectId: string } | null>(null)
  const [routeNote, setRouteNote] = useState<string | null>(null)
  /** The host New thread is getting the project ready on (connecting, checking, cloning); one at a time. */
  const [preparingHost, setPreparingHost] = useState<string | null>(null)
  const routeRevision = useRef(0)
  // Auto also weighs projects on the other connected hosts; a request that belongs to one of them starts there.
  const otherHosts = useOtherHostTargets(host.id, auto)
  const hostSelection = useHostSelection()
  const currentHostName = useComputers()?.computers.find((c) => c.id === host.id)?.name ?? ''
  const repos = ws.repos[projectId] ?? []
  // Away, the thread waits on this device and starts there once the host is back; a restarting host comes back too.
  const queues = canOpenOffline(host.status)
  // A copy of an away host may not list its repositories; the host checks them when the thread starts.
  const needsRepository = !general && !repos.length && !queues
  const project = ws.projects.find((p) => p.id === projectId)
  const { initialSettings, catalogs } = useModelSets()
  const agentDraft = useAgentDraft(scopeProject, initialSettings)
  const settings = agentDraft.settings
  // A model at its usage limit is switched before the first message, as the host would on start, and said here so the
  // person sees where the thread will run without moving the picker themselves.
  const usage = useUsage()
  const usageKey = usage
    .map((r) => `${r.provider}:${r.accountId ?? ''}:${r.window}:${r.usedPercent}:${r.status}`)
    .join()
  const startRoute = useQuery({
    queryKey: ['start-route', host.id, JSON.stringify(settings), usageKey],
    enabled: host.status === 'connected',
    retry: false,
    staleTime: 30_000,
    queryFn: () => host.invoke('agent.startRoute', settings),
  })
  const limitSwitch = startRoute.data
    ? t('{0} — this thread starts on {1}', {
        0: startRoute.data.reason,
        1: `${providerName(startRoute.data.settings.provider)} · ${settingsNames(startRoute.data.settings, catalogs).model}`,
      })
    : null
  const workspaceDraft = useWorkspaceDraft(host.id, scopeProject, general ? null : ws.composingWorkspace)
  const workspaceId = general ? null : (workspaceDraft.choice.workspaceId ?? null)
  const manualMode = general ? null : workspaceDraft.choice.mode
  const queryClient = useQueryClient()
  const optionsKey = ['workspace-options', host.id, projectId]
  const options = useQuery({
    queryKey: optionsKey,
    enabled: !general,
    retry: false,
    queryFn: () => host.invoke('tasks.workspaceOptions', projectId),
  })
  useEffect(() => {
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ['workspace-options', host.id, projectId], exact: true })
    }
    refresh()
    const offSettings = runtime.on('settings:changed', refresh)
    const offWorkspace = runtime.on('workspace:changed', refresh)
    return () => {
      offSettings()
      offWorkspace()
    }
  }, [runtime, host.id, host.status, projectId, queryClient])
  const resolution = resolveCheckoutMode({
    defaultMode: options.data?.defaultCheckoutMode ?? 'current',
    manual: manualMode,
    workspaceId,
    projectFree: general,
    worktreeUnavailable: options.data?.worktreeUnavailable,
  })
  const mode = resolution.mode
  const busyNote = general
    ? null
    : checkoutBusyNote(
        checkoutBusyForDefault({
          resolution,
          projectId,
          threads: ws.tasks,
          worktreeUnavailable: options.data?.worktreeUnavailable,
          leftChanges: (thread) => !!options.data?.uncommittedThreads?.includes(thread.id),
        }),
      )
  // Uploaded files wait with the text, so an upload that finishes after the person left is here when they return.
  const filesKey = `${draftKey.newChat(projectId)}:files`
  const [attachments, setAttachments] = useJsonDraft<Attachment[]>(
    filesKey,
    host.id,
    [],
    isAttachmentList,
    (files) => files.length === 0,
  )
  const [prompt, setPrompt] = useState(() => loadDraft(draftKey.newChat(projectId), draftStore(host.id)))
  const consumeDraft = useDraftPersistence(draftKey.newChat(projectId), prompt, host.id)
  // Another New thread screen on this project sent the message: this one, kept mounted while hidden, lets it go too.
  useDraftSentElsewhere(host.id, draftKey.newChat(projectId), (sent) =>
    setPrompt((current) =>
      afterSentElsewhere(current, sent, loadDraft(draftKey.newChat(projectId), draftStore(host.id))),
    ),
  )
  // Switching hosts mounts this screen again, so the list read here is always this host's.
  const [sentPrompts, setSentPrompts] = useState(() => loadSentPrompts(draftStore(host.id)))
  // A sent message takes its files with it; the saved ones would otherwise come back with the next new thread.
  const consumeMessage = () => {
    saveJsonDraft(filesKey, host.id, [], () => true)
    setAttachments([])
    // This screen stays mounted after a start, so the sent text leaves the box too. What was typed since stays.
    const sent = prompt
    setSentPrompts(saveSentPrompt(draftStore(host.id), sent))
    setPrompt((current) => (current === sent ? '' : current))
    const consumed = consumeDraft()
    announceDraftSent(host.id, draftKey.newChat(projectId), sent)
    return consumed
  }
  const [busy, setBusy] = useState(false)
  // The message being started, shown as the thread it starts (its header, transcript and message box where the thread
  // draws them) until the real one opens.
  // Held per host outside this box, so it lists in the sidebar and shows here again if the person leaves and comes back.
  const pending = useSendingThread(host.id) ?? null
  // A start that fails after the person left this box tells them where they are, since its error line is not on screen.
  const shown = useRef(true)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])
  const setPending = (next: SendingThread | null) =>
    next ? sendingThreads.set(host.id, next) : sendingThreads.delete(host.id)
  // Where the message box was when the message went out, so it slides once to the thread's place instead of jumping.
  const composerBox = useRef<HTMLDivElement>(null)
  const composerFrom = useRef<number | null>(null)
  useLayoutEffect(() => {
    const from = composerFrom.current
    composerFrom.current = null
    const box = composerBox.current
    if (!pending || from === null || !box || reducedMotion()) return
    const shift = from - box.getBoundingClientRect().top
    if (Math.abs(shift) < 1) return
    const slide = box.animate([{ transform: `translateY(${shift}px)` }, { transform: 'none' }], {
      duration: SENT_MOTION.durationMs,
      easing: `cubic-bezier(${CHAT_MOTION.easing.join(', ')})`,
    })
    return () => slide.cancel()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [pending !== null] by design: it slides once, when the send starts
  }, [pending !== null])
  const [error, setError] = useState<string | null>(null)
  const [issue, setIssue] = useState<IssueLink | null>(null)
  // The issue's text goes to the agent with the message but stays out of the box, which shows only what the person
  // writes; it goes away with the issue.
  const [issueText, setIssueText] = useState('')
  // An issue from Work → Issues, by its address; the host links the thread to it once it starts.
  const [trackedIssue, setTrackedIssue] = useState<string | null>(null)
  const outgoing = withHiddenContext(prompt, issue || trackedIssue ? issueText : '')
  const [renamingWorkspace, setRenamingWorkspace] = useState<{
    host: string
    project: string
    openedOn: string
    workspace: WorktreeWorkspace
  } | null>(null)
  const { issues, truncated: truncatedIssues } = useProjectIssues(repos)
  const pickIssue = async (value: string) => {
    setTrackedIssue(null)
    if (!value) return setIssue(null)
    const picked = issues.find((entry) => issueValue(entry) === value)
    if (!picked) return
    setError(null)
    try {
      const details = await host.invoke('forge.issue', picked.repoId, picked.number)
      const { typed, hidden } = splitHiddenContext(details.prompt)
      setIssue(details.link)
      setIssueText(hidden)
      setPrompt(typed)
    } catch (e) {
      setError(errorText(e))
    }
  }

  useEffect(() => {
    const moved = handover.message
    handover.message = null
    const key = draftKey.newChat(projectId)
    if (moved && Date.now() - moved.at < CARRY_MS && (moved.fromKey !== key || moved.fromHost !== host.id)) {
      // The message follows the person to the project or host they picked. It is taken out of the one they left, so
      // it is not found there later and sent a second time.
      saveDraft(moved.fromKey, '', draftStore(moved.fromHost))
      setPrompt(moved.text)
      // Files were sent to the host they were attached on, so they follow only to the same host.
      const carried = loadJsonDraft(`${moved.fromKey}:files`, moved.fromHost, isAttachmentList, [])
      saveJsonDraft(`${moved.fromKey}:files`, moved.fromHost, [], () => true)
      if (moved.fromHost === host.id && carried.length) setAttachments(carried)
    } else {
      setPrompt(loadDraft(key, draftStore(host.id)))
    }
    // Coming back from a thread that could not start, the reason comes back too. Without it the thread simply
    // vanished: the reason was set on this screen just before this reset ran, or on a copy of it that was gone.
    const failure = handover.failure
    handover.failure = null
    setError(failure && Date.now() - failure.at < CARRY_MS ? failure.text : null)
    setIssue(null)
    const asked = takeThreadRequest(host.id, projectId, ws.composing)
    setTrackedIssue(asked?.id ?? null)
    // An issue's brief replaces the box; a link's prompt goes above what is being written, so that draft is kept.
    if (asked?.id) {
      setPrompt(asked.typed)
      setIssueText(asked.hidden)
    } else if (asked) setPrompt((current) => prefillPrompt(current, asked.typed))
  }, [host.id, projectId, ws.composing, ws.composingWorkspace, setAttachments])
  // Asked for while this screen is already open on the request's project.
  useEffect(() => {
    const take = () => {
      const asked = takeThreadRequest(host.id, projectId, ws.composing)
      if (!asked) return
      if (!asked.id) return setPrompt((current) => prefillPrompt(current, asked.typed))
      setIssue(null)
      setTrackedIssue(asked.id)
      setPrompt(asked.typed)
      setIssueText(asked.hidden)
    }
    window.addEventListener(REQUEST_EVENT, take)
    return () => window.removeEventListener(REQUEST_EVENT, take)
  }, [host.id, projectId, ws.composing])
  /** Called as the person picks another project or host for the message they are writing. */
  const carryMessage = () => {
    handover.message = prompt.trim()
      ? { text: prompt, fromKey: draftKey.newChat(projectId), fromHost: host.id, at: Date.now() }
      : null
  }

  const setChoices = (next: RouteCandidate[] | null) => {
    setChoicesState(next)
    saveRouteChoice(draftStore(host.id), prompt, next)
  }

  const routePlace = useRef({ projectId, hostId: host.id })
  // A pending routing answer belongs to the exact prompt, destination and host it was asked for.
  useEffect(() => {
    const stale = routeStale(routePlace.current, { projectId, hostId: host.id }, sending.current)
    routePlace.current = { projectId, hostId: host.id }
    if (stale) routeRevision.current++
    // A saved candidate list returns only for this exact prompt, and only while Auto is the destination.
    if (auto && !ws.projects.length) return
    const saved = auto
      ? loadRouteChoice(
          draftStore(host.id),
          prompt,
          ws.projects.map((p) => p.id),
        )
      : null
    setChoicesState(saved)
    if (!saved) saveRouteChoice(draftStore(host.id), prompt, null)
    setRouteNote(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompt, projectId, host.id, ws.projects.length > 0])

  const title = titleFrom(prompt) || (attachments.length ? `Discuss ${attachments[0]!.name}` : '')
  const namingIntent: BranchNamingIntent = {
    strategy: options.data?.branchNaming ?? 'fixed',
    instructions: options.data?.branchInstructions ?? '',
    prompt: prompt.slice(0, 6000),
  }
  const branchChoice =
    mode === 'worktree' && !workspaceId
      ? currentBranchChoice(workspaceDraft.choice.branch, title, namingIntent)
      : undefined
  const existingWorkspace = ws.workspaces.find((w) => w.id === workspaceId && w.projectId === projectId)

  /** Where a routing id points, on this host or another connected one, labelled with its host when that matters. */
  const targetOf = (id: string) => {
    const local = ws.projects.find((p) => p.id === id)
    if (local)
      return {
        hostId: host.id,
        projectId: id,
        name: local.name,
        label: otherHosts.candidates.length ? `${local.name} · ${currentHostName}` : local.name,
        description: local.description,
      }
    const remote = otherHosts.targets.get(id)
    return remote
      ? { ...remote, label: `${remote.name} · ${remote.hostName ?? ''}`, description: undefined as string | undefined }
      : null
  }
  /** A project on another connected host: the thread starts there, as it would here, and opens. Text only. */
  const startElsewhere = async (id: string, original: string, sendSettings: AgentSettings) => {
    const target = otherHosts.targets.get(id)
    if (!target) throw new Error(t('That host is no longer connected.'))
    const started = await ramu.invokeOn(
      target.hostId,
      'threads.startInProject',
      { projectId: target.projectId, title: titleFrom(original), prompt: original },
      sendSettings,
    )
    if (started.error || !started.taskId) throw new Error(started.error || t('The thread did not start.'))
    setChoices(null)
    const consumed = consumeMessage()
    if (consumed.unchanged && consumed.persisted) agentDraft.consume()
    setRouteNote(t('Started in {0} on {1}', { '0': target.name, '1': target.hostName ?? '' }))
    hostSelection.select(target.hostId, { kind: 'task', taskId: started.taskId })
  }

  /**
   * A request that spans several projects: one thread in each, on whichever host holds it, each told its part and that
   * the others have their own thread. The first one opens.
   */
  const startSeveral = async (
    parts: { projectId: string }[],
    original: string,
    sendSettings: AgentSettings,
    showStatus: (status: string) => void,
  ) => {
    const places = parts.map((part) => {
      const place = targetOf(part.projectId)
      if (!place) throw new Error(t('That project is no longer available. Choose a project.'))
      return place
    })
    const started: { hostId: string; taskId: string }[] = []
    for (const [index, place] of places.entries()) {
      showStatus(t('Starting in {0}…', { 0: place.name }))
      const others = places.filter((_, other) => other !== index).map((other) => other.name)
      const result = await ramu.invokeOn(
        place.hostId,
        'threads.startInProject',
        { projectId: place.projectId, title: titleFrom(original), prompt: partPrompt(original, place.name, others) },
        sendSettings,
      )
      if (result.error || !result.taskId) throw new Error(result.error || t('The thread did not start.'))
      started.push({ hostId: place.hostId, taskId: result.taskId })
    }
    setChoices(null)
    const consumed = consumeMessage()
    if (consumed.unchanged && consumed.persisted) agentDraft.consume()
    setRouteNote(t('Started a thread in each of {0}', { 0: places.map((place) => place.name).join(', ') }))
    await ws.refresh()
    hostSelection.select(started[0]!.hostId, { kind: 'task', taskId: started[0]!.taskId })
  }

  // `busy` is state and lags a frame; a double Enter must not create two chats.
  const sending = useRef(false)
  const place = `${host.id}:${projectId}`
  const creationRequest = useRef<{ fingerprint: string; id: string } | null>(null)
  const send = async (context: FileContext[] = [], picked?: string, loaded = false): Promise<void> => {
    if (sending.current) throw new Error(t('A message is already being sent.'))
    const startsProject = picked === NEW_PROJECT || startingNew
    const chosen = startsProject ? NO_PROJECT : picked
    const namedProject = startingNew ? newProject.name.trim() : ''
    if (namedProject && !PROJECT_NAME.test(namedProject))
      throw new Error(t('Use a folder name of letters, digits, dots, dashes or underscores.'))
    // A named project starts in an empty folder; the agent scaffolds it from this prompt.
    const newName = ramuMakesProject(newProject) ? namedProject : ''
    // The agent reads this as the request to make a project; the person sees the same words in the thread.
    let agentPrompt =
      startsProject && !newName
        ? newProjectRequest(startingNew ? newProject : EMPTY_PROJECT_DRAFT, prompt.trim(), projectParent.chosen)
        : outgoing
    if (needsRepository) throw new Error(t('Add a repository to this project first'))
    const messageTitle =
      title ||
      (context[0] ? titleFrom(t('Discuss {0}', { '0': context[0].path.split(/[\\/]/).pop() ?? context[0].path })) : '')
    if (!messageTitle) throw new Error(t('Add a message or file before starting.'))
    if (newName && host.status !== 'connected')
      throw new Error(t('Creating a project needs the host. Send once it is back.'))
    // The host is away: the thread waits on this computer under an id made here, and starts there once it is back.
    if (queues) {
      if (attachments.length) throw new Error(t('Attachments need the host. Remove them, or send once it is back.'))
      pendingThreads().add({
        hostId: host.id,
        projectId: auto ? null : projectId,
        mode: mode === 'worktree' ? 'worktree' : 'current',
        workspaceId: workspaceId ?? undefined,
        title: messageTitle,
        prompt: outgoing,
        settings: agentDraft.settings,
        context,
      })
      const consumed = consumeMessage()
      if (consumed.unchanged && consumed.persisted) agentDraft.consume()
      return
    }
    if (!general && !workspaceDraft.confirmed) {
      throw new Error(t('Choose where to work before starting. The saved workspace choice could not be restored.'))
    }
    if (workspaceId && !existingWorkspace) {
      throw new Error(t('Saved workspace is unavailable. Choose another workspace.'))
    }
    if (!general && !options.data) {
      if (loaded) throw new Error(t('Could not load where this project works.'))
      // Sent before the project's settings arrived, or after they failed to: the message waits for them and then goes
      // out as they say, rather than asking the person to press Send again.
      sending.current = true
      try {
        await options.refetch({ cancelRefetch: false, throwOnError: true })
        await new Promise((resolve) => requestAnimationFrame(resolve))
      } finally {
        sending.current = false
      }
      // Another project or host was chosen meanwhile, so this is no longer what was sent.
      if (latestSend.current.place !== place) return
      return latestSend.current.send(context, picked, true)
    }
    if (resolution.blocked) {
      throw new Error(resolution.reason ?? t('Workspace unavailable'))
    }
    if (branchChoice && !validBranchName(branchChoice.name)) {
      throw new Error(t('Invalid Git branch name'))
    }
    sending.current = true
    setError(null)
    setBusy(true)
    composerFrom.current = composerBox.current?.getBoundingClientRect().top ?? null
    let opening: SendingThread = {
      title: messageTitle,
      ...(projectId ? { projectId } : {}),
      text: prompt.trim(),
      attachments,
      sentAt: Date.now(),
      status: auto && !chosen ? t('Choosing a project…') : t('Starting the agent…'),
      settings: agentDraft.settings,
    }
    setPending(opening)
    let created: string | null = null
    /** What the start is doing now, on the line under the message, here and in the thread once it has opened. */
    const showStatus = (status: string) => {
      opening = { ...opening, status }
      setPending(opening)
      if (created) startingThreads.status(created, status)
    }
    // The thread this send opened while its agent starts, to leave again if starting fails.
    let opened: string | null = null
    let target = {
      projectId,
      mode,
      workspaceId: workspaceId ?? undefined,
      branchPrefix: options.data?.branchPrefix,
      naming: namingIntent,
      branch: branchChoice,
    }
    if (startsProject && !auto)
      target = { ...target, projectId: NO_PROJECT, mode: 'current', workspaceId: undefined, branch: undefined }
    try {
      let sendSettings = await agentDraft.verify()
      if (auto) {
        const revision = ++routeRevision.current
        let destination = chosen
        if (!destination) {
          const routed = outgoing || messageTitle
          const outcome: RoutingOutcome = await host.invoke('projects.route', routed, sendSettings, {
            others: otherHosts.candidates,
            localHost: currentHostName,
          })
          if (revision !== routeRevision.current)
            throw new Error(t('The message changed while choosing a project. Send again.'))
          if (outcome.kind === 'resolved' && otherHosts.targets.has(outcome.projectId)) {
            await startElsewhere(outcome.projectId, routed, sendSettings)
            return
          }
          if (outcome.kind === 'several') {
            await startSeveral(outcome.parts, routed, sendSettings, showStatus)
            return
          }
          if (outcome.kind === 'unavailable' && outcome.reason === 'no-projects') {
            // With no projects yet there is nothing to weigh; the person decides, with No project offered first.
            setSuggestNew(true)
            setChoices([])
            return
          }
          setSuggestNew(false)
          if (outcome.kind === 'new') {
            // Work that needs its own project starts with no project and asks the agent to make it, so the agent
            // settles the name and stack with the person and a misread request leaves no empty folder behind.
            destination = NO_PROJECT
            if (outcome.name)
              agentPrompt = newProjectRequest(
                { ...EMPTY_PROJECT_DRAFT, name: outcome.name },
                prompt.trim(),
                projectParent.chosen,
              )
            setRouteNote(
              outcome.name
                ? t('Starting with no project; the agent will make {0}', { 0: outcome.name })
                : t('Starting with no project, since it needs none'),
            )
          } else if (outcome.kind === 'resolved') {
            destination = outcome.projectId
            showStatus(t('Starting in {0}…', { 0: ws.projects.find((p) => p.id === destination)?.name ?? '' }))
            setRouteNote(
              `${t('Starting in')} ${ws.projects.find((p) => p.id === destination)?.name ?? ''} — ${outcome.reason}`,
            )
          } else if (outcome.kind === 'ambiguous') {
            setChoices(
              outcome.candidates.filter(
                (c) => ws.projects.some((p) => p.id === c.projectId) || otherHosts.targets.has(c.projectId),
              ),
            )
            return
          } else if (outcome.kind === 'unknown') {
            setChoices(ws.projects.filter((p) => p.id !== NO_PROJECT).map((p) => ({ projectId: p.id, reason: '' })))
            return
          } else {
            setChoices(ws.projects.filter((p) => p.id !== NO_PROJECT).map((p) => ({ projectId: p.id, reason: '' })))
            setError(
              outcome.reason === 'no-projects'
                ? t('Add a project first.')
                : t('Could not choose a project automatically. Choose one to continue.'),
            )
            return
          }
        }
        if (destination === NO_PROJECT) {
          target = {
            projectId: NO_PROJECT,
            mode: 'current',
            workspaceId: undefined,
            branchPrefix: undefined,
            naming: namingIntent,
            branch: undefined,
          }
        } else {
          if (!destination || !ws.projects.some((p) => p.id === destination))
            throw new Error(t('That project is no longer available. Choose a project.'))
          if (!(ws.repos[destination] ?? []).length) throw new Error(t('Add a repository to this project first'))
          // The destination's repository model defaults apply as if the project had been picked by hand.
          const destinationDefaults = agentDraft.choice.selection
            ? undefined
            : await host.invoke('tasks.agentDefaults', destination, initialSettings.provider)
          const routedSettings = routedAgentSettings(initialSettings, destinationDefaults, agentDraft.choice)
          if (!routedSettings) {
            // Stay in Auto so the draft remains visible; a model chosen here then wins over the project default.
            setRouteNote(null)
            throw new Error(
              t("{name}'s model default can't be used. Choose a model, then send again.", {
                name: ws.projects.find((p) => p.id === destination)?.name ?? '',
              }),
            )
          }
          sendSettings = routedSettings
          const destinationOptions = await host.invoke('tasks.workspaceOptions', destination)
          const checkout = resolveCheckoutMode({
            defaultMode: destinationOptions.defaultCheckoutMode ?? 'current',
            manual: null,
            workspaceId: null,
            projectFree: false,
            worktreeUnavailable: destinationOptions.worktreeUnavailable,
          })
          if (checkout.blocked) throw new Error(checkout.reason ?? t('Workspace unavailable'))
          const naming: BranchNamingIntent = {
            strategy: destinationOptions.branchNaming ?? 'fixed',
            instructions: destinationOptions.branchInstructions ?? '',
            prompt: prompt.slice(0, 6000),
          }
          target = {
            projectId: destination,
            mode: checkout.mode,
            workspaceId: undefined,
            branchPrefix: destinationOptions.branchPrefix,
            naming,
            branch: checkout.mode === 'worktree' ? currentBranchChoice(undefined, title, naming) : undefined,
          }
        }
        setChoices(null)
      }
      if (newName) {
        showStatus(t('Creating {0}…', { '0': newName }))
        let made = madeProject.current?.name === newName ? madeProject.current : null
        if (!made) {
          const { project: createdProject } = await host.invoke('projects.create', {
            name: newName,
            ...(projectParent.chosen ? { parent: projectParent.chosen } : {}),
          })
          made = madeProject.current = { name: newName, projectId: createdProject.id }
          await ws.refresh()
          askDelivery(host.id, createdProject.id)
        }
        target = {
          projectId: made.projectId,
          mode: 'current',
          workspaceId: undefined,
          branchPrefix: undefined,
          naming: namingIntent,
          branch: undefined,
        }
      }
      const fingerprint = JSON.stringify([
        host.id,
        target.projectId,
        messageTitle,
        agentPrompt,
        target.mode,
        target.workspaceId,
        target.branchPrefix,
        target.naming,
        target.branch,
        attachments.map((file) => file.id),
      ])
      if (creationRequest.current?.fingerprint !== fingerprint)
        creationRequest.current = { fingerprint, id: crypto.randomUUID() }
      // The host makes the thread, sets it up and starts its agent on its own, so the thread lists and opens now and
      // its start goes on even if the person leaves; it shows its first message and how the start goes.
      const { task } = await host.invoke(
        'thread.begin',
        {
          projectId: target.projectId,
          title: messageTitle,
          mode: target.mode,
          workspaceId: target.workspaceId,
          branchPrefix: target.branchPrefix,
          branchNaming: target.naming,
          branchChoice: target.branch,
          requestId: creationRequest.current.id,
          // The request that makes the thread also names its first message.
          messageId: creationRequest.current.id,
          threadModel: threadWorkModel(sendSettings),
        },
        undefined,
        agentPrompt,
        sendSettings,
        attachments.map((file) => file.id),
        context,
      )
      opening = { ...opening, settings: sendSettings, messageId: creationRequest.current.id }
      startingThreads.set(task.id, opening)
      // Listed and opened from the host's answer; the lists are read again behind it.
      ws.showTask(task)
      ws.openTask(task.id)
      void ws.refresh().catch(() => {})
      created = null
      creationRequest.current = null
      setStartingNew(false)
      setNewProject(EMPTY_PROJECT_DRAFT)
      madeProject.current = null
      clearDraftDestination(hostStorageFor(host.id))
      // The link lets this chat's pull request close the issue; losing it only loses that line.
      if (issue) void host.invoke('forge.linkIssue', task.id, issue).catch(() => {})
      // Its subject and pull request point at the issue it was started from; losing it only loses the link.
      if (trackedIssue) void host.invoke('issues.attach', task.id, trackedIssue).catch(() => {})
      setIssue(null)
      setTrackedIssue(null)
      const consumed = consumeMessage()
      if (!consumed.persisted) notifyError(t('Message sent, but the local draft could not be cleared.'), 'Draft')
      if (consumed.unchanged && consumed.persisted) {
        if (!auto) clearWorkspaceDraft(projectId, draftStore(host.id), workspaceDraft.choice)
        agentDraft.consume()
      }
      opened = null
      // The started thread keeps drawing the first message until the host's copy reaches it (see AgentView), and the
      // thread opens its conversation once the host's agent runs.
    } catch (e) {
      if (!shown.current && !opened) notifyError(errorText(e), t('New thread'))
      if (opened) handover.failure = { text: errorText(e), at: Date.now() }
      if (created) startingThreads.delete(created)
      // A chat exists only with its first message: don't leave an empty one behind (and a retry a duplicate).
      if (created) {
        await host.invoke('tasks.delete', created, target.mode === 'worktree' && !target.workspaceId).then(
          () => {
            creationRequest.current = null
          },
          () => {},
        )
        await ws.refresh().catch(() => {})
      }
      throw e
    } finally {
      sending.current = false
      setBusy(false)
      setPending(null)
      // Starting failed after the thread opened: its empty thread is gone, so come back here, where the draft and the
      // reason wait.
      if (opened) {
        startingThreads.delete(opened)
        ws.newTask(projectId)
      }
    }
  }

  const queuedProjectName = (id: string | null) =>
    id === null
      ? t('Choose for me')
      : id === NO_PROJECT
        ? t('No project')
        : (ws.projects.find((p) => p.id === id)?.name ?? t('No project'))
  /** A waiting thread taken back: its first message returns to this box, on the project it was to start in. */
  const editQueued = (item: PendingThread) => {
    const destination = item.projectId ?? AUTO_PROJECT
    if (destination === projectId) {
      setPrompt((current) => withRecalled(current, item.prompt))
      return
    }
    const key = draftKey.newChat(destination)
    const store = draftStore(host.id)
    saveDraft(key, withRecalled(loadDraft(key, store), item.prompt), store)
    onProjectChange(destination)
  }

  const projectOptions = [
    { value: AUTO_PROJECT, label: t('Choose for me') },
    ...ws.projects.map((p) => ({ value: p.id, label: p.name, icon: <ProjectIcon project={p} size={16} /> })),
    { value: NEW_PROJECT, label: t('New project…') },
    // Work outside every project is the rare case, so it comes last.
    { value: NO_PROJECT, label: t('No project') },
  ]
  const choiceLabels = routingLabels([
    ...ws.projects.map((p) => ({ id: p.id, name: p.name, host: currentHostName })),
    ...otherHosts.candidates,
  ])
  const computers = useComputers()
  const { activeHost, select } = useHostSelection()
  useEffect(() => {
    setRenamingWorkspace((current) =>
      current && (current.host !== host.id || current.project !== projectId || current.openedOn !== activeHost)
        ? null
        : current,
    )
  }, [host.id, projectId, activeHost])
  const currentComputer = computers?.computers.find((c) => c.id === activeHost)
  const hostIds = (computers?.computers ?? []).map((c) => c.id)
  const hostStores = useWorkspacesOf(hostIds)
  // Switching hosts opens New thread on that host's projects, so the chat starts there.
  const computerItems = (computers?.computers ?? []).map((c) => ({
    key: c.id,
    selected: c.id === activeHost,
    // An away host still opens: the new thread waits on this device and starts there once it is back.
    disabled: !c.local && c.id !== activeHost && c.status !== 'connected' && !canOpenOffline(c.status),
    label: (
      <span className="flex min-w-0 grow items-center gap-2">
        <StatusDot status={c.status} />
        <span className="truncate">{c.name}</span>
      </span>
    ),
    onSelect: () => void runOn(c),
  }))
  /**
   * The same work on the other host: Auto and No project mean the same everywhere, and a project is the one there with
   * the same repository or name. A connected host without it gets a clone of it first, so the thread runs there.
   */
  const runOn = async (c: Pick<Computer, 'id' | 'name' | 'status'>) => {
    if (c.id === activeHost || preparingHost) return
    const current = general ? undefined : ws.projects.find((entry) => entry.id === projectId)
    let there = general ? projectId : sameProjectOn(current, hostStores[hostIds.indexOf(c.id)]?.projects ?? [])?.id
    if (!there && current?.repository && c.status === 'connected') {
      setPreparingHost(c.id)
      try {
        const brought = await bringProjectTo({
          from: host.id,
          project: current,
          target: c,
          provider: settings.provider,
        })
        if (!brought) return
        there = brought
      } finally {
        setPreparingHost(null)
      }
    }
    carryMessage()
    select(c.id, { kind: 'new', ...(there ? { projectId: there } : {}) })
  }
  const sshAliases = useSshAliases(computers?.computers)
  const sshItems = sshAliases.map((alias) => ({
    key: `ssh:${alias}`,
    disabled: !!preparingHost,
    label: (
      <span className="flex min-w-0 grow items-center gap-2">
        <Network size={13} />
        <span className="truncate">{alias}</span>
        <span className="muted text-muted-foreground shrink-0">{t('SSH')}</span>
      </span>
    ),
    onSelect: () =>
      void (async () => {
        setPreparingHost(alias)
        const id = await connectSshHost(alias).finally(() => setPreparingHost(null))
        if (id) await runOn({ id, name: alias, status: 'connected' })
      })(),
  }))
  const current = existingWorkspace
    ? { label: existingWorkspace.name, Icon: GitBranch }
    : workspaceId
      ? { label: workspaceDraft.choice.name ?? t('Workspace unavailable'), Icon: GitBranch }
      : mode === 'worktree'
        ? { label: busy ? 'Creating worktrees…' : worktreeLabel(repos.length), Icon: GitBranch }
        : MODES.find((m) => m.id === mode)!

  const latestSend = useRef({ send, place })
  latestSend.current = { send, place }

  // Once a message is sent, this view is drawn as the thread it starts until that thread opens: the thread's header, its
  // first message and status line where the thread puts them, and the same message box (kept mounted, so a failed start
  // shows its reason there with the draft back in it) moved once to the thread's place.
  const start = (
    <div
      className={pending ? 'flex flex-col flex-1 min-h-0 min-w-0' : 'start-view flex-1 flex flex-col min-h-0 min-w-0'}
    >
      {pending && <StartingAgentHeader />}
      <div
        className={
          pending
            ? 'flex flex-col flex-1 min-h-0 min-w-0'
            : 'start-hero [&_h1]:m-0 [&_h1]:text-hero [&_h1]:text-center [&_h1]:leading-[1.3] [&_h1]:font-semibold [&_h1]:tracking-[-0.022em] flex-1 flex flex-col items-center justify-center gap-2.5 p-6'
        }
      >
        {pending && <StartingTranscript thread={pending} start />}
        {!pending && (
          <>
            {!general && !startingNew && project ? (
              <ProjectIcon project={project} size={54} className="start-mark mb-2" />
            ) : (
              <StartMark
                mark={startMark({ kind: 'thread', project: general ? null : { name: project?.name ?? '' } })}
              />
            )}
            <h1>
              {startingNew ? (
                t('Start something new')
              ) : general ? (
                t('What needs doing?')
              ) : (
                <>
                  {t('What needs doing in')} <span className="start-project">{project?.name ?? t('a project')}</span>?
                </>
              )}
            </h1>
            {ws.projects.length === 0 && (
              <div className="flex flex-col items-center gap-1.5">
                <Button variant="secondary" size="sm" disabled={addProject.busy} onClick={() => void addProject.add()}>
                  <FolderClosed size={14} />
                  {t('Open a folder')}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  aria-pressed={startingNew}
                  onClick={() => setStartingNew((on) => !on)}
                >
                  <Sparkles size={14} />
                  {t('Start something new')}
                </Button>
                <p className="muted text-muted-foreground small text-caption m-0">{t('or drop a folder here')}</p>
              </div>
            )}
            {/* A project's own single repository has its name; listing it again under the heading says nothing. */}
            {!general && repos.some((r) => r.name !== project?.name) && (
              <p className="muted text-muted-foreground start-repos m-0 text-control">
                {repos.map((r) => r.name).join(' · ')}
              </p>
            )}
          </>
        )}
      </div>
      <div
        className={
          pending
            ? COMPOSER_DOCK_CLASS
            : 'start-dock [&_.composer]:relative [&_.composer]:z-1 flex-none flex flex-col gap-2 w-full m-[0_auto] p-[0_20px_22px] max-w-[780px] pb-3.5'
        }
      >
        {startingNew && !pending && (
          <NewProjectFields value={newProject} onChange={setNewProject} disabled={busy} location={projectParent} />
        )}
        {!pending && (
          <QueuedThreads
            hostId={host.id}
            hostName={currentHostName}
            projectName={queuedProjectName}
            onEdit={editQueued}
          />
        )}
        <ComposerStack ref={composerBox}>
          {/* Everything the box has to say before it starts: notes, problems, the worktree it will make and the
              project choices, as rows of the tray above its chips, so nothing floats loose over the box. */}
          {!pending && (
            <ComposerTray className="start-chips">
              <div className="start-notices flex min-w-0 flex-col">
                {!pending && !general && workspaceDraft.problem && (
                  <StartNotice
                    tone="warn"
                    action={
                      workspaceDraft.confirmed ? { label: t('Retry'), onSelect: workspaceDraft.retry } : undefined
                    }
                  >
                    {workspaceDraft.confirmed
                      ? t('Workspace choice is kept for this session but could not be saved.')
                      : t('Choose where to work before starting. The saved workspace choice could not be restored.')}
                  </StartNotice>
                )}
                {!pending && workspaceId && !existingWorkspace && (
                  <StartNotice tone="warn">
                    {t('Saved workspace is unavailable. Choose another workspace.')}
                  </StartNotice>
                )}
                {/* Nothing while they load, and the picker above names the choice: only what went wrong is said. */}
                {!pending &&
                  !general &&
                  !workspaceId &&
                  options.data &&
                  (resolution.reason || options.data.configError) && (
                    <StartNotice tone="warn">
                      {[
                        resolution.reason ? `${t('Using current checkout')} — ${resolution.reason}` : null,
                        options.data.configError ? t(options.data.configError) : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </StartNotice>
                  )}
                {!pending && !general && !queues && !options.data && options.error && (
                  <StartNotice
                    tone="warn"
                    action={{
                      label: t('Retry'),
                      disabled: options.isFetching,
                      title: errorText(options.error),
                      onSelect: () => void options.refetch(),
                    }}
                  >
                    {t('Could not load where this project works.')}
                  </StartNotice>
                )}
                {!pending && busyNote && (
                  <StartNotice
                    action={{
                      label: t('Use a new worktree'),
                      onSelect: () => workspaceDraft.choose({ mode: 'worktree', branch: workspaceDraft.choice.branch }),
                    }}
                  >
                    {t(busyNote.text, busyNote.values)}
                  </StartNotice>
                )}
                {!pending && !general && mode === 'worktree' && !workspaceId && (
                  // Kept mounted while closed, so the branch name being edited and its naming request stay with the draft.
                  <NewWorktreeSummary
                    open={worktreeDetails || branchChoice?.source === 'manual'}
                    onClose={branchChoice?.source === 'manual' ? undefined : () => setWorktreeDetails(false)}
                    projectId={projectId}
                    repos={repos}
                    title={title}
                    creating={busy}
                    choice={branchChoice}
                    namingKey={JSON.stringify([
                      options.data?.branchPrefix,
                      namingIntent.strategy,
                      namingIntent.instructions,
                    ])}
                  >
                    {options.data?.branchNaming !== undefined && (
                      <BranchNameEditor
                        key={JSON.stringify([host.id, projectId])}
                        projectId={projectId}
                        title={title}
                        intent={namingIntent}
                        choice={branchChoice}
                        busy={busy}
                        threadModel={threadWorkModel(settings)}
                        onChange={(choice) =>
                          workspaceDraft.choose({
                            ...workspaceDraft.choice,
                            branch: choice ? { title, intent: namingIntent, choice } : undefined,
                          })
                        }
                      />
                    )}
                  </NewWorktreeSummary>
                )}
                {!pending && limitSwitch && <StartNotice tone="warn">{limitSwitch}</StartNotice>}
                {!pending && routeNote && <StartNotice>{routeNote}</StartNotice>}
                {choices && (
                  <div className="flex flex-col gap-2 px-2 py-1" role="group" aria-label={t('Choose a project')}>
                    <p className="m-0 text-caption leading-[1.45] text-muted-foreground">
                      {choices.length === 1 || choices.some((c) => c.reason)
                        ? t('More than one project could fit. Choose where to start.')
                        : suggestNew
                          ? t('This looks like something new. Choose where to start.')
                          : t('No project matched. Choose where to start.')}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {!choices.some((choice) => choice.reason) && (
                        <Button
                          variant="secondary"
                          size="xs"
                          disabled={busy}
                          title={t('Create a project for it and continue there')}
                          onClick={() => void send([], NEW_PROJECT).catch((e) => setError(errorText(e)))}
                        >
                          {t('New project')}
                        </Button>
                      )}
                      {!choices.some((choice) => choice.reason) && (
                        <Button
                          variant="secondary"
                          size="xs"
                          disabled={busy}
                          title={t('Something new that needs no project yet')}
                          onClick={() => void send([], NO_PROJECT).catch((e) => setError(errorText(e)))}
                        >
                          {t('No project')}
                          {suggestNew ? <span className="text-muted-foreground"> · {t('Suggested')}</span> : null}
                        </Button>
                      )}
                      {choices.map((choice) => (
                        <Button
                          key={choice.projectId}
                          variant="secondary"
                          size="xs"
                          title={choice.reason || undefined}
                          disabled={busy}
                          onClick={() =>
                            otherHosts.targets.has(choice.projectId)
                              ? void agentDraft
                                  .verify()
                                  .then((verified) => startElsewhere(choice.projectId, outgoing, verified))
                                  .catch((e) => setError(errorText(e)))
                              : void send([], choice.projectId).catch((e) => setError(errorText(e)))
                          }
                        >
                          {choiceLabels.get(choice.projectId) ?? targetOf(choice.projectId)?.label ?? choice.projectId}
                          {choice.reason ? <span className="text-muted-foreground"> · {choice.reason}</span> : null}
                        </Button>
                      ))}
                      <Button
                        variant="ghost"
                        size="xs"
                        disabled={busy || addProject.busy}
                        onClick={() => void addProject.add()}
                      >
                        {t('Open a folder…')}
                      </Button>
                      <Button variant="ghost" size="xs" disabled={busy} onClick={() => setChoices(null)}>
                        {t('Cancel')}
                      </Button>
                    </div>
                  </div>
                )}
                {error && <StartNotice tone="bad">{error}</StartNotice>}
              </div>
              <div className="start-chips-row flex min-w-0 items-start gap-0.5">
                <div className="start-context flex min-w-0 flex-1 flex-wrap items-center gap-0.5">
                  {computerItems.length + sshItems.length > 1 && (
                    <Menu
                      label={t('Run on')}
                      className={CHIP}
                      icon={
                        <>
                          {currentComputer?.local ? <Monitor size={13} /> : <Network size={13} />}{' '}
                          <span className="chip-label">{currentComputer?.name}</span>
                        </>
                      }
                      items={[...computerItems, ...sshItems]}
                    />
                  )}
                  <Combobox
                    label={t('Project')}
                    searchPlaceholder={t('Search projects…')}
                    value={startingNew ? NEW_PROJECT : auto ? AUTO_PROJECT : (project?.id ?? NO_PROJECT)}
                    // A chosen project shows its own icon; Auto, No project and a new one the folder.
                    icon={!auto && !startingNew && project ? undefined : <FolderClosed size={13} />}
                    bare
                    className={`${CHIP} max-w-[220px]`}
                    options={projectOptions}
                    onChange={(id) => {
                      if (id === NEW_PROJECT) return setStartingNew(true)
                      setStartingNew(false)
                      // The pick survives a restart with the draft, until that draft is sent.
                      rememberDraftDestination(id, hostStorageFor(host.id))
                      carryMessage()
                      onProjectChange(id)
                    }}
                  />
                  {!general && (
                    <Menu
                      label={t('Where the work happens')}
                      className={CHIP}
                      icon={
                        <>
                          <current.Icon size={13} />{' '}
                          <span className="chip-label">{existingWorkspace ? current.label : t(current.label)}</span>
                        </>
                      }
                      items={[
                        ...MODES.map((m) => ({
                          key: m.id,
                          disabled: m.id === 'worktree' && Boolean(options.data?.worktreeUnavailable),
                          label: (
                            <>
                              <m.Icon size={14} />
                              <span>
                                {t(m.id === 'worktree' ? worktreeLabel(repos.length) : m.label)}
                                <span className="muted text-muted-foreground block block">{t(m.hint)}</span>
                              </span>
                            </>
                          ),
                          onSelect: () => {
                            workspaceDraft.choose({ mode: m.id, branch: workspaceDraft.choice.branch })
                          },
                        })),
                        // The new worktrees' branch names, bases and paths, shown above the message box until closed.
                        ...(mode === 'worktree' && !workspaceId
                          ? [
                              {
                                key: 'worktree-details',
                                label: (
                                  <>
                                    <ChevronRight size={14} />
                                    <span>{t('Worktree details…')}</span>
                                  </>
                                ),
                                onSelect: () => setWorktreeDetails(true),
                              },
                            ]
                          : []),
                        ...ws.workspaces
                          .filter((w) => w.projectId === projectId)
                          .map((w) => ({
                            key: w.id,
                            label: (
                              <>
                                <GitBranch size={14} />
                                <span className="menu-label [.chat-switch-menu_&]:flex-1 [.chat-switch-menu_&]:max-w-[none] [.chat-switch-menu_&]:leading-[18px] [.chat-switch-menu_&]:font-medium [.chat-switch-menu_&]:min-w-0 [.dropdown-menu_&]:min-w-0 [.dropdown-menu_&]:max-w-[none] [.dropdown-menu_&]:whitespace-nowrap [.project-switch-menu_&]:max-w-[none] [.project-switch-menu_&]:leading-[18px] [.project-switch-menu_&]:font-medium [.project-switch-menu_&]:min-w-0 [.project-switch-menu_&_.block]:max-w-[none] [.project-switch-menu_&_.block]:overflow-hidden [.project-switch-menu_&_.block]:text-ellipsis [.project-switch-menu_&_.block]:whitespace-nowrap [.project-switch-menu_&_.block]:m-[2px_0_0] [.project-switch-menu_&_.block]:text-caption [.project-switch-menu_&_.block]:leading-[16px] [.project-switch-menu_&_.block]:font-normal [.project-switch-menu_&_.block]:text-muted-foreground [.chat-switch-menu_&_.block]:overflow-hidden [.chat-switch-menu_&_.block]:text-ellipsis [.chat-switch-menu_&_.block]:whitespace-nowrap [.chat-switch-menu_&_.block]:m-[2px_0_0] [.chat-switch-menu_&_.block]:text-caption [.chat-switch-menu_&_.block]:leading-[16px] [.chat-switch-menu_&_.block]:font-normal [.chat-switch-menu_&_.block]:text-muted-foreground max-w-[220px] overflow-hidden text-ellipsis">
                                  {w.name}
                                  <span className="muted text-muted-foreground block block">
                                    {w.branch ?? t('Existing isolated worktree')}
                                  </span>
                                </span>
                              </>
                            ),
                            onSelect: () => {
                              workspaceDraft.choose({ mode: 'worktree', workspaceId: w.id, name: w.name })
                            },
                          })),
                        ...(existingWorkspace
                          ? [
                              {
                                key: 'rename-workspace',
                                label: t('Rename workspace…'),
                                disabled: busy || host.status !== 'connected',
                                onSelect: () =>
                                  setRenamingWorkspace({
                                    host: host.id,
                                    project: projectId,
                                    openedOn: activeHost,
                                    workspace: existingWorkspace,
                                  }),
                              },
                            ]
                          : []),
                      ]}
                    />
                  )}
                  {!general && issues.length > 0 && (
                    <Combobox
                      label={t('Start from an issue')}
                      searchPlaceholder={t('Search issues…')}
                      value={issue ? issueValue(issue) : ''}
                      icon={<CircleDot size={13} />}
                      bare
                      className={`${CHIP} max-w-[260px]`}
                      title={issue?.title}
                      disabled={busy}
                      options={[
                        { value: '', label: t('No issue') },
                        ...issues.map((entry) => ({
                          value: issueValue(entry),
                          label: `${repos.length > 1 ? `${entry.repoName} ` : ''}#${entry.number} ${entry.title}`,
                        })),
                      ]}
                      onChange={(value) => void pickIssue(value)}
                      note={
                        truncatedIssues.length
                          ? t('Showing the {0} most recently updated open issues of {1}', {
                              '0': String(ISSUE_CHOICES),
                              '1': truncatedIssues.join(', '),
                            })
                          : undefined
                      }
                    />
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="ghost bg-transparent border-transparent hover:bg-hover aria-expanded:bg-hover icon flex-none justify-center tray-settings"
                  aria-label={t('Thread settings')}
                  onClick={() => window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'git' } }))}
                >
                  <Settings size={14} />
                </Button>
              </div>
            </ComposerTray>
          )}
          <Composer
            scopeId={workspaceId ? `worktree:${workspaceId}` : `project:${projectId}`}
            // The message is in the transcript above while it starts; the draft stays, to come back if starting fails.
            attachments={pending ? [] : attachments}
            onAttachmentsChange={setAttachments}
            attachmentsDraft={{ key: filesKey, host: host.id }}
            autoFocus
            controls={<AgentControls settings={settings} onChange={agentDraft.change} disabled={busy} />}
            value={pending ? '' : prompt}
            onChange={(v) => {
              setPrompt(v)
            }}
            history={sentPrompts}
            onSubmit={send}
            disabled={busy || needsRepository}
            placeholder={
              pending
                ? t('Reply to the agent')
                : startingNew
                  ? t('Describe what to build')
                  : needsRepository
                    ? t('Add a repository to this project first')
                    : queues
                      ? t('Message · starts when {0} is back', { '0': currentHostName })
                      : t('Message the agent')
            }
            submitLabel={t('Start thread')}
          />
        </ComposerStack>
        {renamingWorkspace?.host === host.id &&
          renamingWorkspace.project === projectId &&
          renamingWorkspace.openedOn === activeHost && (
            <WorkspaceNameDialog
              key={`${host.id}:${renamingWorkspace.workspace.id}`}
              workspace={renamingWorkspace.workspace}
              online={host.status === 'connected'}
              onSave={async (name, before) => {
                await host.invoke('workspaces.rename', renamingWorkspace.workspace.id, name, before)
                await ws.refresh()
              }}
              onClose={() => setRenamingWorkspace((current) => (current === renamingWorkspace ? null : current))}
            />
          )}
      </div>
    </div>
  )
  if (!feed) return start
  return (
    <div
      onDragOver={(event) => {
        if (!addProject.busy && event.dataTransfer.types.includes('Files')) {
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
          setFolderOver(true)
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFolderOver(false)
      }}
      onDrop={(event) => {
        setFolderOver(false)
        // A drop on the message box is an attachment; anywhere else on the New thread box it adds a project.
        if (event.defaultPrevented || addProject.busy || !event.dataTransfer.files.length) return
        event.preventDefault()
        void addProject.addDropped([...event.dataTransfer.files])
      }}
      className={
        pending
          ? 'start-page flex flex-col w-full h-full min-h-0 overflow-hidden'
          : `start-page${folderOver ? ' outline-dashed outline-1 -outline-offset-4 outline-(--line-2)' : ''} [&_.composer_[data-composer-input]]:text-chat [&_.composer_[data-composer-input]]:leading-[1.55] [&_.composer_[data-composer-input]]:p-[2px_4px_6px_0] [&_.composer_[data-composer-input]]:min-h-[26px] [&_.composer_[data-composer-input]]:text-foreground [&_.composer_[data-composer-input]]:text-chat [&_.composer_[data-composer-input]]:leading-[1.55] [&_.composer_[data-composer-input]]:p-[2px_4px_6px_0] [&_.composer_[data-composer-input]]:min-h-[26px] [&_.composer_[data-composer-input]]:text-foreground [&_.composer-bar_.dropdown-trigger.control-btn]:h-[30px] [&_.composer-bar_.dropdown-trigger.control-btn]:min-h-[30px] [&_.composer-bar_.dropdown-trigger.control-btn]:p-[4px_8px] [&_.composer-bar_.dropdown-trigger.control-btn]:bg-transparent [&_.composer-bar_.dropdown-trigger.control-btn]:text-control [&_.composer-bar_.dropdown-trigger.control-btn]:leading-[normal] w-full h-full overflow-auto flex flex-col items-stretch p-[0_24px_24px]`
      }
    >
      <div
        className={
          pending
            ? 'flex flex-col flex-1 min-h-0 w-full'
            : 'start-box [&_.start-view]:min-h-[min(560px,_72vh)] [&_.start-view]:pt-2 [&_.start-hero]:mb-[22px] [&_.start-hero_h1]:text-hero [&_svg.start-mark]:block [&_.start-dock]:pl-0 [&_.start-dock]:pr-0 [&_.start-dock]:max-w-[none] w-full max-w-[760px] m-[0_auto] [border:0]'
        }
      >
        {start}
      </div>
    </div>
  )
}
