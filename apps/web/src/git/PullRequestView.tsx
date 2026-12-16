import { useEffect, useRef, useState, type ReactNode } from 'react'
import { draftsReady, unsentReplies } from '@ramu/shared/pullRequestRoles'
import { threadWrite, withPullRequestWrite, withThreadWrite } from '@ramu/shared/pullRequestThreadWrites'
import { SERVICE_LINK_TARGET } from '@ramu/shared/browserLinks'
import { revertOutcomeText } from '@ramu/shared/pullRequestRevert'
import { keptPullRequestRead } from './keptPullRequests'
import { PullRequestTimeline } from './PullRequestTimeline'
import { PullRequestStackStrip } from './PullRequestStack'
import { ReviewGuidePanel } from './ReviewGuide'
import { PageTabsList } from '@/components/page-tabs'
import {
  FinishReview,
  PullRequestFiles,
  useNewCommits,
  usePullRequestFiles,
  type PendingComment,
} from './PullRequestFiles'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { PullRequestMarkdown } from './PullRequestMarkdown'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bot,
  Check,
  CircleCheck,
  CircleX,
  Copy,
  ExternalLink,
  FolderDown,
  GitPullRequest,
  Info,
  LayoutList,
  FileDiff,
  BookOpen,
  MessageSquare,
  MessagesSquare,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
  SquareArrowOutUpRight,
  TriangleAlert,
  Undo2,
} from '@/icons'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { LoadingLine } from '@/components/loading-line'
import { Button } from '@/components/desktop-button'
import type { PullRequestAction, PullRequestFeedbackKind, PullRequestSummary, ViewDescriptor } from '@ramu/shared/types'
import {
  FORGE_NAMES,
  outsideCloneUrl,
  outsidePlace,
  outsideRepository,
  pullRequestMergeOffer,
  pullRequestNextStep,
  pullRequestRef,
  pullRequestStage,
  shownReviewThreads,
  type PullRequestNextStep,
  type ReviewThreadFilter,
} from '@ramu/shared/pullRequests'
import { forgeRepoOf } from '@ramu/shared/forgeLinks'
import { ExistingCheckout } from './ExistingCheckout'
import { PullRequestReadiness } from './PullRequestReadiness'
import { forgeBrand } from '@ramu/shared/brands'
import { BrandIcon } from '@/components/brand-icon'
import { cn } from 'cn'
import { afterMenuCloses, Dialog, Menu, timeAgo } from '../Menu'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { SearchField } from '@/components/search-field'
import { supportsPullRequest } from '@ramu/shared/pullRequestSupport'
import type { PullRequestList, PullRequestThread, PullRequestWrite } from '@ramu/shared/types'
import { ChipMenu } from '@/components/chip-menu'
import { PullRequestConversation, ReactionMenu } from './PullRequestConversation'
import { formatCount, t, useLanguage } from '../i18n'
import { copyText, ramu } from '../ipc'
import { ipcQueryKeyOn } from '../dataQueries'
import { useModelSets } from '../models/ModelSets'
import { errorText } from '../workspace/TaskPane'
import { projectCtx, useHostRuntime, useWorkspace } from '../workspace/workspace'
import { useHost } from '../workspace/HostProvider'
import { queryInvokerFor } from './hostQuery'
import { pullRequestStateOf } from '@ramu/shared/pullRequestState'
import { StateBadges } from './PullRequestIcon'
import { PullRequestOwners } from './PullRequestOwners'
import { MergeBlock, mergeLabel, useMergeForm } from './PullRequestMerge'
import { MergeWaitNotice, useMergeWait } from './PullRequestMergeWait'
import { ReviewDraftsCard } from './ReviewDraftsCard'
import { openPullRequestThread } from './pullRequestThreads'
import { ReviewThread } from './ReviewThread'
import { useAddProject } from '../workspace/addProject'
import { PullRequestNotice, RawError, readFailureText } from './PullRequestNotice'
import { PullRequestPeople } from './PullRequestPickers'
import { moreActions } from './pullRequestMoreActions'
import type { PullRequestPickerKind } from '@ramu/shared/pullRequestPickers'
import { scrollMotion } from '../workspace/panelMotion'

type View = Extract<ViewDescriptor, { kind: 'pull-request' }>

/**
 * One pull request in full: where it stands, what was drafted for it, its open review threads, and every action from
 * opening it in a thread to merging it.
 */
export function PullRequestView({
  taskId,
  view,
  askReviewers = false,
  onConnected,
  onOpenPullRequest,
  place,
}: {
  taskId: string
  view: View
  /** Opens another pull request of the same repository, such as a layer of its stack; a new view in the pane otherwise. */
  onOpenPullRequest?: (pr: { url: string; number: number; title: string }) => void
  /** Which host it is read from and worked on, beside Open on the service. */
  place?: ReactNode
  /** Opened to ask someone to review it, so the reviewers come up first. */
  askReviewers?: boolean
  /** An existing clone was connected to a project: the same pull request now belongs to that project's repository. */
  onConnected?: (place: { projectId: string; repoId: string }) => void
}) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const { invoke } = host
  const call = queryInvokerFor(host.id)
  const queryClient = useQueryClient()
  const { initialSettings } = useModelSets()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [closing, setClosing] = useState(false)
  const [people, setPeople] = useState<PullRequestPickerKind | null>(askReviewers ? 'reviewers' : null)
  const [tab, setTab] = useState<'overview' | 'files' | 'guide'>('overview')
  // A guide stop opens Files changed at its file and line; `key` makes the same stop open again.
  const [fileFocus, setFileFocus] = useState<{ path: string; line?: number; key: number } | null>(null)
  // Line comments gathered for one review, kept here so they outlive a switch to Overview and back.
  const [pending, setPending] = useState<PendingComment[]>([])
  const [threadFilter, setThreadFilter] = useState<ReviewThreadFilter>('open')
  const [threadOrder, setThreadOrder] = useState<'newest' | 'oldest'>('newest')
  const [threadSearch, setThreadSearch] = useState('')
  const [copiedLink, setCopiedLink] = useState(false)
  const threadsSectionRef = useRef<HTMLElement>(null)
  const fileCount = usePullRequestFiles(taskId, view.repoId, view.url)
  // A repository no project holds is read and acted on through the service; work in a thread needs it cloned first.
  const outside = outsideRepository(view.repoId)
  const elsewhere = outsidePlace(view.repoId)
  const addProject = useAddProject(host.id)

  // Set before a refetch that must skip the host's cache, such as after an action changed the pull request.
  const forceNext = useRef(false)
  const list = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.pullRequests', taskId, view.repoId, false),
    queryFn: () => {
      const force = forceNext.current
      forceNext.current = false
      return call('forge.pullRequests', taskId, view.repoId, false, force)
    },
    ...keptPullRequestRead(host.id, 'forge.pullRequests', taskId, view.repoId, false),
    refetchInterval: () => (document.hasFocus() ? 60_000 : false),
  })
  const inOpen = list.data?.pullRequests.find((pr) => pr.url === view.url)
  const closedList = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.pullRequests', taskId, view.repoId, true),
    queryFn: () => call('forge.pullRequests', taskId, view.repoId, true, false),
    ...keptPullRequestRead(host.id, 'forge.pullRequests', taskId, view.repoId, true),
    enabled: list.isSuccess && !inOpen,
  })
  const pr: PullRequestSummary | undefined =
    inOpen ?? closedList.data?.pullRequests.find((entry) => entry.url === view.url)
  // The diff under review stays as read; a newer head the list reports is offered, never swapped in.
  const commits = useNewCommits(taskId, view.repoId, view.url, pr?.headCommit)
  const linked = (list.data?.threads ?? closedList.data?.threads ?? {})[view.url] ?? []
  // A list without a service is GitHub's.
  const service = list.data?.service ?? closedList.data?.service ?? 'github'
  const drafts = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.drafts', view.url),
    queryFn: () => call('forge.drafts', view.url),
    ...keptPullRequestRead(host.id, 'forge.drafts', view.url),
  })
  const description = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.pullRequestDescription', taskId, view.repoId, view.url),
    queryFn: () => call('forge.pullRequestDescription', taskId, view.repoId, view.url),
    ...keptPullRequestRead(host.id, 'forge.pullRequestDescription', taskId, view.repoId, view.url),
    staleTime: 60_000,
  })
  const threadsKey = ipcQueryKeyOn(host.id, 'forge.reviewThreads', taskId, view.repoId, view.url)
  const threads = useQuery({
    queryKey: threadsKey,
    queryFn: () => call('forge.reviewThreads', taskId, view.repoId, view.url),
    ...keptPullRequestRead(host.id, 'forge.reviewThreads', taskId, view.repoId, view.url),
    enabled: !!pr,
  })
  const { refetch: refetchDrafts } = drafts
  const { on } = useHostRuntime()
  useEffect(
    () =>
      // Drafts arrive while the agent works; the host announces them with the thread lists.
      on('workspace:changed', () => {
        void refetchDrafts()
      }),
    [on, refetchDrafts],
  )

  /** Reads the pull request again; `force` skips the host's cache, which a write through the host already cleared. */
  const refresh = async (force = true) => {
    forceNext.current = force
    const fresh = await list.refetch()
    // The host's list now carries the change; the closed view reads that same list.
    await Promise.all([
      threads.refetch(),
      drafts.refetch(),
      ...(fresh.data?.pullRequests.some((entry) => entry.url === view.url) ? [] : [closedList.refetch()]),
    ])
    window.dispatchEvent(new Event('ramu:git-updated'))
  }

  /** Shows a write on the pull request at once; gives back how to undo that when the service refuses it. */
  const showWrite = (change: PullRequestWrite) => {
    const keys = [false, true].map((closed) =>
      ipcQueryKeyOn(host.id, 'forge.pullRequests', taskId, view.repoId, closed),
    )
    const before = keys.map((key) => queryClient.getQueryData<PullRequestList>(key))
    keys.forEach((key, index) => {
      const data = before[index]
      if (data)
        queryClient.setQueryData<PullRequestList>(key, {
          ...data,
          pullRequests: data.pullRequests.map((entry) =>
            entry.url === view.url ? withPullRequestWrite(entry, change) : entry,
          ),
        })
    })
    return () => keys.forEach((key, index) => before[index] && queryClient.setQueryData(key, before[index]))
  }

  /** Whether the work went through, so a dialog that started it stays open on its error instead of losing its input. */
  const run = async (
    label: string,
    work: () => Promise<unknown>,
    changes: 'pull-request' | 'threads' | PullRequestWrite = 'pull-request',
  ) => {
    setBusy(label)
    setError(null)
    const undo = typeof changes === 'object' ? showWrite(changes) : null
    try {
      await work()
      // Starting or briefing a thread changes nothing on the service: the host's list, which links the thread, is read
      // again behind it instead of the service's. A write already shows; the host cleared its cache, so the read behind
      // it needs no force.
      if (changes === 'threads') void list.refetch()
      else if (undo) void refresh(false)
      else await refresh()
      return true
    } catch (e) {
      undo?.()
      setError(errorText(e))
      return false
    } finally {
      setBusy(null)
    }
  }

  const [notice, setNotice] = useState<{ text: string; warn: boolean } | null>(null)
  const [threadsDetails, setThreadsDetails] = useState(false)
  /** The service updates the branch when it can; otherwise the thread's checkout merges the base in and pushes. */
  const updateBranch = () =>
    run(
      'update-branch',
      async () => {
        setNotice(null)
        const result = await invoke('forge.updateBranch', taskId, view.repoId, view.url)
        if (result.conflicts && result.taskId) {
          ws.openTask(result.taskId)
          setNotice({
            text: t(
              '{0} files have conflicts. Choose a side for each in Source Control → Merge changes, then continue the merge.',
              {
                '0': String(result.conflicts),
              },
            ),
            warn: true,
          })
        } else if (result.pushed) setNotice({ text: t('The base branch was merged in and pushed.'), warn: false })
      },
      { kind: 'action', action: { kind: 'update-branch' } },
    )

  const act = (action: PullRequestAction) =>
    run(action.kind, () => invoke('forge.pullRequestAction', taskId, view.repoId, view.url, action), {
      kind: 'action',
      action,
    })
  /**
   * A reply, a thread's status or a comment's edit shows at once and is confirmed by reading the threads again; the
   * pull request list, which waits on many more of the service's calls, catches up on its own.
   */
  const writeThread = async (change: PullRequestWrite) => {
    const before = queryClient.getQueryData<PullRequestThread[]>(threadsKey)
    if (before) queryClient.setQueryData(threadsKey, withThreadWrite(before, change))
    try {
      await invoke('forge.pullRequestWrite', taskId, view.repoId, view.url, change)
    } catch (e) {
      if (before) queryClient.setQueryData(threadsKey, before)
      throw e
    }
    void threads.refetch()
    if (change.kind === 'reply' || change.kind === 'replies') void drafts.refetch()
  }
  /** The person's own actions go through the call an agent's card posts with. */
  const write = async (label: string, change: PullRequestWrite) => {
    if (!threadWrite(change))
      return run(label, () => invoke('forge.pullRequestWrite', taskId, view.repoId, view.url, change), change)
    setBusy(label)
    setError(null)
    try {
      await writeThread(change)
      return true
    } catch (e) {
      setError(errorText(e))
      return false
    } finally {
      setBusy(null)
    }
  }

  /**
   * Opens a pull request reverting this merged one. A revert that conflicts goes on in a new thread on its branch, which
   * opens; a permission the account lacks is named.
   */
  const revert = () =>
    run('revert', async () => {
      setNotice(null)
      const projectId = ws.projectOf(taskId)?.id
      if (!projectId) throw new Error(t('This checkout is not part of a project.'))
      const outcome = await invoke('thread.beginRevert', taskId, view.repoId, view.url, projectId, initialSettings)
      const [text, values] = revertOutcomeText(outcome)
      setNotice({ text: t(text, values), warn: outcome.kind !== 'opened' })
      if (outcome.kind === 'conflicts' && outcome.taskId) {
        void ws.refresh().catch(() => {})
        ws.openTask(outcome.taskId)
      }
    })

  const openThread = (purpose: 'work' | 'review') =>
    run(
      purpose,
      () =>
        openPullRequestThread(ws, invoke, {
          taskId,
          repoId: view.repoId,
          url: view.url,
          purpose,
          settings: initialSettings,
        }),
      'threads',
    )

  /**
   * Hands the failing checks or the open review threads to the thread working on this pull request, as one round.
   * Without one, a thread on the pull request's branch is opened first, so the same step works on every host.
   */
  const sendFeedbackToAgent = (threadTaskId: string | null, kind: PullRequestFeedbackKind = 'reviews') =>
    run(
      kind,
      async () => {
        threadTaskId ??= await openPullRequestThread(ws, invoke, {
          taskId,
          repoId: view.repoId,
          url: view.url,
          purpose: 'work',
          settings: initialSettings,
        })
        const sessionId = await invoke('forge.sendFeedback', threadTaskId, view.repoId, kind)
        if (sessionId) {
          ws.openTask(threadTaskId)
          ws.openView(threadTaskId, { kind: 'agent', sessionId })
          return
        }
        const prompt = await invoke('forge.pullRequestFeedback', threadTaskId, view.repoId, kind)
        const session = (await invoke('agent.list', threadTaskId)).findLast((entry) => !entry.parentId)
        if (!session) throw new Error(t('Open the thread and start its agent first.'))
        await invoke('agent.submit', session.id, prompt, 'queue', [], [])
        ws.openTask(threadTaskId)
        ws.openView(threadTaskId, { kind: 'agent', sessionId: session.id })
      },
      'threads',
    )

  const held = useMergeWait(taskId, view.repoId, view.url)
  const mergeOffer = pr ? pullRequestMergeOffer(pr, held.holds || supportsPullRequest(service, 'auto-merge')) : 'none'
  const thread = linked.at(-1)
  const mergeForm = useMergeForm({
    taskId,
    repoId: view.repoId,
    url: view.url,
    service,
    offer: mergeOffer,
    holds: held.holds,
    threadTaskId: thread?.taskId ?? null,
    enabled: !!pr && pr.state === 'open' && !pr.draft && mergeOffer !== 'none',
    onMerged: () => void refresh(),
  })

  if (list.isPending || (!inOpen && closedList.isPending && list.isSuccess))
    return (
      <div className="flex-1 p-6">
        <LoadingLine />
      </div>
    )
  if (!pr) {
    const failure = list.error ? errorText(list.error) : null
    return (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyMedia variant="icon">{failure ? <TriangleAlert /> : <GitPullRequest />}</EmptyMedia>
          <EmptyTitle>{failure ? t('This pull request could not be read') : t('Pull request not found')}</EmptyTitle>
          <EmptyDescription>
            {failure ? readFailureText(failure, service) : t('This pull request was not found with this account.')}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="max-w-md">
          <Button variant="secondary" size="sm" onClick={() => void refresh()}>
            <RefreshCw size={13} />
            {t('Try again')}
          </Button>
          {failure && <RawError>{failure}</RawError>}
        </EmptyContent>
      </Empty>
    )
  }

  const batch = drafts.data ?? null
  const stage = pullRequestStage(pr, {
    draftsReady: draftsReady(batch),
  })
  const open = pr.state === 'open'
  const mine = pr.group === 'mine'
  const openThreads = (threads.data ?? []).filter((thread) => !thread.resolved)
  const suggested = pullRequestNextStep(pr, stage, mine)
  // Without a checkout there is no thread to fix, resolve or review in; the clone button above is the next step.
  const step =
    outside &&
    (suggested === 'review' ||
      suggested === 'fix-checks' ||
      suggested === 'address-comments' ||
      suggested === 'resolve-conflicts')
      ? 'none'
      : // Ramu already holds the merge; its notice offers Cancel.
        suggested === 'merge' && held.wait?.state === 'waiting'
        ? 'none'
        : suggested
  // Open review threads go to an agent wherever the pull request is checked out, on this host or another.
  const canAddress = open && !outside && openThreads.length > 0 && !(pr.fork && !mine)
  const takeStep = (next: PullRequestNextStep) => {
    if (next === 'merge') void mergeForm.merge()
    else if (next === 'resolve-conflicts' || next === 'update-branch') void updateBranch()
    else if (next === 'mark-ready') void act({ kind: 'ready' })
    else if (next === 'review') void openThread('review')
    // Fixes go to the thread already on the pull request; without one, a new thread on its branch takes them.
    else if (next === 'fix-checks' || next === 'address-comments') {
      void sendFeedbackToAgent(linked.at(-1)?.taskId ?? null, next === 'fix-checks' ? 'checks' : 'reviews')
    }
  }
  const shownThreads = shownReviewThreads(threads.data ?? [], threadFilter, threadOrder, threadSearch)
  // Threads Ramu drafted a reply to that is not sent yet, marked where the thread is read.
  const drafted = new Set(unsentReplies(batch).map((draft) => draft.threadId))
  const repoName = forgeRepoOf(view.url)?.repo
  const sizeKnown = pr.additions !== undefined && pr.deletions !== undefined

  return (
    <OverlayScrollArea className="flex-1 min-h-0">
      <div className="mx-auto flex w-full max-w-[860px] flex-col gap-3.5 px-6 pt-[18px] pb-6">
        <header className="flex flex-col gap-2">
          <div className="flex min-w-0 items-center gap-1.5 text-caption text-(--text-3)">
            {/* The forge's icon and the Open on link already name it, so the line names only the repository. */}
            <span className="flex flex-none" title={FORGE_NAMES[service]}>
              <BrandIcon brand={forgeBrand(service)} size={12} />
            </span>
            {repoName && (
              <span className="min-w-0 truncate" title={repoName}>
                {repoName}
              </span>
            )}
            <span className="flex-1" />
            {place}
            <a
              href={pr.url}
              target={SERVICE_LINK_TARGET}
              rel="noreferrer"
              title={t('Open on {0}', { '0': FORGE_NAMES[service] })}
              className="inline-flex h-6 flex-none items-center gap-1.5 rounded-(--radius-chip) px-2 text-caption font-medium text-muted-foreground no-underline hover:bg-fill-hover hover:text-foreground focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <ExternalLink size={12} aria-hidden="true" />
              {t('Open on {0}', { '0': FORGE_NAMES[service] })}
            </a>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={copiedLink ? t('Copied') : t('Copy link')}
              onClick={() => {
                void copyText(pr.url).then(() => {
                  setCopiedLink(true)
                  setTimeout(() => setCopiedLink(false), 1500)
                })
              }}
            >
              {copiedLink ? <Check size={13} className="text-ok" /> : <Copy size={13} />}
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('Refresh')}
              title={t('Refresh')}
              disabled={!!busy}
              onClick={() => void run('refresh', () => Promise.resolve())}
            >
              <RefreshCw size={13} className={cn(busy === 'refresh' && 'animate-spin motion-reduce:animate-none')} />
            </Button>
          </div>
          <h2 className="m-0 text-heading leading-snug font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]">
            {pr.title} <span className="font-normal text-(--text-3)">{pullRequestRef(service, pr.number)}</span>
          </h2>
          {/* Every side of where it stands, then who wants what merged where, then when and how big: the order a
              reviewer reads it in. */}
          <StateBadges state={pullRequestStateOf(pr, {}, stage)} />
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-caption text-(--text-3)">
            <PullRequestOwners pr={pr} />
            {pr.author ? t('wants to merge') : null}
            <BranchName name={pr.headBranch} />
            <span aria-label={t('into')}>→</span>
            <BranchName name={pr.baseBranch} />
            {pr.fork && (
              <span className="rounded-(--radius-chip) px-1.5 leading-4 shadow-[inset_0_0_0_1px_var(--line)]">
                {t('From a fork')}
              </span>
            )}
            <span className="basis-full" aria-hidden="true" />
            <span className="whitespace-nowrap" title={new Date(pr.updatedAt).toLocaleString()}>
              {t('Updated {0}', { '0': timeAgo(pr.updatedAt) })}
            </span>
            {sizeKnown && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className="tabular-nums"
                  title={t('{0} lines added, {1} removed', {
                    '0': formatCount(pr.additions!),
                    '1': formatCount(pr.deletions!),
                  })}
                >
                  <span className="text-ok">+{formatCount(pr.additions!)}</span>{' '}
                  <span className="text-bad">−{formatCount(pr.deletions!)}</span>
                </span>
              </>
            )}
          </div>
        </header>

        <PullRequestStackStrip
          taskId={taskId}
          repoId={view.repoId}
          url={view.url}
          rows={[
            ...(list.data?.pullRequests ?? []),
            ...(closedList.data?.pullRequests ?? []).filter(
              (entry) => !list.data?.pullRequests.some((known) => known.url === entry.url),
            ),
          ]}
          service={service}
          canWrite={!outside}
          settings={initialSettings}
          onOpen={(layer) => {
            const next = { url: layer.url, number: layer.number, title: layer.title }
            if (onOpenPullRequest) onOpenPullRequest(next)
            else ws.openView(taskId, { kind: 'pull-request', repoId: view.repoId, ...next })
          }}
        />

        {/* Work on it with an agent on the left; change the pull request itself on the right. */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {outside ? (
              <>
                {onConnected && (
                  <ExistingCheckout
                    repository={outside}
                    origin={forgeRepoOf(view.url)?.host ?? 'github.com'}
                    {...(elsewhere ? { cloneUrl: outsideCloneUrl(elsewhere) } : {})}
                    onConnected={onConnected}
                    onReview={
                      open && !mine
                        ? async ({ projectId, repoId }) => {
                            await openPullRequestThread(ws, invoke, {
                              taskId: projectCtx(projectId),
                              repoId,
                              url: view.url,
                              purpose: 'review',
                              settings: { ...initialSettings, access: 'edits' },
                              projectId,
                            })
                          }
                        : undefined
                    }
                  />
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={addProject.busy}
                  title={t('Clone it into a folder on the host and add it as a project')}
                  onClick={() =>
                    void addProject.cloneProject(outside, elsewhere ? outsideCloneUrl(elsewhere) : undefined)
                  }
                >
                  <FolderDown size={13} />
                  {t('Clone {0} as a project', { '0': outside })}
                </Button>
              </>
            ) : thread ? (
              <Button size="sm" onClick={() => ws.openTask(thread.taskId)}>
                <SquareArrowOutUpRight size={13} />
                {t('Open thread')}
              </Button>
            ) : (
              open && (
                <Button
                  size="sm"
                  disabled={!!busy || (pr.fork && !mine)}
                  title={
                    pr.fork && !mine
                      ? t(
                          'This pull request comes from a fork. An agent can review it here, but only its author can push to it.',
                        )
                      : undefined
                  }
                  onClick={() => void openThread('work')}
                >
                  <MessagesSquare size={13} />
                  {busy === 'work' ? t('Starting…') : t('Open in thread')}
                </Button>
              )
            )}
            {/* The next-step line below offers the review when it is the next step; it is not offered twice. */}
            {open && !mine && !thread && !outside && step !== 'review' && (
              <Button variant="secondary" size="sm" disabled={!!busy} onClick={() => void openThread('review')}>
                <Bot size={13} />
                {busy === 'review' ? t('Starting…') : t('Review with agent')}
              </Button>
            )}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {open && pr.draft && step !== 'mark-ready' && (
              <Button variant="secondary" size="sm" disabled={!!busy} onClick={() => void act({ kind: 'ready' })}>
                {t('Ready for review')}
              </Button>
            )}
            {open &&
              step !== 'update-branch' &&
              step !== 'resolve-conflicts' &&
              (pr.mergeable === 'behind' || (pr.mergeable === 'conflicts' && !outside)) && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!!busy}
                  title={
                    pr.mergeable === 'conflicts'
                      ? t('Merges the base branch in the thread working on it, so you can resolve the conflicts there')
                      : undefined
                  }
                  onClick={() => void updateBranch()}
                >
                  <RotateCcw size={13} />
                  {busy === 'update-branch'
                    ? t('Updating…')
                    : pr.mergeable === 'conflicts'
                      ? t('Resolve conflicts')
                      : t('Update branch')}
                </Button>
              )}
            {pr.state === 'merged' && !outside && (
              <Button
                variant="ghost"
                size="sm"
                disabled={!!busy}
                title={t('Opens a pull request that reverts this one, on a new branch from {0}', {
                  '0': pr.baseBranch,
                })}
                onClick={() => void revert()}
              >
                <Undo2 size={13} />
                {busy === 'revert' ? t('Reverting…') : t('Revert')}
              </Button>
            )}
            {!open && pr.state === 'closed' && (
              <Button variant="ghost" size="sm" disabled={!!busy} onClick={() => void act({ kind: 'reopen' })}>
                {t('Reopen')}
              </Button>
            )}
            {open && (
              <Menu
                label={t('More actions')}
                icon={<MoreHorizontal size={14} aria-hidden="true" />}
                disabled={!!busy}
                align="end"
                items={moreActions({
                  service,
                  pr,
                  onDraft: () => void act({ kind: 'draft' }),
                  onRerun: () => void write('rerun-checks', { kind: 'rerun-checks' }),
                  onWithdraw: () => void write('withdraw-review', { kind: 'withdraw-review' }),
                  onClose: () => afterMenuCloses(() => setClosing(true)),
                  onPeople: (kind) => {
                    setError(null)
                    afterMenuCloses(() => setPeople(kind))
                  },
                })}
              />
            )}
          </div>
        </div>
        {/* Who reviews it, who owns it and how it is filed, changed in place as on the service's own page. */}
        <PullRequestPeople
          taskId={taskId}
          repoId={view.repoId}
          url={view.url}
          canWrite={open}
          opening={people}
          onOpened={() => setPeople(null)}
          onChanged={() => void refresh()}
          verdicts={{ approved: pr.approvedBy ?? [], changes: pr.changesRequestedBy ?? [] }}
        />
        {(error || notice || (outside && open) || (pr.fork && !mine && open && !outside)) && (
          <div className="flex flex-col gap-1">
            {error && (
              <PullRequestNotice
                tone="bad"
                icon={<CircleX size={14} />}
                title={t('That did not go through')}
                detail={error}
                wrap
                live
                onDismiss={() => setError(null)}
              />
            )}
            {notice && (
              <PullRequestNotice
                tone={notice.warn ? 'warn' : 'muted'}
                icon={notice.warn ? <TriangleAlert size={14} /> : <CircleCheck size={14} />}
                title={notice.text}
                wrap
                live
                onDismiss={() => setNotice(null)}
              />
            )}
            {outside && open && (
              <PullRequestNotice
                icon={<Info size={14} />}
                title={t('Not in a project on this host')}
                detail={t(
                  '{0} is in no project on this host. Review, comment and merge here; clone it as a project, or use a clone you already have, to work on it in a thread or have an agent review it.',
                  { '0': outside },
                )}
                wrap
              />
            )}
            {pr.fork && !mine && open && !outside && (
              <PullRequestNotice
                icon={<Info size={14} />}
                title={t('From a fork')}
                detail={t(
                  'This pull request comes from a fork. An agent can review it here, but only its author can push to it.',
                )}
                wrap
              />
            )}
          </div>
        )}

        {/* As on the services: the conversation and the changed files, one tab each. */}
        <Tabs value={tab} onValueChange={(value) => setTab(value as 'overview' | 'files' | 'guide')} className="gap-4">
          {/* Pinned while scrolling, so either tab is one click away from anywhere in a long pull request. */}
          <div className="sticky top-0 z-20 flex items-center gap-2 border-b border-(--line) bg-surface pb-2.5">
            <PageTabsList
              tabs={[
                { value: 'overview', label: t('Overview'), icon: <LayoutList size={13} /> },
                {
                  value: 'files',
                  label: (
                    <>
                      {t('Files changed')}
                      {fileCount.data?.more && fileCount.data.files.length ? (
                        <span className="font-normal text-(--text-3) tabular-nums">
                          {formatCount(fileCount.data.files.length)}+
                        </span>
                      ) : null}
                    </>
                  ),
                  icon: <FileDiff size={13} />,
                  count: fileCount.data?.more ? undefined : fileCount.data?.files.length,
                },
                { value: 'guide', label: t('Guide'), icon: <BookOpen size={13} /> },
              ]}
            />
            {open && (
              <div className="ml-auto">
                <FinishReview
                  taskId={taskId}
                  repoId={view.repoId}
                  url={view.url}
                  own={mine}
                  service={service}
                  commits={commits}
                  pending={pending}
                  onRemove={(id) => setPending((current) => current.filter((comment) => comment.id !== id))}
                  onSubmitted={() => {
                    setPending([])
                    void refresh()
                  }}
                />
              </div>
            )}
          </div>
          <TabsContent value="overview" className="flex flex-col gap-5">
            <PullRequestReadiness
              pr={pr}
              openThreads={openThreads.length}
              step={step}
              busy={!!busy || (step === 'merge' && !mergeForm.ready)}
              onStep={takeStep}
              mergeLabel={mergeLabel(mergeForm)}
              onRerunChecks={
                supportsPullRequest(service, 'rerun-checks')
                  ? () => void write('rerun-checks', { kind: 'rerun-checks' })
                  : undefined
              }
              onViewChecks={() =>
                void ramu.invoke('app.openExternal', service === 'github' ? `${pr.url}/checks` : pr.url).catch(() => {})
              }
              onRequestReviewers={
                supportsPullRequest(service, 'reviewers')
                  ? () => {
                      setError(null)
                      setPeople('reviewers')
                    }
                  : undefined
              }
              onViewConversations={() =>
                threadsSectionRef.current?.scrollIntoView({ behavior: scrollMotion(), block: 'start' })
              }
            />
            {batch && <ReviewDraftsCard key={batch.id} batch={batch} service={service} onDone={() => void refresh()} />}

            <section ref={threadsSectionRef} aria-label={t('Review threads')} className="flex flex-col gap-1.5">
              {/* One line: the search gives way before the heading or the filters wrap under it. */}
              <div className="flex min-h-6 items-center gap-1.5">
                <h3 className="m-0 flex flex-none items-center gap-1.5 text-caption font-semibold whitespace-nowrap text-(--text-3)">
                  {t('Review threads')}
                  {openThreads.length > 0 && (
                    <span
                      className="inline-grid h-[18px] min-w-[18px] place-items-center rounded-full bg-(--need-wash) px-[5px] text-micro font-semibold text-need tabular-nums"
                      title={t('{0} unresolved', { '0': openThreads.length })}
                    >
                      {openThreads.length}
                    </span>
                  )}
                </h3>
                {canAddress && step !== 'address-comments' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!!busy}
                    onClick={() => void sendFeedbackToAgent(thread?.taskId ?? null)}
                  >
                    <MessageSquare size={13} />
                    {busy === 'reviews' ? t('Starting…') : t('Address review comments')}
                  </Button>
                )}
                {/* Filters and an order, as GitHub's Overview page gives its comments. */}
                <div className="ml-auto flex min-w-0 items-center gap-1.5">
                  <SearchField
                    value={threadSearch}
                    onChange={setThreadSearch}
                    label={t('Search review threads')}
                    placeholder={t('Search comments, people or files')}
                    className="w-44 min-w-20 shrink"
                    size="sm"
                  />
                  <ChipMenu
                    label={t('Show')}
                    value={threadFilter}
                    options={[
                      { value: 'open', label: t('Unresolved') },
                      { value: 'resolved', label: t('Resolved') },
                      { value: 'all', label: t('All') },
                    ]}
                    onChange={(value) => setThreadFilter(value as ReviewThreadFilter)}
                  />
                  <ChipMenu
                    label={t('Sort')}
                    value={threadOrder}
                    options={[
                      { value: 'newest', label: t('Newest first') },
                      { value: 'oldest', label: t('Oldest first') },
                    ]}
                    onChange={(value) => setThreadOrder(value === 'oldest' ? 'oldest' : 'newest')}
                  />
                </div>
              </div>
              {threads.isPending && <LoadingLine />}
              {threads.isError && (
                <PullRequestNotice
                  tone="warn"
                  icon={<TriangleAlert size={14} />}
                  title={t('Review threads could not be loaded')}
                  detail={readFailureText(errorText(threads.error), service)}
                  expanded={threadsDetails}
                  onToggle={() => setThreadsDetails(!threadsDetails)}
                  actions={
                    <Button variant="secondary" size="xs" onClick={() => void threads.refetch()}>
                      <RefreshCw size={12} />
                      {t('Retry')}
                    </Button>
                  }
                >
                  <RawError>{errorText(threads.error)}</RawError>
                </PullRequestNotice>
              )}
              {threads.isSuccess && !shownThreads.length && (
                <p className="m-0 text-caption text-muted-foreground">
                  {threadSearch.trim()
                    ? t('No review thread matches “{0}”.', { '0': threadSearch.trim() })
                    : threadFilter === 'open'
                      ? t('No open review threads.')
                      : t('No review threads here.')}
                </p>
              )}
              {shownThreads.map((entry) => (
                <ReviewThread
                  key={entry.id}
                  thread={entry}
                  service={service}
                  drafted={drafted.has(entry.id)}
                  onWrite={open ? (change) => write(change.kind, change) : undefined}
                  commentActions={
                    supportsPullRequest(service, 'reactions')
                      ? (comment) => (
                          <ReactionMenu
                            service={service}
                            disabled={!!busy}
                            onReact={(reaction) =>
                              void write('react', { kind: 'react', commentId: comment.id, reaction, remove: false })
                            }
                          />
                        )
                      : undefined
                  }
                />
              ))}
            </section>

            {open && held.wait && <MergeWaitNotice wait={held.wait} onCancel={held.cancel} onRetry={held.retry} />}
            {open && held.wait?.state !== 'waiting' && (pr.draft || mergeOffer !== 'none') && (
              <MergeBlock form={mergeForm} draft={pr.draft} />
            )}

            {!!description.data?.trim() && (
              <section className="flex flex-col gap-1">
                <h3 className="m-0 flex h-6 items-center text-caption font-semibold text-(--text-3)">
                  {t('Description')}
                </h3>
                {/* Descriptions are often HTML (Dependabot's are): rendered sanitized, as the service shows them. */}
                <PullRequestMarkdown density="reply">{description.data}</PullRequestMarkdown>
              </section>
            )}

            <PullRequestTimeline taskId={taskId} repoId={view.repoId} url={view.url} />

            <PullRequestConversation
              taskId={taskId}
              repoId={view.repoId}
              url={view.url}
              service={service}
              open={open}
            />
          </TabsContent>
          <TabsContent value="files">
            {tab === 'files' && (
              <PullRequestFiles
                taskId={taskId}
                repoId={view.repoId}
                url={view.url}
                threads={threads.data ?? []}
                canReview={open}
                pending={pending}
                setPending={setPending}
                service={service}
                writeThread={writeThread}
                commits={commits}
                focus={fileFocus}
              />
            )}
          </TabsContent>
          <TabsContent value="guide">
            {tab === 'guide' && (
              <ReviewGuidePanel
                taskId={taskId}
                repoId={view.repoId}
                url={view.url}
                head={commits.loaded ?? pr.headCommit}
                onOpen={(stop) => {
                  setFileFocus({ path: stop.path, ...(stop.line ? { line: stop.line } : {}), key: Date.now() })
                  setTab('files')
                }}
              />
            )}
          </TabsContent>
        </Tabs>
      </div>
      {closing && (
        <Dialog
          title={t('Close pull request #{0}?', { '0': String(pr.number) })}
          confirmLabel={t('Close pull request')}
          danger
          busy={busy === 'close'}
          onConfirm={() => void act({ kind: 'close' }).then(() => setClosing(false))}
          onCancel={() => setClosing(false)}
        >
          <p className="m-0">{t('It can be reopened later. Its branch and threads stay.')}</p>
        </Dialog>
      )}
    </OverlayScrollArea>
  )
}

/** A branch name as a small code chip that copies itself on click, with the full name on hover. */
function BranchName({ name }: { name: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      variant="ghost"
      size="xs"
      aria-label={t('Copy branch {0}', { '0': name })}
      title={copied ? t('Copied') : `${name} · ${t('Copy branch {0}', { '0': name })}`}
      className="inline-flex h-[18px] min-w-0 max-w-[260px] items-center gap-1 rounded-(--radius-xs) bg-(--code-bg) px-[5px] py-0 font-mono text-[length:11.5px] leading-[18px] font-normal text-muted-foreground shadow-[inset_0_0_0_1px_var(--line)] hover:bg-fill-hover hover:text-foreground"
      onClick={() => {
        void copyText(name).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        })
      }}
    >
      <span className="min-w-0 truncate">{name}</span>
      {copied && <Check size={10} className="flex-none text-ok" aria-hidden="true" />}
    </Button>
  )
}

/** A segmented control's item look for the pane's Overview and Files changed tabs. */
