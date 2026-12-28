import { DETAIL_COLUMN_CLASS, DetailHeader, ServiceLink } from '@/components/page-header'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { carryComments } from '@ramu/shared/review/carryComments'
import { CountBadge } from '@/components/count-badge'
import { draftsReady, unsentReplies } from '@ramu/shared/pullRequestRoles'
import { reviewTurn, withThreadAnswers } from '@ramu/shared/pullRequestAnswers'
import { threadWrite } from '@ramu/shared/pullRequestThreadWrites'
import {
  pullRequestWithWrites,
  readHasWrite,
  threadsWithWrites,
  untilListed,
  writePlace,
} from '@ramu/shared/shownWrites'
import { shownWrites, useShownWrites } from './shownWrites'
import { overviewRow } from './overviewRow'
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
  Check,
  CircleCheck,
  CircleX,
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
  TriangleAlert,
} from '@/icons'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { LoadingLine } from '@/components/loading-line'
import { Pill } from '@/components/tone'
import { Button } from '@/components/desktop-button'
import type { PullRequestAction, PullRequestFeedbackKind, ViewDescriptor } from '@ramu/shared/types'
import {
  FORGE_NAMES,
  outsideCloneUrl,
  outsidePlace,
  outsideRepository,
  pullRequestMergeOffer,
  pullRequestRef,
  pullRequestStage,
  shownReviewThreads,
  stackedPullRequests,
  type ReviewThreadFilter,
} from '@ramu/shared/pullRequests'
import { forgeRepoOf } from '@ramu/shared/forgeLinks'
import { readinessStep, reviewersToAskAgain } from '@ramu/shared/pullRequestReadiness'
import { ExistingCheckout } from './ExistingCheckout'
import { PullRequestReadiness } from './PullRequestReadiness'
import { forgeBrand } from '@ramu/shared/brands'
import { BrandIcon } from '@/components/brand-icon'
import { cn } from 'cn'
import { afterMenuCloses, Dialog, Menu, timeAgo } from '../Menu'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { SearchField } from '@/components/search-field'
import { supportsPullRequest } from '@ramu/shared/pullRequestSupport'
import type { PullRequestWrite } from '@ramu/shared/types'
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
import { pullRequestNextStep, pullRequestStatusOf, type PullRequestNextStep } from '@ramu/shared/pullRequestState'
import { StateBadge } from './PullRequestIcon'
import { CommentAvatar } from './CommentAvatar'
import { MergeBlock, useMergeForm } from './PullRequestMerge'
import { offeredByMergeWait } from '@ramu/shared/mergeWait'
import { MergeWaitNotice, useChecksRerun, useMergeWait } from './PullRequestMergeWait'
import { ReviewDraftsCard } from './ReviewDraftsCard'
import { openPullRequestThread } from './pullRequestThreads'
import { showPullRequest } from './PullRequestsPage'
import { ReviewThread } from './ReviewThread'
import { useAddProject } from '../workspace/addProject'
import { PullRequestNotice, RawError, readFailureText } from './PullRequestNotice'
import { PullRequestPeople } from './PullRequestPickers'
import { moreActions } from './pullRequestMoreActions'
import type { PullRequestPickerKind } from '@ramu/shared/pullRequestPickers'
import { changeKept, useKeptState } from '../lib/folds'
import { scrollMotion } from '../workspace/panelMotion'

type View = Extract<ViewDescriptor, { kind: 'pull-request' }>

/** Asks the open pull request to read itself again, sent by the page's one Refresh. */
export const PULL_REQUEST_REFRESH = 'ramu:pull-request-refresh'

/**
 * One pull request in full: where it stands, what was drafted for it, its open review threads, and every action from
 * opening it in a thread to merging it.
 */
export function PullRequestView({
  taskId,
  view,
  askReviewers = false,
  inTab = false,
  onConnected,
  onOpenPullRequest,
  agentWorking = false,
  place,
}: {
  taskId: string
  view: View
  /** Opens another pull request of the same repository, such as a layer of its stack; a new view in the pane otherwise. */
  onOpenPullRequest?: (pr: { url: string; number: number; title: string }) => void
  /** An agent is on its feedback now, as the list that opened it knows. */
  agentWorking?: boolean
  /** Which host it is read from and worked on, where there are several. */
  place?: ReactNode
  /** Opened to ask someone to review it, so the reviewers come up first. */
  askReviewers?: boolean
  /** Shown as a tab of a thread's panel, so its menu offers the Pull requests page. */
  inTab?: boolean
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
  const keptAs = `${host.id}:${view.url}`
  const [tab, setTab] = useKeptState<'overview' | 'files' | 'guide'>(`pull-request-tab:${keptAs}`, 'overview')
  // A guide stop opens Files changed at its file and line; `key` makes the same stop open again.
  const [fileFocus, setFileFocus] = useState<{ path: string; line?: number; key: number } | null>(null)
  // Line comments gathered for one review stay with the pull request while another one is looked at.
  const pendingKey = `pull-request-pending:${keptAs}`
  const [pending, setPending] = useKeptState<PendingComment[]>(pendingKey, [])
  const [threadFilter, setThreadFilter] = useState<ReviewThreadFilter>('open')
  const [threadOrder, setThreadOrder] = useState<'newest' | 'oldest'>('newest')
  const [threadSearch, setThreadSearch] = useState('')
  const threadsSectionRef = useRef<HTMLElement>(null)
  // The tab bar takes a second line in a narrow pane, and what the Files tab pins under it stands as far down.
  const tabBar = useCallback((bar: HTMLDivElement | null) => {
    if (!bar || typeof ResizeObserver === 'undefined') return
    const measure = () => bar.parentElement?.style.setProperty('--review-tabs', `${Math.floor(bar.offsetHeight)}px`)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [])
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
  // The page it was opened from already lists it, so its header is here while its repository's own list is read.
  const listed = inOpen ? undefined : overviewRow(host.id, view.url)
  const closedList = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.pullRequests', taskId, view.repoId, true),
    queryFn: () => call('forge.pullRequests', taskId, view.repoId, true, false),
    ...keptPullRequestRead(host.id, 'forge.pullRequests', taskId, view.repoId, true),
    enabled: !inOpen && (list.isSuccess || (!!listed && listed.pr.state !== 'open')),
  })
  const listsRead = !list.isPending && !closedList.isPending
  const found = inOpen ?? closedList.data?.pullRequests.find((entry) => entry.url === view.url)
  const overlaid = writePlace(host.id, view.url)
  const shown = useShownWrites()
  const asRead = found ?? (listsRead ? undefined : listed?.pr)
  const pr = asRead && pullRequestWithWrites(asRead, shown, overlaid)
  const conflicts = pr?.mergeable === 'conflicts'
  const resolving = conflicts ? list.data?.resolving?.[view.url] : undefined
  // The diff under review stays as read; a newer head the list reports is offered, never swapped in.
  const commits = useNewCommits(taskId, view.repoId, view.url, pr?.headCommit)
  // Comments not sent yet stay on the code they were written on when a newer diff replaces it, also one loaded while
  // another pull request was looked at.
  const diff = fileCount.data
  const [pendingOn, setPendingOn] = useKeptState<typeof diff>(`${pendingKey}:diff`, undefined)
  const gathers = pending.length > 0
  useLayoutEffect(() => {
    if (!gathers) return setPendingOn(undefined)
    if (!diff || pendingOn === diff) return
    if (pendingOn) setPending((current) => carryComments(pendingOn.files, diff.files, current))
    setPendingOn(diff)
  }, [diff, gathers, pendingOn, setPending, setPendingOn])
  const linked = (list.data?.threads ?? closedList.data?.threads ?? listed?.repository.threads ?? {})[view.url] ?? []
  // A list without a service is GitHub's.
  const service = list.data?.service ?? closedList.data?.service ?? listed?.repository.service ?? 'github'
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
  })
  const viewer = list.data?.viewer ?? closedList.data?.viewer ?? listed?.repository.viewer ?? null
  const reviewThreads = threads.data && threadsWithWrites(threads.data, shown, overlaid, viewer)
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
    const [read] = await Promise.all([
      list.refetch().then(async (fresh) => {
        // The closed list says how it ended once the open one no longer has it.
        if (!fresh.data?.pullRequests.some((entry) => entry.url === view.url)) await closedList.refetch()
        return fresh
      }),
      threads.refetch(),
      drafts.refetch(),
    ])
    window.dispatchEvent(new Event('ramu:git-updated'))
    return read
  }

  const latestRefresh = useRef(refresh)
  latestRefresh.current = refresh
  useEffect(() => {
    // The page's Refresh has just read the repositories again, so the host's list is new.
    const again = () => {
      void latestRefresh.current(false)
      for (const method of [
        'forge.pullRequestDescription',
        'forge.pullRequestTimeline',
        'forge.pullRequestConversation',
      ])
        void queryClient.invalidateQueries({ queryKey: ipcQueryKeyOn(host.id, method, taskId, view.repoId, view.url) })
    }
    window.addEventListener(PULL_REQUEST_REFRESH, again)
    return () => window.removeEventListener(PULL_REQUEST_REFRESH, again)
  }, [queryClient, host.id, taskId, view.repoId, view.url])

  /** Whether the work went through, so a dialog that started it stays open on its error instead of losing its input. */
  const run = async (
    label: string,
    work: () => Promise<unknown>,
    changes: 'pull-request' | 'threads' | PullRequestWrite = 'pull-request',
  ) => {
    setBusy(label)
    setError(null)
    const undo = typeof changes === 'object' ? shownWrites.show(overlaid, changes) : null
    try {
      await work()
      // Starting or briefing a thread changes nothing on the service: the host's list, which links the thread, is read
      // again behind it instead of the service's. A write already shows; the host cleared its cache, so the read behind
      // it needs no force.
      if (changes === 'threads') void list.refetch()
      // It stays shown until the service's list has it, which can take some seconds longer than the write itself.
      else if (undo && typeof changes === 'object')
        void untilListed(async (again) => {
          forceNext.current = again
          const { data } = again ? await list.refetch() : await refresh(false)
          const row = data?.pullRequests.find((entry) => entry.url === view.url)
          return !!data && readHasWrite(row, changes)
        }).finally(undo)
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
  /** The service updates the branch when it can; otherwise the host merges the base in, or gives it to an agent. */
  const updateBranch = () =>
    run(
      'update-branch',
      async () => {
        setNotice(null)
        const result = await invoke('forge.updateBranch', taskId, view.repoId, view.url, initialSettings)
        // Its button now names that thread; a new one is not in the lists yet.
        if (result.where === 'thread') return void ws.refresh().catch(() => {})
        // An older host leaves the merge stopped in the thread's checkout for the person.
        if (result.conflicts && result.taskId) {
          ws.openTask(result.taskId)
          setNotice({
            text: t(
              '{0} files have conflicts. Choose a side for each in Changes → Conflicts, then continue the merge.',
              {
                '0': String(result.conflicts),
              },
            ),
            warn: true,
          })
        } else if (result.pushed) setNotice({ text: t('The base branch was merged in and pushed.'), warn: false })
      },
      conflicts ? 'pull-request' : { kind: 'action', action: { kind: 'update-branch' } },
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
    const hide = shownWrites.show(overlaid, change)
    try {
      await invoke('forge.pullRequestWrite', taskId, view.repoId, view.url, change)
    } catch (e) {
      hide()
      throw e
    }
    // It stays shown until the threads read after it are here.
    void threads.refetch().finally(hide)
    if (change.kind === 'reply' || change.kind === 'replies') void drafts.refetch()
  }
  /** The person's own actions go through the call an agent's card posts with. */
  const write = async (label: string, change: PullRequestWrite) => {
    if (!threadWrite(change))
      return run(label, () => invoke('forge.pullRequestWrite', taskId, view.repoId, view.url, change), change)
    setError(null)
    try {
      await writeThread(change)
      return true
    } catch (e) {
      setError(errorText(e))
      return false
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
      if (!projectId) throw new Error(t('This checkout is not part of a repository in Ramu.'))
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
  const { rerun, cancel: cancelRerun } = useChecksRerun(taskId, view.repoId, view.url)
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

  if (!pr && (list.isPending || (closedList.isPending && list.isSuccess)))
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
          <Button variant="secondary" onClick={() => void refresh()}>
            <RefreshCw size={13} />
            {t('Try again')}
          </Button>
          {failure && <RawError>{failure}</RawError>}
        </EmptyContent>
      </Empty>
    )
  }

  const batch = drafts.data ?? null
  const open = pr.state === 'open'
  const mine = pr.group === 'mine'
  const openThreads = (reviewThreads ?? []).filter((thread) => !thread.resolved)
  // The threads were read after the list, so what they say is the newer word.
  const current = threads.data && reviewThreads ? withThreadAnswers(pr, reviewThreads) : pr
  const turn = reviewTurn(current)
  const row = {
    pr: current,
    stage: pullRequestStage(current, { draftsReady: draftsReady(batch), agentWorking }),
    stacked: stackedPullRequests(list.data?.pullRequests ?? []).has(pr.url),
  }
  // Without a checkout there is no thread to fix, resolve or review in; the clone button is the next step.
  const suggested = readinessStep(pullRequestNextStep(row), !!outside)
  // The merge already waits: its notice offers Cancel, and the step for what holds it.
  const step = held.wait?.state === 'waiting' && offeredByMergeWait(suggested, held.wait) ? 'none' : suggested
  // Review threads left to answer go to an agent wherever the pull request is checked out, on this host or another.
  const canHandOver = open && !outside && openThreads.length > 0 && !(pr.fork && !mine)
  const canAddress = canHandOver && turn.canAddress
  const askAgain = reviewersToAskAgain(service, current)
  const takeStep = (next: PullRequestNextStep) => {
    if (next === 'resolve-conflicts' || next === 'update-branch') void updateBranch()
    else if (next === 'mark-ready') void act({ kind: 'ready' })
    else if (next === 'review') void openThread('review')
    // Fixes go to the thread already on the pull request; without one, a new thread on its branch takes them.
    else if (next === 'fix-checks' || next === 'address-comments') {
      void sendFeedbackToAgent(linked.at(-1)?.taskId ?? null, next === 'fix-checks' ? 'checks' : 'reviews')
    }
  }
  const shownThreads = shownReviewThreads(reviewThreads ?? [], threadFilter, threadOrder, threadSearch)
  // Threads Ramu drafted a reply to that is not sent yet, marked where the thread is read.
  const drafted = new Set(unsentReplies(batch).map((draft) => draft.threadId))
  const repoName = forgeRepoOf(view.url)?.repo
  const sizeKnown = pr.additions !== undefined && pr.deletions !== undefined

  return (
    <OverlayScrollArea className="flex-1 min-h-0">
      <div className={cn(DETAIL_COLUMN_CLASS, 'mx-auto max-w-[860px] gap-3.5')}>
        <DetailHeader
          lead={
            <>
              {/* The forge's icon and the Open on link already name it, so the line names only the repository. */}
              <span className="flex flex-none" title={FORGE_NAMES[service]}>
                <BrandIcon brand={forgeBrand(service)} size={12} />
              </span>
              {repoName && (
                <span className="min-w-0 truncate" title={repoName}>
                  {repoName}
                </span>
              )}
            </>
          }
          actions={
            <>
              {place}
              {thread ? (
                <Button variant="secondary" onClick={() => ws.openTask(thread.taskId)}>
                  <MessagesSquare size={14} />
                  {t('Open thread')}
                </Button>
              ) : (
                open &&
                !outside && (
                  <Button
                    variant="secondary"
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
                    <MessagesSquare size={14} />
                    {busy === 'work' ? t('Starting…') : t('Open in thread')}
                  </Button>
                )
              )}
              <ServiceLink href={pr.url} label={t('Open on {0}', { '0': FORGE_NAMES[service] })} />
              <Menu
                label={t('More actions')}
                icon={<MoreHorizontal size={16} aria-hidden="true" />}
                disabled={!!busy}
                align="end"
                items={moreActions({
                  service,
                  pr,
                  on: {
                    onReview: !mine && !outside && step !== 'review' ? () => void openThread('review') : undefined,
                    // Everything is answered: another round is there for when the person wants one.
                    onAddress:
                      canHandOver && !canAddress && !batch
                        ? () => void sendFeedbackToAgent(thread?.taskId ?? null)
                        : undefined,
                    onReady: step !== 'mark-ready' ? () => void act({ kind: 'ready' }) : undefined,
                    // Conflicts are resolved in a thread, which needs a checkout; the service itself brings a branch up to date.
                    onUpdate:
                      step === 'update-branch' ||
                      step === 'resolve-conflicts' ||
                      !!resolving ||
                      (pr.mergeable === 'conflicts' && !!outside)
                        ? undefined
                        : () => void updateBranch(),
                    onRerun:
                      rerun?.state === 'waiting'
                        ? undefined
                        : () => void write('rerun-checks', { kind: 'rerun-checks' }),
                    onWithdraw: () => void write('withdraw-review', { kind: 'withdraw-review' }),
                    onDraft: () => void act({ kind: 'draft' }),
                    onRevert: outside ? undefined : () => void revert(),
                    onReopen: () => void act({ kind: 'reopen' }),
                    onPeople: (kind) => {
                      setError(null)
                      afterMenuCloses(() => setPeople(kind))
                    },
                    onOpenPage: inTab ? () => showPullRequest(ws, pr.url, pr.state !== 'open') : undefined,
                    onCopyLink: () => void copyText(pr.url),
                    onRefresh: () => void run('refresh', () => Promise.resolve()),
                    onClose: () => afterMenuCloses(() => setClosing(true)),
                  },
                })}
              />
            </>
          }
          title={
            <>
              {pr.title} <span className="font-normal text-(--text-3)">{pullRequestRef(service, pr.number)}</span>
            </>
          }
        >
          {/* Its one status, then who wants what merged where, then when and how big: the order a reviewer reads it in. */}
          <StateBadge state={pullRequestStatusOf(row).badge} className="mr-1" />
          {pr.author && (
            <span className="inline-flex min-w-0 items-center gap-1.5 text-muted-foreground">
              <CommentAvatar name={pr.author} url={pr.authorAvatarUrl} size={18} />
              <span className="min-w-0 truncate">{pr.author}</span>
            </span>
          )}
          {/* The two branches wrap as one, so the arrow never starts a line of its own. */}
          <span className="inline-flex max-w-full min-w-0 items-center gap-1.5">
            <BranchName name={pr.headBranch} />
            <span aria-label={t('into')}>→</span>
            <BranchName name={pr.baseBranch} />
          </span>
          {pr.fork && <Pill>{t('From a fork')}</Pill>}
          <span aria-hidden="true">·</span>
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
        </DetailHeader>

        {/* Who reviews it, who owns it and how it is filed, changed in place as on the service's own page. */}
        <PullRequestPeople
          taskId={taskId}
          repoId={view.repoId}
          url={view.url}
          service={service}
          canWrite={open}
          opening={people}
          onOpened={() => setPeople(null)}
          onChanged={() => void refresh()}
          verdicts={{ approved: pr.approvedBy ?? [], changes: pr.changesRequestedBy ?? [] }}
        />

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

        {/* A repository in no project is worked on once it is cloned as one. */}
        {outside && (
          <div className="flex flex-wrap items-center gap-1.5">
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
              disabled={addProject.busy}
              title={t('Clone it into a folder on the host and add it to Ramu')}
              onClick={() => void addProject.cloneProject(outside, elsewhere ? outsideCloneUrl(elsewhere) : undefined)}
            >
              <FolderDown size={13} />
              {t('Clone {0} to this host', { '0': outside })}
            </Button>
          </div>
        )}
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
                title={t('Not in a repository on this host')}
                detail={t(
                  '{0} is not on this host. Review, comment and merge here; clone it, or use a clone you already have, to work on it in a thread or have an agent review it.',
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
        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value as 'overview' | 'files' | 'guide')}
          className="gap-4 [--review-tabs:36px]"
        >
          {/* Pinned while scrolling, so either tab is one click away from anywhere in a long pull request. */}
          <div
            ref={tabBar}
            className="sticky top-0 z-20 flex flex-wrap items-center gap-2 border-b border-(--line) bg-surface pb-2.5"
          >
            <PageTabsList
              tabs={[
                {
                  value: 'overview',
                  label: t('Overview'),
                  icon: <LayoutList size={13} className="@max-[440px]/detail:hidden" />,
                },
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
                  icon: <FileDiff size={13} className="@max-[440px]/detail:hidden" />,
                  count: fileCount.data?.more ? undefined : fileCount.data?.files.length,
                },
                {
                  value: 'guide',
                  label: t('Guide'),
                  icon: <BookOpen size={13} className="@max-[440px]/detail:hidden" />,
                },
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
                    changeKept<PendingComment[]>(pendingKey, [], () => [])
                    setPending([])
                    void refresh()
                  }}
                />
              </div>
            )}
          </div>
          <TabsContent value="overview" className="flex flex-col gap-5">
            <PullRequestReadiness
              pr={current}
              openThreads={openThreads.length}
              step={step}
              busy={!!busy}
              resolving={busy === 'update-branch' && conflicts ? 'merging' : resolving}
              onOpenThread={ws.openTask}
              onStep={takeStep}
              notice={
                held.wait && (
                  <MergeWaitNotice
                    wait={held.wait}
                    taskId={taskId}
                    repoId={view.repoId}
                    onChanged={() => {
                      held.refresh()
                      void refresh()
                    }}
                    onCancel={held.cancel}
                    onRetry={held.retry}
                  />
                )
              }
              merge={mergeOffer !== 'none' ? (button) => <MergeBlock form={mergeForm} button={button} /> : undefined}
              onRerunChecks={
                supportsPullRequest(service, 'rerun-checks')
                  ? () => void write('rerun-checks', { kind: 'rerun-checks' })
                  : undefined
              }
              rerun={rerun}
              onCancelRerun={() => void cancelRerun().catch((e: unknown) => setError(errorText(e)))}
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
              askAgain={askAgain}
              onAskAgain={() => void write('reviewers', { kind: 'reviewers', add: askAgain, remove: [] })}
              onViewConversations={() =>
                threadsSectionRef.current?.scrollIntoView({ behavior: scrollMotion(), block: 'start' })
              }
            />
            {batch && <ReviewDraftsCard key={batch.id} batch={batch} service={service} onDone={() => void refresh()} />}

            {/* With no thread at all the readiness line above already says so. */}
            <section
              ref={threadsSectionRef}
              aria-label={t('Review threads')}
              className={cn('flex flex-col gap-1.5', threads.isSuccess && !threads.data.length && 'hidden')}
            >
              {/* The filters drop to a line of their own where the pane is narrow. */}
              <div className="flex min-h-7 flex-wrap items-center gap-x-1.5 gap-y-1.5">
                <h3 className="m-0 flex flex-none items-center gap-1.5 text-caption font-semibold whitespace-nowrap text-(--text-3)">
                  {t('Review threads')}
                  {openThreads.length > 0 && (
                    <CountBadge
                      need={turn.left > 0}
                      count={turn.left || openThreads.length}
                      title={
                        turn.left
                          ? t('{0} left to answer', { '0': turn.left })
                          : t('{0} unresolved', { '0': openThreads.length })
                      }
                    />
                  )}
                </h3>
                {canAddress && step !== 'address-comments' && (
                  <Button
                    variant="secondary"
                    disabled={!!busy}
                    onClick={() => void sendFeedbackToAgent(thread?.taskId ?? null)}
                  >
                    <MessageSquare size={13} />
                    {busy === 'reviews' ? t('Starting…') : t('Address review comments')}
                  </Button>
                )}
                {/* Filters and an order, as GitHub's Overview page gives its comments. */}
                <div className="ml-auto flex min-w-0 items-center gap-1.5 @max-[440px]/detail:w-full">
                  <SearchField
                    value={threadSearch}
                    onChange={setThreadSearch}
                    label={t('Search review threads')}
                    placeholder={t('Search comments, people or files')}
                    className="w-44 min-w-20 shrink @max-[440px]/detail:grow"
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

            {description.isPending && <LoadingLine label={t('Loading the description…')} />}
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
              viewer={viewer}
            />
          </TabsContent>
          <TabsContent value="files">
            {tab === 'files' && (
              <PullRequestFiles
                taskId={taskId}
                repoId={view.repoId}
                url={view.url}
                threads={reviewThreads ?? []}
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
      className="inline-flex h-5 min-h-5 min-w-0 max-w-[260px] items-center gap-1 bg-(--code-bg) px-1.5 py-0 font-mono text-[length:11.5px] leading-5 font-normal text-muted-foreground shadow-[inset_0_0_0_1px_var(--line)] hover:bg-fill-hover hover:text-foreground"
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
