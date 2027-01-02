import { ForgeProblemNote } from '../../../components/ForgeProblemNote'
import { Spinner } from '../../../components/Spinner'
import { draftsReady } from '@ramu/shared/pullRequestRoles'
import { reviewTurn, withThreadAnswers } from '@ramu/shared/pullRequestAnswers'
import { ownComment, threadWrite } from '@ramu/shared/pullRequestThreadWrites'
import {
  isSendingComment,
  pullRequestWithWrites,
  readHasWrite,
  threadsWithWrites,
  untilListed,
  writePlace,
} from '@ramu/shared/shownWrites'
import { shownWrites, useShownWrites } from '../../../runtime/shownWrites'
import { readRows } from '../../../runtime/readRows'
import { pullRequestOpening, readOnePullRequest, type OneRead } from '@ramu/shared/pullRequestOpening'
import { throughDrops } from '@ramu/shared/throughDrops'
import { readErrorKey } from '@ramu/shared/pullRequestAccess'
import { systemErrorKind } from '@ramu/shared/systemErrors'
import { readPullRequest, UNREAD } from '../../../runtime/readPullRequest'
import { linkedTitle, PullRequestOpeningCard } from '../../../components/PullRequestOpening'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { copyText, openLink as openOutside, shareContent } from '../../../runtime/feedback'
import { openLinkMenu, PULL_REQUEST_LINKS_DRAFT } from '../../../runtime/linkMenu'
import { openPullRequestLink } from '../../../runtime/openPullRequest'
import { openIssueLink } from '../../../runtime/openIssue'
import { issueLinkOf, pullRequestLinksFrom } from '@ramu/shared/browserLinks'
import { ThreadReply } from '../../../components/ThreadReply'
import { CommentAvatar } from '../../../components/CommentAvatar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { PullRequestTimeline } from '../../../components/PullRequestTimeline'
import { PullRequestFilesList } from '../../../components/PullRequestFilesList'
import { ReviewGuideCard } from '../../../components/ReviewGuideCard'
import { PullRequestMarkdown } from '../../../components/PullRequestMarkdown'
import { Alert, View } from 'react-native'
import { pullRequestService } from '@ramu/shared/forgeHosts'
import { diffAnchorFile, forgeRepoOf, parseForgeLink, sameForgeRepo } from '@ramu/shared/forgeLinks'
import { ReferenceContext, type ReferenceActions } from '../../../components/Markdown'
import { useLocalSearchParams, useRouter } from 'expo-router'
import {
  Bot,
  CheckCheck,
  CircleAlert,
  CircleCheck,
  Copy,
  ExternalLink,
  Eye,
  Flag,
  FolderOpen,
  GitFork,
  GitMerge,
  MessageSquare,
  Monitor,
  Pencil,
  PencilLine,
  RefreshCcw,
  RepositoryGlyph,
  RotateCcw,
  Share as ShareIcon,
  SquareArrowOutUpRight,
  Tag,
  ThreadGlyph,
  Trash2,
  Undo2,
  UserPlus,
  Users,
  Wrench,
  X,
  type LucideIcon,
} from '../../../icons'
import {
  DEFAULT_AGENT_SETTINGS,
  type MergeMethod,
  type MergeOptions,
  type PullRequestAction,
  type PullRequestDraftBatch,
  type PullRequestFile,
  type PullRequestTimelineEvent,
  type PullRequestList,
  type PullRequestSummary,
  type PullRequestThread,
} from '@ramu/shared/types'
import {
  FORGE_NAMES,
  outsideCloneUrl,
  outsidePlace,
  outsideRepository,
  pullRequestMergeOffer,
  HELD_ELSEWHERE,
  type PullRequestMergeOffer,
  pullRequestRef,
  pullRequestStage,
  stackedPullRequests,
  matchesPullRequestFile,
  headMoved,
  viewedNow,
  viewedOnService,
  shownReviewThreads,
  type ReviewThreadFilter,
} from '@ramu/shared/pullRequests'
import { pullRequestNextStep, type PullRequestNextStep } from '@ramu/shared/pullRequestState'
import {
  OUTSIDE_REVIEW_NOTE,
  READINESS_ACTION,
  readinessStep,
  reviewersToAskAgain,
} from '@ramu/shared/pullRequestReadiness'
import { font, radius, space, useTheme } from '../../../theme'
import { useChat, useStore, useLatestStore } from '../../../runtime/store'
import { useViewedFiles } from '../../../runtime/viewedFiles'
import { viewedKey } from '@ramu/shared/review/viewed'
import { canWriteHost } from '../../../runtime/viewerAccess'
import { openPullRequestThread } from '../../../runtime/pullRequestThread'
import { revertOutcomeText } from '@ramu/shared/pullRequestRevert'
import { useSay } from '../../../i18n'
import {
  ActionError,
  Header,
  HeaderMenu,
  Screen,
  PageScrollView as ScrollView,
  Revealed,
  type HeaderMenuAction,
} from '../../../components/Screen'
import {
  cloneFolderName,
  cloneProgressText,
  folderName,
  freeFolderName,
  type FoundCheckout,
} from '@ramu/shared/workspace/hostFolders'
import { repositoryCloneUrl } from '../../../runtime/cloneRepository'
import { useClone } from '../../../components/useClone'
import { pickFolder } from '../../../runtime/folderPick'
import { confirmDone } from '../../../components/confirmDone'
import { SheetGroup, SheetOption } from '../../../components/SheetOptions'
import {
  Button,
  Card,
  Chip,
  ConnectionDot,
  Divider,
  Pill,
  Segmented,
  Sheet,
  T,
  Toggle,
  IconButton,
} from '../../../components/ui'
import { SheetSlot } from '../../../components/SheetSlot'
import { BottomSearch } from '../../../components/BottomSearch'
import { useInDetailPane } from '../../../components/paneContext'
import {
  ACTION_BAR_SPACE,
  PullRequestActionBar,
  PullRequestHeadline,
  type PullRequestBarAction,
  PullRequestNote,
  PullRequestReadinessCard,
  PullRequestWorkRow,
  PULL_REQUEST_WORK_DIVIDER,
} from '../../../components/PullRequestOverview'
import { readReviewDraft, reviewDraftKey, writeReviewDraft } from '../../../runtime/pullRequestReviewDraft'
import { NewCommitsNotice, type NewCommits } from '../../../components/NewCommitsNotice'
import { filesReads, type FilesRead } from '../../../runtime/pullRequestFilesRead'
import { carryComments, reviewToSend, unplacedText } from '@ramu/shared/review/carryComments'
import { FinishReviewSheet, LineCommentComposer, type PendingComment } from '../../../components/PullRequestReview'
import { ReviewDrafts } from '../../../components/ReviewDrafts'
import { CommentField, PullRequestComments, ReactionRow } from '../../../components/PullRequestComments'
import { PullRequestPeopleCard } from '../../../components/PullRequestPickers'
import type { PullRequestPickerKind } from '@ramu/shared/pullRequestPickers'
import {
  canWithdrawReview,
  supportsPullRequest,
  threadStatusChoices,
  withdrawReviewLabel,
} from '@ramu/shared/pullRequestSupport'
import type { ForgeService, PullRequestWrite, ReviewVerdict } from '@ramu/shared/types'
import { pullRequestHostChoices } from '../../../runtime/pullRequestHosts'
import { pullRequestCopy } from '../../../runtime/pullRequestCopy'
import { BrandIcon } from '../../../components/Logos'
import { forgeBrand } from '@ramu/shared/brands'
import { LoadingLine } from '../../../components/LoadingLine'
import { PullRequestStackCard } from '../../../components/PullRequestStack'
import { PullRefresh } from '../../../components/PullRefresh'
import { afterDismissals } from '../../../runtime/presentation'
import { useHostChanges } from '../../../runtime/useHostChanges'
import {
  MERGE_WITHOUT_REVIEW,
  mergeLaterChoice,
  mergesLater,
  missingReviewNote,
  offeredByMergeWait,
  REVIEW_OPTIONAL,
} from '@ramu/shared/mergeWait'
import { MergeWaitNotice, useChecksRerun, useMergeWait } from '../../../components/MergeWaitNotice'
import { confirmMergeWithoutReview, useMergeWithoutReview } from '../../../components/MergeWithoutReview'
import { showError } from '../../../runtime/toast'
import { PickSheet } from '../../../components/PickSheet'
import { useHostConnecting } from '../../../components/HostUnreachable'

const METHOD_LABEL: Record<MergeMethod, string> = {
  squash: 'Squash and merge',
  merge: 'Create a merge commit',
  rebase: 'Rebase and merge',
}

/** The icon each next step leads with in the action bar. */
const STEP_ICON: Partial<Record<PullRequestNextStep, LucideIcon>> = {
  merge: GitMerge,
  'fix-checks': Wrench,
  'resolve-conflicts': RotateCcw,
  'update-branch': RotateCcw,
  'address-comments': MessageSquare,
  'mark-ready': CircleCheck,
  review: Bot,
}

/** The menu's way into each picker on the Overview. */
const PEOPLE_MENU = {
  reviewers: { label: 'Reviewers…', icon: Users, symbol: 'person.2' },
  labels: { label: 'Labels…', icon: Tag, symbol: 'tag' },
  assignees: { label: 'Assignees…', icon: UserPlus, symbol: 'person.badge.plus' },
  milestone: { label: 'Milestone…', icon: Flag, symbol: 'flag' },
} as const satisfies Record<PullRequestPickerKind, { label: string; icon: LucideIcon; symbol: string }>

/** One entry of the pull request's menu: the native header menu on iOS, a sheet elsewhere. */
interface MenuEntry {
  key: string
  label: string
  icon: LucideIcon
  symbol: HeaderMenuAction['icon']
  section: 'state' | 'people' | 'link' | 'end'
  destructive?: boolean
  run: () => void
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const rawId = (id: string) => id.slice(id.indexOf(':') + 1)

/**
 * One pull request in full, as the desktop shows it: where it stands, what the agent drafted for it, its open review
 * threads, and every action from opening it in a thread to merging it. A view-only device sees it all and changes nothing.
 */
export default function PullRequestScreen() {
  const say = useSay()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const inPane = useInDetailPane()
  const latestStore = useLatestStore()
  const { c } = useTheme()
  // Opened from a thread (`id`), or from the Pull requests page with the host and project it was listed under.
  const params = useLocalSearchParams<{
    id?: string
    computer?: string
    project?: string
    repoId: string
    url: string
    /** Opened to ask someone to review it, so the reviewers come up first. */
    ask?: string
    /** Opened by Merge on a report card, so the merge choices come up. */
    merge?: string
  }>()
  const { repoId, url } = params
  const chat = useChat(params.id)
  const store = useStore()
  const computerId = chat?.computerId ?? params.computer ?? ''
  // A repository in no project (`outside:owner/repo`) is listed under no project; the host reads it through the
  // service's account alone and ignores the context, which only has to be well formed.
  const taskId = chat?.taskId ?? (params.computer ? `project:${params.project ?? ''}` : '')
  const projectId = chat?.projectId ? rawId(chat.projectId) : params.project || null
  const outside = outsideRepository(repoId)
  // A project here has the repository, but the account it uses cannot read it now.
  const heldBy = outside
    ? pullRequestCopy.read(computerId, 'forge.allPullRequests', false, false)?.find((entry) => entry.repoId === repoId)
        ?.heldBy
    : undefined
  // The person's own review: line comments waiting to go out together, kept as a draft so leaving the pull request
  // or closing the app never loses them.
  const draftKey = reviewDraftKey(computerId, url)
  const pending = readReviewDraft(store.drafts[draftKey])
  const setPending = (change: (current: PendingComment[]) => PendingComment[]) =>
    store.setDraft(draftKey, writeReviewDraft(change(readReviewDraft(store.drafts[draftKey]))))
  const computer = store.computers.find((pc) => pc.id === computerId)
  const online = store.isOnline(computerId)
  const hostConnecting = useHostConnecting(computerId)
  // The other hosts whose checkout lists this pull request, from what this phone kept of each host's list.
  const hostChoices = pullRequestHostChoices(
    store.computers.flatMap((pc) =>
      [false, true].map((closed) => ({
        host: pc.id,
        repositories: pullRequestCopy.read(pc.id, 'forge.allPullRequests', closed, false) ?? [],
      })),
    ),
    url,
    computerId,
    (host) => store.isOnline(host),
  )
  // Offline, the screen reads from what this phone kept, and nothing is sent until the host is back.
  const canWrite = canWriteHost(computer) && online
  // What this phone last read of this pull request, so the screen opens on it and then reads again.
  const [kept] = useState(() => {
    if (!computerId || !taskId) return null
    const read = pullRequestCopy.read
    const open = read(computerId, 'forge.pullRequests', taskId, repoId, false, false)
    const inOpen = open?.pullRequests.find((entry) => entry.url === url)
    const own = inOpen ? open : read(computerId, 'forge.pullRequestByUrl', taskId, repoId, url)
    const lists = [
      own,
      // The list it was opened from already has it, so its header is here while its repository's own list is read.
      ...[false, true].map((closed) =>
        read(computerId, 'forge.allPullRequests', closed, false)?.find((entry) => entry.repoId === repoId),
      ),
    ]
    const list = lists.find((entry) => entry?.pullRequests.some((pull) => pull.url === url)) ?? null
    return {
      listed: !!inOpen,
      list,
      pr: list?.pullRequests.find((entry) => entry.url === url) ?? null,
      batch: read(computerId, 'forge.drafts', url) ?? null,
      threads: read(computerId, 'forge.reviewThreads', taskId, repoId, url) ?? null,
      description: read(computerId, 'forge.pullRequestDescription', taskId, repoId, url) ?? null,
      timeline: read(computerId, 'forge.pullRequestTimeline', taskId, repoId, url) ?? null,
      files: read(computerId, 'forge.pullRequestFiles', taskId, repoId, url) ?? null,
    }
  })
  const [list, setList] = useState<PullRequestList | null>(kept?.list ?? null)
  const [readPr, setPr] = useState<PullRequestSummary | null>(kept?.pr ?? null)
  const [batch, setBatch] = useState<PullRequestDraftBatch | null>(kept?.batch ?? null)
  const [readThreads, setThreads] = useState<PullRequestThread[] | null>(kept?.threads ?? null)
  // What was just done here shows at once, over what was last read.
  const overlaid = writePlace(computerId, url)
  const shownWritesNow = useShownWrites()
  const pr = readPr && pullRequestWithWrites(readPr, shownWritesNow, overlaid)
  const conflicts = pr?.mergeable === 'conflicts'
  const resolving = conflicts ? list?.resolving?.[url] : undefined
  const viewer = list?.viewer ?? null
  const threads = readThreads && threadsWithWrites(readThreads, shownWritesNow, overlaid, viewer)
  const [threadsError, setThreadsError] = useState<string | null>(null)
  const [description, setDescription] = useState<string | null>(kept?.description ?? null)
  const [files, setFiles] = useState<FilesRead | null>(kept?.files ?? null)
  const [tab, setTab] = useState<'overview' | 'files' | 'guide'>('overview')
  // A link to one of this pull request's files opens Files changed at that file.
  const [focusFile, setFocusFile] = useState<{ path: string; key: number } | null>(null)
  useEffect(() => {
    if (tab !== 'files') setFocusFile(null)
  }, [tab])
  const [timeline, setTimeline] = useState<PullRequestTimelineEvent[] | null>(kept?.timeline ?? null)
  // Kept data shows at once; a pull request this phone never read is loading until the host has answered about it.
  const [one, setOne] = useState<OneRead>(UNREAD)
  const opening = pullRequestOpening(pr ?? undefined, one)
  const inList = useRef(!!kept?.listed)
  const [refreshing, setRefreshing] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [merging, setMerging] = useState(params.merge === '1')
  const [people, setPeople] = useState<PullRequestPickerKind | null>(params.ask === 'reviewers' ? 'reviewers' : null)
  const [revision, setRevision] = useState(0)
  const clearPeople = useCallback(() => setPeople(null), [])
  const [notice, setNotice] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  const [threadFilter, setThreadFilter] = useState<ReviewThreadFilter>('open')
  const [threadOrder, setThreadOrder] = useState<'newest' | 'oldest'>('newest')
  // The person's own thread comment being edited in place.
  const [editingComment, setEditingComment] = useState<{ id: string; body: string } | null>(null)
  // The line being commented on (or the pending comment being edited), and the Finish review sheet.
  const [commenting, setCommenting] = useState<{
    path: string
    line: number
    startLine?: number
    id?: string
    body?: string
  } | null>(null)
  // Loaded while a comment is being written: shown once it is done, so its line never moves under it.
  const [waitingFiles, setWaitingFiles] = useState<{ read: FilesRead | null } | null>(null)
  const shownNow = useRef({ files, commenting })
  shownNow.current = { files, commenting }
  const showFiles = (value: FilesRead | null) => {
    const before = shownNow.current.files
    shownNow.current.files = value
    pullRequestCopy.keep(computerId, 'forge.pullRequestFiles', value, taskId, repoId, url)
    setFiles(value)
    setWaitingFiles(null)
    // The person's comments stay on the code they were written on.
    if (before && value && pending.length) setPending((current) => carryComments(before.files, value.files, current))
  }
  const showLatest = useRef(showFiles)
  showLatest.current = showFiles
  const reads = useMemo(
    () =>
      filesReads(() => store.invoke(computerId, 'forge.pullRequestFiles', taskId, repoId, url), {
        shown: () => shownNow.current.files,
        show: (value) => (shownNow.current.commenting ? setWaitingFiles({ read: value }) : showLatest.current(value)),
        head: (head) => setPr((current) => current && { ...current, headCommit: head }),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the store's invoke is stable for a host
    [computerId, taskId, repoId, url],
  )
  useEffect(() => {
    if (!commenting && waitingFiles) showLatest.current(waitingFiles.read)
  }, [commenting, waitingFiles])
  const [finishing, setFinishing] = useState(false)
  const [choosingHost, setChoosingHost] = useState(false)
  const [linkMenu, setLinkMenu] = useState(false)
  const [reviewError, setReviewError] = useState<string | null>(null)

  // Only the newest read shows; one it replaced may answer later with what was true before.
  const turn = useRef(0)
  /** Reads every part of the pull request at once, each shown when it arrives; gives back its row (see `readPullRequest`). */
  const read = useCallback(
    async (force: boolean): Promise<PullRequestSummary | undefined | null> => {
      if (!computerId || !taskId) return null
      const mine = ++turn.current
      const now = () => mine === turn.current
      const keep = pullRequestCopy.keep
      const part = <T,>(ask: Promise<T>, show: (value: T) => void, failed: (error: unknown) => void = () => {}) =>
        ask.then(
          (value) => now() && show(value),
          (e: unknown) => now() && failed(e),
        )
      // A part that cannot be read keeps what was shown; the threads say why.
      const parts = [
        part(store.invoke(computerId, 'forge.drafts', url), (value) => {
          keep(computerId, 'forge.drafts', value, url)
          setBatch(value)
        }),
        part(
          store.invoke(computerId, 'forge.reviewThreads', taskId, repoId, url),
          (value) => {
            keep(computerId, 'forge.reviewThreads', value, taskId, repoId, url)
            setThreadsError(null)
            setThreads(value)
          },
          (e) => setThreadsError(message(e)),
        ),
        part(store.invoke(computerId, 'forge.pullRequestDescription', taskId, repoId, url), (value) => {
          keep(computerId, 'forge.pullRequestDescription', value, taskId, repoId, url)
          setDescription(value)
        }),
        part(store.invoke(computerId, 'forge.pullRequestTimeline', taskId, repoId, url), (value) => {
          keep(computerId, 'forge.pullRequestTimeline', value, taskId, repoId, url)
          setTimeline(value)
        }),
      ]
      void reads.offer().catch(() => {})
      // The phone slept or the network changed: the page stays as it is while the host is asked again.
      const online = () => latestStore().isOnline(computerId)
      const steady = <T,>(ask: () => Promise<T>) =>
        throughDrops(ask, { live: now, dropped: (e) => !online() || systemErrorKind(e) === 'offline' })
      const whole = (closed: boolean, skipCache: boolean) =>
        store.invoke(computerId, 'forge.pullRequests', taskId, repoId, closed, skipCache)
      setOne((current) => ({ ...current, reading: true }))
      const began = Date.now()
      const row = await readPullRequest(
        url,
        inList.current,
        () =>
          steady(async () => {
            // When the service cannot answer a forced read, the host's kept list still shows.
            const next = force ? await whole(false, true).catch(() => whole(false, false)) : await whole(false, false)
            keep(computerId, 'forge.pullRequests', next, taskId, repoId, false, false)
            return next
          }),
        () =>
          steady(async () => {
            const next = await readOnePullRequest(
              url,
              () => store.invoke(computerId, 'forge.pullRequestByUrl', taskId, repoId, url),
              () => whole(true, true),
            )
            keep(computerId, 'forge.pullRequestByUrl', next, taskId, repoId, url)
            return next
          }),
        (answer) => {
          if (!now()) return
          // Read alone, it is in no list: the next read asks for it by its link at once.
          inList.current = !!answer.pr && !answer.one.data
          if (answer.list) setList(answer.list)
          // The lists this screen was opened from say what it just read, without a read of their own.
          for (const from of [answer.list, answer.one.fresh ? answer.one.data : null]) {
            const read = from?.pullRequests.find((entry) => entry.url === url)
            if (read) readRows.add({ host: computerId, pr: read, viewer: from?.viewer ?? null, at: began })
          }
          if (answer.pr) {
            setPr(answer.pr)
            setError(null)
          } else if (pullRequestOpening(undefined, answer.one).kind === 'missing') setPr(null)
          setOne(answer.one)
        },
      )
      await Promise.all(parts)
      return row
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the store's invoke is stable for a host
    [computerId, taskId, repoId, url],
  )
  useEffect(() => {
    void read(false)
    if (!computerId) return
    // Drafts arrive while the agent works; the host announces them with the thread lists. Only the drafts are read
    // again: every workspace change re-reading the pull request would spend the service's rate limit.
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = store.subscribe(computerId, (...[channel]) => {
      if (channel !== 'workspace:changed') return
      clearTimeout(timer)
      timer = setTimeout(
        () =>
          void store.invoke(computerId, 'forge.drafts', url).then(
            (drafts) => {
              pullRequestCopy.keep(computerId, 'forge.drafts', drafts, url)
              setBatch(drafts)
            },
            () => {},
          ),
        400,
      )
    })
    return () => {
      clearTimeout(timer)
      off()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- subscribes once per host and pull request
  }, [read, computerId])

  useHostChanges(computerId, ['forge:changed'], () => void read(false))
  // The host is back after a read that could not reach it.
  const unread = !!one.error
  useEffect(() => {
    if (online && unread) void read(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only coming back online reads again, not each failure
  }, [online, read])
  const held = useMergeWait(computerId, taskId, repoId, url)
  const { rerun, cancel: cancelRerun } = useChecksRerun(computerId, taskId, repoId, url)

  // While the files are read, the list is asked every minute (the host keeps it, so this costs the service nothing
  // extra) for the head, so newer commits are offered without swapping the diff.
  useEffect(() => {
    if (tab !== 'files' || !online || !computerId || !taskId) return
    const timer = setInterval(() => {
      void store.invoke(computerId, 'forge.pullRequests', taskId, repoId, false, false).then(
        (next) => {
          const found = next.pullRequests.find((entry) => entry.url === url)
          if (found) setPr(found)
        },
        () => {},
      )
    }, 60_000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the store's invoke is stable for a host
  }, [tab, online, computerId, taskId, repoId, url])
  const latestHead = pr?.headCommit
  const moved = headMoved(files?.head, latestHead)
  const loadedHead = files?.head
  // Kept with the heads it counts between, so going offline does not lose it.
  const span = `${loadedHead}..${latestHead}`
  const [counted, setCounted] = useState<{ span: string; count: number | null } | null>(null)
  const uncounted = counted?.span !== span
  useEffect(() => {
    if (!moved || !loadedHead || !latestHead || !online || !uncounted) return
    let live = true
    void store.invoke(computerId, 'forge.newCommits', taskId, repoId, url, loadedHead, latestHead).then(
      (count) => live && setCounted({ span, count }),
      () => {},
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the store's invoke is stable for a host
  }, [moved, span, online, uncounted])
  const [loadingCommits, setLoadingCommits] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const loadNewCommits = async () => {
    setLoadingCommits(true)
    setLoadError(null)
    try {
      await reads.load()
    } catch (e) {
      setLoadError(message(e))
    } finally {
      setLoadingCommits(false)
    }
  }
  const newCommits: NewCommits | null = moved
    ? {
        count: uncounted ? null : counted.count,
        loading: loadingCommits,
        error: loadError,
        offline: online ? null : (computer?.name ?? computerId),
        connecting: hostConnecting,
        onLoad: () => void loadNewCommits(),
      }
    : null
  // GitHub keeps the account's viewed ticks: set there, read back with the files, shown at once while sent.
  const [viewedChoices, setViewedChoices] = useState<{ read: FilesRead | null; choices: Map<string, boolean> }>({
    read: files,
    choices: new Map(),
  })
  const choicesNow = viewedChoices.read === files ? viewedChoices.choices : new Map<string, boolean>()
  const chooseViewed = (path: string, viewed: boolean | null) =>
    setViewedChoices((current) => {
      const next = new Map(current.read === files ? current.choices : [])
      if (viewed === null) next.delete(path)
      else next.set(path, viewed)
      return { read: files, choices: next }
    })
  // Elsewhere than GitHub (and on a device that may only view it there), the host keeps the ticks.
  const onService = !!files && viewedOnService(files.files)
  const { viewedMarks, markViewed } = useViewedFiles(computerId, `pull-request:${url}`)
  const fileViewed = (file: PullRequestFile) =>
    onService ? viewedNow(file, choicesNow) : viewedMarks.has(viewedKey(file))
  const setFileViewed = (file: PullRequestFile, viewed: boolean) => {
    if (!onService) return markViewed(viewedKey(file), viewed)
    chooseViewed(file.path, viewed)
    store.invoke(computerId, 'forge.setFileViewed', taskId, repoId, url, file.path, viewed).catch((e: unknown) => {
      chooseViewed(file.path, null)
      setError(message(e))
    })
  }
  const pullToRefresh = async () => {
    setRefreshing(true)
    await read(true)
    setRefreshing(false)
  }

  /** Whether the work went through, so a sheet that started it stays open on its error instead of losing its input. */
  const run = async (
    label: string,
    work: () => Promise<unknown>,
    changes: 'pull-request' | 'threads' | PullRequestWrite = 'pull-request',
  ) => {
    if (!canWrite) return false
    setBusy(label)
    setError(null)
    // A write on the pull request shows at once; the service refusing it puts back what was shown.
    const hide = typeof changes === 'object' ? shownWrites.show(overlaid, changes) : null
    try {
      await work()
      // Starting or briefing a thread changes nothing on the service, and the screen moves to that thread. A write
      // already shows; the host cleared its cache for it, so the read behind it needs no force.
      if (changes === 'pull-request') await read(true)
      // It stays shown until the service's list has it, which can take some seconds longer than the write itself.
      else if (typeof changes === 'object')
        void untilListed(async (again) => {
          const row = await read(again)
          return row !== null && readHasWrite(row, changes)
        }).finally(() => hide?.())
      setRevision((value) => value + 1)
      return true
    } catch (e) {
      hide?.()
      setError(message(e))
      return false
    } finally {
      setBusy(null)
    }
  }
  const act = (action: PullRequestAction) =>
    run(action.kind, () => store.invoke(computerId, 'forge.pullRequestAction', taskId, repoId, url, action), {
      kind: 'action',
      action,
    })
  /**
   * The person's own actions go through the call an agent's card posts with. A reply, a thread's status or a comment's
   * edit shows at once and is confirmed by reading the threads again, not the whole pull request list, which waits on
   * many more of the service's calls.
   */
  const write = async (label: string, change: PullRequestWrite) => {
    const send = () => store.invoke(computerId, 'forge.pullRequestWrite', taskId, repoId, url, change)
    if (!threadWrite(change)) return run(label, send, change)
    if (!canWrite) return false
    setError(null)
    const hide = shownWrites.show(overlaid, change)
    try {
      await send()
    } catch (e) {
      hide()
      setError(message(e))
      return false
    }
    // It stays shown until the threads read after it are here.
    void store
      .invoke(computerId, 'forge.reviewThreads', taskId, repoId, url)
      .then(
        (value) => {
          pullRequestCopy.keep(computerId, 'forge.reviewThreads', value, taskId, repoId, url)
          setThreads(value)
          setThreadsError(null)
        },
        () => {},
      )
      .finally(hide)
    if (change.kind === 'reply' || change.kind === 'replies')
      void store.invoke(computerId, 'forge.drafts', url).then(
        (drafts) => {
          pullRequestCopy.keep(computerId, 'forge.drafts', drafts, url)
          setBatch(drafts)
        },
        () => {},
      )
    setRevision((value) => value + 1)
    return true
  }

  /** The service updates the branch when it can; otherwise the host merges the base in, or gives it to an agent. */
  const updateBranch = () =>
    run(
      'update-branch',
      async () => {
        setNotice(null)
        const result = await store.invoke(
          computerId,
          'forge.updateBranch',
          taskId,
          repoId,
          url,
          store.defaults[computerId] ?? DEFAULT_AGENT_SETTINGS,
        )
        // Its button now names that thread; a new one is not in the lists yet.
        if (result.where === 'thread' && result.taskId)
          return void (await store.refresh(computerId, new Set([result.taskId])).catch(() => {}))
        // An older host leaves the merge stopped in the thread's checkout for the person.
        if (result.conflicts && result.taskId) {
          setNotice(
            say(
              '{0} files have conflicts. Choose a side for each in Source Control → Merge changes, then continue the merge.',
              { 0: result.conflicts },
            ),
          )
          // The merge stopped in that thread's checkout: its Source Control lists the files to choose a side for.
          await store.refresh(computerId, new Set([result.taskId])).catch(() => {})
          router.push({
            pathname: '/chat/[id]/scm',
            params: { id: store.resolveChat(computerId, result.taskId) },
          })
        } else if (result.pushed) setNotice(say('The base branch was merged in and pushed.'))
      },
      conflicts ? 'pull-request' : { kind: 'action', action: { kind: 'update-branch' } },
    )

  const openTask = (hostTaskId: string) =>
    router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(computerId, hostTaskId) } })

  const openThread = (purpose: 'work' | 'review') =>
    run(
      purpose,
      async () => {
        if (!projectId) throw new Error(say('This checkout is not part of a repository in Ramu.'))
        const started = await openPullRequestThread(store.invoke, {
          computerId,
          taskId,
          projectId,
          repoId,
          url,
          purpose,
          // A new thread starts on the host's default model step, as New thread does.
          settings: store.defaults[computerId] ?? DEFAULT_AGENT_SETTINGS,
        })
        // Only the new thread is read: the rest of the host has not changed.
        await store.refresh(computerId, new Set([started])).catch(() => {})
        openTask(started)
      },
      'threads',
    )

  /**
   * Opens a pull request reverting this merged one. A revert that conflicts goes on in a new thread on its branch, which
   * opens; a permission the account lacks is named.
   */
  const revert = () =>
    run('revert', async () => {
      setNotice(null)
      if (!projectId) throw new Error(say('This checkout is not part of a repository in Ramu.'))
      const outcome = await store.invoke(
        computerId,
        'thread.beginRevert',
        taskId,
        repoId,
        url,
        projectId,
        store.defaults[computerId] ?? DEFAULT_AGENT_SETTINGS,
      )
      const [text, values] = revertOutcomeText(outcome)
      setNotice(say(text, values))
      if (outcome.kind === 'conflicts' && outcome.taskId) {
        await store.refresh(computerId, new Set([outcome.taskId])).catch(() => {})
        openTask(outcome.taskId)
      }
    })

  /** Hands the open review threads to the thread working on this pull request, as one round; the host picks it. */
  const sendThreadsToAgent = (threadTaskId: string, kind: 'checks' | 'reviews' = 'reviews') =>
    run(
      kind,
      async () => {
        try {
          const { taskId: working } = await store.invoke(
            computerId,
            kind === 'checks' ? 'forge.fixChecks' : 'forge.addressReviews',
            taskId,
            repoId,
            url,
            store.defaults[computerId] ?? DEFAULT_AGENT_SETTINGS,
          )
          if (working) {
            await store.refresh(computerId, new Set([working])).catch(() => {})
            openTask(working)
          }
          return
        } catch (error) {
          if (!(error instanceof Error && /\bUnknown method /.test(error.message))) throw error
        }
        // An older host only knows the pull request of the thread's own branch.
        const sessionId = await store.invoke(computerId, 'forge.sendFeedback', threadTaskId, repoId, kind)
        if (!sessionId) {
          const prompt = await store.invoke(computerId, 'forge.pullRequestFeedback', threadTaskId, repoId, kind)
          const session = (await store.invoke(computerId, 'agent.list', threadTaskId)).findLast(
            (entry) => !entry.parentId,
          )
          if (!session) throw new Error(say('Open the thread and start its agent first.'))
          await store.invoke(computerId, 'agent.submit', session.id, prompt, 'queue', [], [])
        }
        openTask(threadTaskId)
      },
      'threads',
    )

  const confirmClose = (number: number) =>
    Alert.alert(
      say('Close pull request #{0}?', { 0: number }),
      say('It can be reopened later. Its branch and threads stay.'),
      [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Close pull request'), style: 'destructive', onPress: () => void act({ kind: 'close' }) },
      ],
    )

  const linked = list?.threads?.[url] ?? []
  const service = pullRequestService(url, list?.service)
  const number = pr?.number ?? (Number(/\/(\d+)\/?$/.exec(url)?.[1]) || null)
  const thread = linked.at(-1)
  const open = pr?.state === 'open'
  const mine = pr?.group === 'mine'
  const openThreads = (threads ?? []).filter((entry) => !entry.resolved)
  // The threads were read after the list, so what they say is the newer word.
  const current = pr && threads ? withThreadAnswers(pr, threads) : pr
  const review = current && reviewTurn(current)
  const askAgain = current && canWrite ? reviewersToAskAgain(service, current) : []
  const row = current && {
    pr: current,
    stage: pullRequestStage(current, { draftsReady: draftsReady(batch) }),
    stacked: stackedPullRequests(list?.pullRequests ?? []).has(current.url),
  }
  // One search in the navigation bar narrows whichever tab is showing: review threads, or the changed files.
  const [search, setSearch] = useState('')
  const shownThreads = shownReviewThreads(threads ?? [], threadFilter, threadOrder, search)
  const unplaced = unplacedText(pending)
  const shownFiles = files ? files.files.filter((file) => matchesPullRequestFile(file, search)) : []
  const suggested = row ? readinessStep(pullRequestNextStep(row), !!outside) : 'none'
  // Ramu already holds the merge; its notice offers Cancel.
  // The merge already waits: its notice offers Cancel, and the step for what holds it.
  const step = held.wait?.state === 'waiting' && offeredByMergeWait(suggested, held.wait) ? 'none' : suggested
  // While Ramu holds the merge there is nothing more to ask for; cancelling brings the button back.
  const mergeOffer =
    pr && held.wait?.state !== 'waiting'
      ? pullRequestMergeOffer(pr, held.holds || supportsPullRequest(service, 'auto-merge'))
      : 'none'
  const mergeTitle = mergeOffer === 'when-ready' ? say('Merge when ready…') : say('Merge…')
  // Submitting a review works from any tab on an open writable pull request; line comments need a service that takes them.
  const canFinishReview = !!pr && open && canWrite
  const canReview = canFinishReview && supportsPullRequest(service, 'line-comment')
  const openFinishReview = () => {
    setReviewError(null)
    setFinishing(true)
  }
  const finishReviewLabel = pending.length ? say('Finish review · {0}', { 0: pending.length }) : say('Finish review')

  const submitReview = async (verdict: ReviewVerdict, body: string) => {
    if (!canWrite) return
    setBusy('submit-review')
    setReviewError(null)
    const sent = reviewToSend(body, pending)
    // The review shows as given at once, so the screen stops saying it is owed; a refusal puts back what was shown.
    const hide = shownWrites.show(overlaid, { kind: 'review', verdict, body: sent.body, comments: [] })
    try {
      await store.invoke(computerId, 'forge.submitReview', taskId, repoId, url, {
        verdict,
        ...sent,
        ...(files?.head ? { head: files.head } : {}),
      })
      setPending(() => [])
      setFinishing(false)
      void read(true).finally(hide)
      setRevision((value) => value + 1)
    } catch (e) {
      hide()
      // The sheet stays open on its error, keeping the summary and line comments.
      setReviewError(message(e))
    } finally {
      setBusy(null)
    }
  }

  /** A repository in no project is cloned on the host and added as one; the folder screen picks where it goes. */
  const cloneAsProject = () => {
    if (!outside) return
    store.select(computerId)
    // The pull request's own service host, so a clone address the host's account cannot find still points there.
    const forge = forgeRepoOf(url)?.host
    const place = outsidePlace(repoId)
    router.push({
      pathname: '/folders',
      params: {
        clone: outside,
        ...(forge ? { forge } : {}),
        ...(place ? { cloneUrl: outsideCloneUrl(place) } : {}),
      },
    })
  }
  // A clone of it already on the host is connected instead of cloned again. Until the host has looked for clones,
  // neither that nor connecting one chosen by hand is offered.
  const origin = forgeRepoOf(url)?.host ?? 'github.com'
  const [checkouts, setCheckouts] = useState<FoundCheckout[] | null>(null)
  const [connecting, setConnecting] = useState(false)
  useEffect(() => {
    setCheckouts(null)
    if (!outside || !online) return
    let live = true
    void store.invoke(computerId, 'folders.findCheckouts', outside, origin).then(
      (found) => live && setCheckouts(found),
      () => {},
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows the host and repository; `store` changes on every update
  }, [computerId, online, outside, origin])
  const connectCheckout = async (path: string | null) => {
    if (!path || !outside || connecting) return
    setConnecting(true)
    try {
      const connected = await store.invoke(computerId, 'folders.connectCheckout', path, outside, origin)
      await store.refresh(computerId)
      // The same pull request, now its project's, so it can be worked on.
      router.replace({
        pathname: '/pull-request',
        params: { computer: computerId, project: connected.project.id, repoId: connected.repository.id, url },
      })
    } catch (e) {
      Alert.alert(say('Use an existing clone'), message(e))
    } finally {
      setConnecting(false)
    }
  }
  const cloneRun = useClone(computerId)
  /**
   * Reviews it with an agent though no project holds it: a clone already here, or a new one where the host keeps its
   * projects, becomes one first. Asked before anything is cloned or added.
   */
  const reviewOutside = async () => {
    if (!outside || !checkouts || connecting) return
    const existing = checkouts[0]
    setConnecting(true)
    try {
      let folder: { parent: string; name: string } | null = null
      if (!existing) {
        const parent = await store.invoke(computerId, 'projects.defaultParent')
        // A folder not made yet has nothing in it to clash with.
        const taken = await store.invoke(computerId, 'folders.list', parent).then(
          (listing) => listing.folders.map((entry) => entry.name),
          () => [],
        )
        folder = { parent, name: freeFolderName(cloneFolderName(outside), taken) }
      }
      const agreed = await new Promise<boolean>((resolve) =>
        Alert.alert(
          say('Review {0} with an agent?', { 0: outside }),
          [
            folder
              ? say('Clones it into {0}, in a folder named {1}, and adds it.', {
                  0: folder.parent,
                  1: folder.name,
                })
              : existing?.project
                ? say('Uses the clone in {0}, in {1}.', { 0: existing.path, 1: existing.project })
                : say('Adds the clone in {0}.', { 0: existing?.path ?? '' }),
            say(OUTSIDE_REVIEW_NOTE),
          ].join('\n\n'),
          [
            { text: say('Cancel'), style: 'cancel', onPress: () => resolve(false) },
            { text: folder ? say('Clone and review') : say('Add and review'), onPress: () => resolve(true) },
          ],
          { cancelable: true, onDismiss: () => resolve(false) },
        ),
      )
      if (!agreed) return
      let path = existing?.path
      if (folder) {
        const found = await store.invoke(computerId, 'forge.searchRepositories', outside).catch(() => [])
        path = await cloneRun.run(folder.parent, folder.name, repositoryCloneUrl(outside, found, origin))
      }
      const connected = await store.invoke(computerId, 'folders.connectCheckout', path!, outside, origin)
      // Connected either way, so a review that did not start can be tried again from its project.
      router.setParams({ project: connected.project.id, repoId: connected.repository.id })
      const started = await openPullRequestThread(store.invoke, {
        computerId,
        taskId: `project:${connected.project.id}`,
        projectId: connected.project.id,
        repoId: connected.repository.id,
        url,
        purpose: 'review',
        settings: { ...(store.defaults[computerId] ?? DEFAULT_AGENT_SETTINGS), access: 'edits' },
      })
      await store.refresh(computerId, new Set([started])).catch(() => {})
      openTask(started)
    } catch (e) {
      Alert.alert(say('Review with agent'), message(e))
    } finally {
      setConnecting(false)
    }
  }
  const chooseCheckout = () =>
    void pickFolder(() =>
      router.push({ pathname: '/folders', params: { purpose: 'checkout', computer: computerId } }),
    ).then(connectCheckout)
  /** The Overview's one action, as on the desktop: fixes go to the thread on it, or a new one catches up first. */
  const takeStep = () => {
    if (step === 'merge') setMerging(true)
    else if (step === 'resolve-conflicts' || step === 'update-branch') void updateBranch()
    else if (step === 'mark-ready') void act({ kind: 'ready' })
    else if (step === 'review') void openThread('review')
    else if (step === 'fix-checks' || step === 'address-comments')
      void (thread
        ? sendThreadsToAgent(thread.taskId, step === 'fix-checks' ? 'checks' : 'reviews')
        : openThread('work'))
  }

  // Links in the description, comments and threads open what they point at here when the app has it: this pull
  // request's files, another pull request it lists, an issue, or a file or folder in this repository's checkout.
  const openLink = (href: string) => {
    const browser = () => (issueLinkOf(href) ? openIssueLink(latestStore(), router, href, say) : void openOutside(href))
    const link = pr ? parseForgeLink(href, { url: pr.url, ref: pr.headBranch }) : null
    const own = pr ? forgeRepoOf(pr.url) : null
    if (!pr || !link || !own) return browser()
    const sameRepo = sameForgeRepo(link.repo, own.repo)
    if (link.kind === 'pull' && sameRepo && link.number === pr.number) {
      setTab('files')
      const target =
        link.anchor && files
          ? diffAnchorFile(
              link.anchor,
              files.files.map((file) => file.path),
            )
          : null
      if (target) setFocusFile({ path: target.path, key: Date.now() })
      return
    }
    // Another pull request: the service's page when this phone's setting says so.
    if (link.kind === 'pull' && pullRequestLinksFrom(latestStore().drafts[PULL_REQUEST_LINKS_DRAFT]) === 'service')
      return browser()
    if (link.kind === 'pull') {
      for (const closed of [false, true])
        for (const listed of pullRequestCopy.read(computerId, 'forge.allPullRequests', closed, false) ?? []) {
          const found = listed.pullRequests.find((entry) => {
            const theirs = forgeRepoOf(entry.url)
            return entry.number === link.number && !!theirs && sameForgeRepo(theirs.repo, link.repo)
          })
          if (found)
            return router.push({
              pathname: '/pull-request',
              params: { computer: computerId, project: listed.projectId, repoId: listed.repoId, url: found.url },
            })
        }
      if (sameRepo)
        return router.push({
          pathname: '/pull-request',
          params: {
            computer: computerId,
            project: projectId ?? '',
            repoId,
            url: pr.url.replace(/\d+(?=\/?$)/, String(link.number)),
          },
        })
      return browser()
    }
    // A repository in no project has no checkout on the host to read files from.
    if ((link.kind === 'file' || link.kind === 'folder') && sameRepo && !outside && taskId) {
      if (link.kind === 'file')
        return router.push({
          pathname: '/file',
          params: {
            computer: computerId,
            ctx: taskId,
            repoId,
            path: link.path,
            ...(link.line ? { line: String(link.line) } : {}),
          },
        })
      return router.push({
        pathname: '/explorer',
        params: { computer: computerId, ctx: taskId, repoId, path: link.path, revealId: String(Date.now()) },
      })
    }
    browser()
  }
  const linkRef = useRef(openLink)
  linkRef.current = openLink
  const references = useMemo<ReferenceActions>(
    () => ({
      openUrl: (url) => linkRef.current(url),
      openFile: (href) => linkRef.current(href),
      linkMenu: (url) =>
        openLinkMenu(url, {
          openPullRequest: (link) => openPullRequestLink(latestStore(), router, computerId, link, say),
          openIssue: (link) => openIssueLink(latestStore(), router, link, say),
        }),
    }),
    [computerId, latestStore, router, say],
  )

  // The bar's one prominent action: finishing the review (on Files changed, when line comments wait, or when no other
  // step is ahead of it), the next step, cloning a repository no project holds, then merging or reopening.
  const stepAction = READINESS_ACTION[step]
  const finishPrimary: PullRequestBarAction = {
    key: 'finish-review',
    icon: CheckCheck,
    title: finishReviewLabel,
    onPress: openFinishReview,
  }
  const primary: PullRequestBarAction | null = !pr
    ? null
    : canFinishReview && (tab === 'files' || pending.length > 0)
      ? finishPrimary
      : open && resolving
        ? {
            key: 'resolve-conflicts',
            icon: ThreadGlyph,
            title: say('Resolving in {0}', { 0: resolving.title }),
            onPress: () => openTask(resolving.taskId),
          }
        : open && canWrite && conflicts && busy === 'update-branch'
          ? {
              key: 'resolve-conflicts',
              icon: RotateCcw,
              title: say('Merging {0} in…', { 0: pr.baseBranch }),
              onPress: () => {},
            }
          : open && canWrite && stepAction
            ? { key: step, icon: STEP_ICON[step], title: say(stepAction), onPress: takeStep }
            : open && canWrite && outside && !heldBy
              ? { key: 'clone', icon: RepositoryGlyph, title: say('Clone'), onPress: cloneAsProject }
              : open && canWrite && mergeOffer !== 'none'
                ? { key: 'merge', icon: GitMerge, title: mergeTitle, onPress: () => setMerging(true) }
                : canFinishReview
                  ? finishPrimary
                  : pr.state === 'closed' && canWrite
                    ? {
                        key: 'reopen',
                        icon: RotateCcw,
                        title: say('Reopen'),
                        onPress: () => void act({ kind: 'reopen' }),
                      }
                    : null
  // Everything the bar's button is not, so nothing the desktop offers is out of reach; links work offline too.
  const stateEntries: (MenuEntry | null)[] =
    pr && open && canWrite
      ? [
          primary?.key !== 'finish-review'
            ? {
                key: 'finish-review',
                label: finishReviewLabel,
                icon: CheckCheck,
                symbol: 'checkmark.bubble',
                section: 'state',
                run: openFinishReview,
              }
            : null,
          primary?.key !== 'merge' && mergeOffer !== 'none'
            ? {
                key: 'merge',
                label: mergeTitle,
                icon: GitMerge,
                symbol: 'arrow.triangle.merge',
                section: 'state',
                run: () => setMerging(true),
              }
            : null,
          // Everything is answered: another round is there for when the person wants one.
          thread && mine && openThreads.length && !review?.canAddress && !batch
            ? {
                key: 'address',
                label: say('Address review comments again'),
                icon: MessageSquare,
                symbol: 'text.bubble',
                section: 'state',
                run: () => void sendThreadsToAgent(thread.taskId),
              }
            : null,
          primary?.key !== 'mark-ready' && pr.draft
            ? {
                key: 'ready',
                label: say('Ready for review'),
                icon: CircleCheck,
                symbol: 'checkmark.circle',
                section: 'state',
                run: () => void act({ kind: 'ready' }),
              }
            : null,
          primary?.key !== 'update-branch' &&
          primary?.key !== 'resolve-conflicts' &&
          !resolving &&
          (pr.mergeable === 'behind' || (pr.mergeable === 'conflicts' && !outside))
            ? {
                key: 'update',
                label: pr.mergeable === 'conflicts' ? say('Resolve conflicts') : say('Update branch'),
                icon: RotateCcw,
                symbol: 'arrow.triangle.2.circlepath',
                section: 'state',
                run: () => void updateBranch(),
              }
            : null,
          !pr.draft && supportsPullRequest(service, 'draft')
            ? {
                key: 'draft',
                label: say('Back to draft'),
                icon: PencilLine,
                symbol: 'pencil',
                section: 'state',
                run: () => void act({ kind: 'draft' }),
              }
            : null,
          pr.viewerReview && canWithdrawReview(service, mine, pr.viewerReview)
            ? {
                key: 'withdraw-review',
                label: say(withdrawReviewLabel(service, pr.viewerReview.verdict)),
                icon: RotateCcw,
                symbol: 'arrow.uturn.backward',
                section: 'state',
                run: () => void write('withdraw-review', { kind: 'withdraw-review' }),
              }
            : null,
          ...(['reviewers', 'labels', 'assignees', 'milestone'] as const)
            .filter((kind) => supportsPullRequest(service, kind))
            .map((kind): MenuEntry => ({
              key: kind,
              label: say(PEOPLE_MENU[kind].label),
              icon: PEOPLE_MENU[kind].icon,
              symbol: PEOPLE_MENU[kind].symbol,
              section: 'people',
              run: () => {
                setError(null)
                setTab('overview')
                setPeople(kind)
              },
            })),
        ]
      : []
  const menuEntries: (MenuEntry | null)[] = !pr
    ? []
    : [
        ...stateEntries,
        {
          key: 'service',
          label: say('Open on {0}', { 0: FORGE_NAMES[service] }),
          icon: ExternalLink,
          symbol: 'safari',
          section: 'link',
          run: () => void openOutside(pr.url),
        },
        {
          key: 'copy',
          label: say('Copy link'),
          icon: Copy,
          symbol: 'link',
          section: 'link',
          run: () => void copyText(pr.url),
        },
        {
          key: 'share',
          label: say('Share'),
          icon: ShareIcon,
          symbol: 'square.and.arrow.up',
          section: 'link',
          run: () => void shareContent({ url: pr.url, message: `${pr.title}\n${pr.url}` }),
        },
        pr.state === 'merged' && canWrite && !outside
          ? {
              key: 'revert',
              label: busy === 'revert' ? say('Reverting…') : say('Revert'),
              icon: Undo2,
              symbol: 'arrow.uturn.backward',
              section: 'state',
              run: () => void revert(),
            }
          : null,
        open && canWrite
          ? {
              key: 'close',
              label: say('Close pull request'),
              icon: X,
              symbol: 'xmark.circle',
              section: 'end',
              destructive: true,
              run: () => confirmClose(pr.number),
            }
          : null,
      ]
  const menu = menuEntries.filter((entry) => entry !== null)
  const sections = (['state', 'people', 'link', 'end'] as const)
    .map((section) => menu.filter((entry) => entry.section === section))
    .filter((entries) => entries.length)

  const searchBar = (
    <BottomSearch
      placement="header"
      value={search}
      onChangeText={setSearch}
      placeholder={tab === 'files' ? say('Search files and changes') : say('Search comments, people or files')}
    />
  )
  return (
    <Screen bg="canvas">
      {/* Compact, as the services' phones lead: the number, then the repository and whether the host is in reach. */}
      <Header
        title={number ? pullRequestRef(service, number) : say('Pull request')}
        name={pr ? `${pullRequestRef(service, pr.number)} ${pr.title}` : undefined}
        search
        subtitle={[
          outside ?? forgeRepoOf(url)?.repo,
          online ? null : hostConnecting ? say('Connecting…') : say('Offline'),
        ]
          .filter(Boolean)
          .join(' · ')}
        right={
          pr ? (
            <HeaderMenu
              label={say('Pull request actions')}
              onPress={() => {
                setLinkMenu(false)
                setMore(true)
              }}
              actions={menu.map((entry) => ({
                label: entry.label,
                icon: entry.symbol,
                section: entry.section,
                destructive: entry.destructive,
                onPress: entry.run,
              }))}
            />
          ) : null
        }
      />
      {/* Beside the list it is a field of the page, so it stands under the page's own header. */}
      {inPane ? searchBar : null}
      <ReferenceContext.Provider value={references}>
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{
            padding: space.l,
            paddingTop: space.s,
            gap: space.l,
            // The floating action bar sits over the page; the last content scrolls clear of it.
            paddingBottom: space.xl + ACTION_BAR_SPACE + insets.bottom,
          }}
          refreshControl={<PullRefresh refreshing={refreshing} onRefresh={() => void pullToRefresh()} />}
        >
          {opening.kind !== 'shown' ? (
            <PullRequestOpeningCard
              opening={opening}
              title={linkedTitle(chat?.pullRequest, url)}
              service={service}
              online={online}
              connecting={hostConnecting}
              onRetry={pullToRefresh}
            />
          ) : null}
          {pr && row ? (
            <>
              <PullRequestHeadline computerId={computerId} row={row} service={service} />
              {/* Where it lives: the hosting service's mark and name, which open it there, then, with several hosts, the host its thread and
                  checkout are on, marked as thread and pull request rows mark a host. With its repository on several
                  hosts, the chip moves it to another one. */}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s }}>
                <Chip
                  small
                  outside
                  lead={<BrandIcon brand={forgeBrand(service)} size={13} />}
                  label={FORGE_NAMES[service]}
                  accessibilityLabel={say('Open on {0}', { 0: FORGE_NAMES[service] })}
                  onPress={() => void openOutside(pr.url)}
                  onLongPress={() => {
                    setLinkMenu(true)
                    setMore(true)
                  }}
                />
                {store.computers.length > 1 ? (
                  <Chip
                    small
                    icon={Monitor}
                    status={computer?.status}
                    label={say('On {0}', { 0: computer?.name ?? computerId })}
                    accessibilityLabel={say('Host for this pull request')}
                    accessibilityHint={say('Its thread and checkout are on this host')}
                    chevron={hostChoices.length > 1}
                    onPress={() => hostChoices.length > 1 && setChoosingHost(true)}
                  />
                ) : null}
              </View>
              {list ? (
                <PullRequestStackCard
                  computerId={computerId}
                  taskId={taskId}
                  repoId={repoId}
                  url={url}
                  rows={list.pullRequests}
                  service={service}
                  canWrite={canWrite && !outside}
                  projectId={projectId}
                  settings={store.defaults[computerId] ?? DEFAULT_AGENT_SETTINGS}
                  onThread={openTask}
                  onOpen={(layer) =>
                    params.id
                      ? router.push({
                          pathname: '/chat/[id]/pull-request',
                          params: { id: params.id, repoId, url: layer.url },
                        })
                      : router.push({
                          pathname: '/pull-request',
                          params: { computer: computerId, project: projectId ?? '', repoId, url: layer.url },
                        })
                  }
                />
              ) : null}
              {!online && !hostConnecting ? (
                <PullRequestNote>{say('Showing what this device last read of this pull request.')}</PullRequestNote>
              ) : opening.kind === 'shown' && opening.failure !== null ? (
                <PullRequestNote icon={CircleAlert}>
                  {`${say('This may be out of date')}. ${say(readErrorKey(opening.failure), { 0: FORGE_NAMES[service] })}`}
                </PullRequestNote>
              ) : null}
              {outside && open ? (
                <PullRequestNote icon={RepositoryGlyph}>
                  {heldBy
                    ? say(HELD_ELSEWHERE, { 0: outside, 1: heldBy })
                    : say(
                        '{0} is not on this host. Review, comment and merge here; clone it, or use a clone you already have, to work on it in a thread or have an agent review it.',
                        { 0: outside },
                      )}
                </PullRequestNote>
              ) : null}
              {pr.fork && !mine && open && !outside ? (
                <PullRequestNote icon={GitFork}>
                  {say(
                    'This pull request comes from a fork. An agent can review it here, but only its author can push to it.',
                  )}
                </PullRequestNote>
              ) : null}
              {notice ? (
                <Revealed when={notice}>
                  <T size={font.control} tone="text2" accessibilityLiveRegion="polite">
                    {notice}
                  </T>
                </Revealed>
              ) : null}
              {error ? (
                <Revealed
                  when={error}
                  accessibilityLiveRegion="polite"
                  style={{
                    flexDirection: 'row',
                    gap: space.s,
                    padding: space.m,
                    borderRadius: radius.m,
                    backgroundColor: c.badWash,
                  }}
                >
                  <CircleAlert size={16} color={c.bad} style={{ marginTop: 2 }} />
                  <T size={font.control} tone="bad" style={{ flex: 1 }}>
                    {error}
                  </T>
                </Revealed>
              ) : null}

              <Segmented
                value={tab}
                onChange={setTab}
                options={[
                  { key: 'overview', label: say('Overview') },
                  { key: 'files', label: say('Files changed'), count: files?.files.length ?? 0 },
                  { key: 'guide', label: say('Guide') },
                ]}
              />

              {tab === 'overview' ? (
                <>
                  {open && held.wait ? (
                    <MergeWaitNotice
                      wait={held.wait}
                      place={{ computerId, taskId, repoId }}
                      onChanged={() => {
                        held.refresh()
                        void read(true)
                      }}
                      disabled={!canWrite}
                      onCancel={held.cancel}
                      onRetry={held.retry}
                    />
                  ) : null}
                  <PullRequestReadinessCard
                    pr={row.pr}
                    openThreads={openThreads.length}
                    step={step}
                    onRow={(key) =>
                      // Failing checks open on the service, where each check's log is.
                      key === 'checks' && pr.checks && pr.checks !== 'success'
                        ? () => void openOutside(service === 'github' ? `${pr.url}/checks` : pr.url)
                        : key === 'merge' && pr.mergeable === 'conflicts'
                          ? () => setTab('files')
                          : undefined
                    }
                    checksNote={
                      rerun
                        ? `${say(rerun.note.text, rerun.note.values)}${rerun.state === 'waiting' ? ` ${say('Keep this computer on until then.')}` : ''}`
                        : undefined
                    }
                    rowAction={(key) =>
                      key === 'checks' && canWrite && rerun?.state === 'waiting' ? (
                        <Chip
                          small
                          label={say('Cancel re-run')}
                          onPress={() => void cancelRerun().catch((e: unknown) => setError(message(e)))}
                        />
                      ) : key === 'checks' &&
                        pr.checks === 'failure' &&
                        canWrite &&
                        supportsPullRequest(service, 'rerun-checks') ? (
                        <Chip
                          small
                          icon={RefreshCcw}
                          label={busy === 'rerun' ? say('Working…') : say('Re-run')}
                          onPress={() => void write('rerun', { kind: 'rerun-checks' })}
                        />
                      ) : key === 'review' && askAgain.length ? (
                        <Chip
                          small
                          icon={Users}
                          label={busy === 'reviewers' ? say('Working…') : say('Ask to review again')}
                          accessibilityLabel={say('Ask {0} to review again', { 0: askAgain.join(', ') })}
                          onPress={() => void write('reviewers', { kind: 'reviewers', add: askAgain, remove: [] })}
                        />
                      ) : null
                    }
                  />
                  {(() => {
                    // Ways to work on it, each a row: its thread, a new one, an agent's review, a clone.
                    const rows = [
                      thread
                        ? {
                            key: 'thread',
                            icon: SquareArrowOutUpRight,
                            title: say('Open thread'),
                            help: thread.title,
                            onPress: () => openTask(thread.taskId),
                          }
                        : open && canWrite && !outside
                          ? {
                              key: 'work',
                              icon: ThreadGlyph,
                              title: busy === 'work' ? say('Starting…') : say('Open in thread'),
                              disabled: !!busy || (pr.fork && !mine),
                              onPress: () => void openThread('work'),
                            }
                          : null,
                      open && !mine && !thread && !outside && canWrite
                        ? {
                            key: 'review',
                            icon: Bot,
                            title: busy === 'review' ? say('Starting…') : say('Review with agent'),
                            help: say('Checks it out in a worktree and drafts a review for you to edit and post.'),
                            disabled: !!busy,
                            onPress: () => void openThread('review'),
                          }
                        : null,
                      open && thread && mine && openThreads.length && review?.canAddress && canWrite
                        ? {
                            key: 'reviews',
                            icon: MessageSquare,
                            title: busy === 'reviews' ? say('Starting…') : say('Address review comments'),
                            disabled: !!busy,
                            onPress: () => void sendThreadsToAgent(thread.taskId),
                          }
                        : null,
                      outside && open && !mine && canWrite && checkouts
                        ? {
                            key: 'review-outside',
                            icon: Bot,
                            title: cloneRun.running
                              ? cloneProgressText(cloneRun.progress, say)
                              : connecting
                                ? say('Starting…')
                                : say('Review with agent'),
                            help: say('Checks it out in a worktree and drafts a review for you to edit and post.'),
                            disabled: connecting,
                            onPress: () => void reviewOutside(),
                          }
                        : null,
                      cloneRun.running
                        ? { key: 'cancel-clone', icon: X, title: say('Cancel clone'), onPress: cloneRun.cancel }
                        : null,
                      ...(outside && canWrite && checkouts
                        ? [
                            ...checkouts.map((checkout) => ({
                              key: `checkout:${checkout.path}`,
                              icon: RepositoryGlyph,
                              title: say('Use existing clone in {0}', { 0: folderName(checkout.path) }),
                              help: checkout.project
                                ? say('{0} · in {1}', { 0: checkout.path, 1: checkout.project })
                                : checkout.path,
                              disabled: connecting,
                              onPress: () => void connectCheckout(checkout.path),
                            })),
                            {
                              key: 'choose-checkout',
                              icon: FolderOpen,
                              title: say('Already cloned? Choose its folder…'),
                              disabled: connecting,
                              onPress: chooseCheckout,
                            },
                          ]
                        : []),
                      outside && !heldBy && canWrite && primary?.key !== 'clone'
                        ? {
                            key: 'clone',
                            icon: RepositoryGlyph,
                            title: say('Clone {0} to this host', { 0: outside }),
                            onPress: cloneAsProject,
                          }
                        : null,
                    ].filter((row) => row !== null)
                    return rows.length ? (
                      <Card>
                        {rows.map((row, index) => (
                          <View key={row.key}>
                            {index ? <Divider {...PULL_REQUEST_WORK_DIVIDER} /> : null}
                            <PullRequestWorkRow
                              icon={row.icon}
                              title={row.title}
                              help={'help' in row ? row.help : undefined}
                              disabled={'disabled' in row ? row.disabled : undefined}
                              onPress={row.onPress}
                            />
                          </View>
                        ))}
                      </Card>
                    ) : null
                  })()}
                  {open && conflicts && canWrite && !outside && !resolving ? (
                    <T size={font.caption} tone="text2">
                      {say('Merges the base branch in and pushes. An agent takes the conflicts Ramu cannot settle')}
                    </T>
                  ) : null}
                  {/* Who reviews it, who owns it and how it is filed, each changed from a searchable sheet. */}
                  <PullRequestPeopleCard
                    computerId={computerId}
                    taskId={taskId}
                    repoId={repoId}
                    url={url}
                    canWrite={canWrite && open}
                    opening={people}
                    onOpened={clearPeople}
                    onChanged={() => void read(true)}
                  />
                  {batch ? (
                    <ReviewDrafts
                      key={`${batch.id}:${batch.kind === 'review' ? `${batch.body.length}:${batch.comments.length}:${(batch.replies ?? []).map((draft) => `${draft.threadId}${draft.outcome}${draft.reply.length}${draft.error ?? ''}`).join()}` : batch.drafts.map((draft) => `${draft.threadId}${draft.reply.length}${draft.postedId ?? ''}`).join()}`}
                      computerId={computerId}
                      batch={batch}
                      service={service}
                      readOnly={!canWrite}
                      onDone={() => void read(true)}
                    />
                  ) : null}

                  {description?.trim() ? (
                    <View style={{ gap: space.s }}>
                      <T size={font.control} weight="600" tone="text2">
                        {say('Description')}
                      </T>
                      <PullRequestMarkdown name={url} text={description} density="reply" />
                    </View>
                  ) : null}

                  {timeline?.length ? <PullRequestTimeline url={url} timeline={timeline} /> : null}

                  <PullRequestComments
                    computerId={computerId}
                    taskId={taskId}
                    repoId={repoId}
                    url={url}
                    service={service}
                    canWrite={canWrite}
                    open={open}
                    viewer={viewer}
                    revision={revision}
                  />

                  <View style={{ gap: space.s }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                      <T size={font.control} weight="600" tone="text2" style={{ flex: 1 }}>
                        {say('Review threads')}
                        {openThreads.length ? (
                          <T
                            size={font.control}
                            tone="text3"
                          >{` ${review?.left ? say('{0} left to answer', { 0: review.left }) : say('{0} unresolved', { 0: openThreads.length })}`}</T>
                        ) : null}
                      </T>
                      {/* An order, as GitHub's Overview page gives its comments. */}
                      <Chip
                        small
                        label={threadOrder === 'newest' ? say('Newest first') : say('Oldest first')}
                        onPress={() => setThreadOrder((value) => (value === 'newest' ? 'oldest' : 'newest'))}
                      />
                    </View>
                    <Segmented<ReviewThreadFilter>
                      value={threadFilter}
                      onChange={setThreadFilter}
                      options={[
                        { key: 'open', label: say('Unresolved') },
                        { key: 'resolved', label: say('Resolved') },
                        { key: 'all', label: say('All') },
                      ]}
                    />
                    {threadsError ? (
                      <T size={font.caption} tone="bad">
                        {threadsError}
                      </T>
                    ) : threads === null ? (
                      <Spinner color={c.text2} style={{ paddingVertical: space.m }} />
                    ) : !shownThreads.length ? (
                      <T tone="text2">
                        {search.trim()
                          ? say('No review thread matches “{0}”.', { 0: search.trim() })
                          : threadFilter === 'open'
                            ? say('No open review threads.')
                            : say('No review threads here.')}
                      </T>
                    ) : (
                      shownThreads.map((entry) => (
                        <Card key={entry.id} style={{ padding: space.m, gap: space.m }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                            <T size={font.caption} tone="text2" mono numberOfLines={1} style={{ flex: 1 }}>
                              {entry.path
                                ? `${entry.path}${entry.line ? `:${entry.line}` : ''}`
                                : // GitHub's review summaries; other services thread their general comments here.
                                  entry.id.startsWith('review:')
                                  ? say('Review comment')
                                  : say('Comment')}
                            </T>
                            {entry.outdated ? <Pill>{say('Outdated')}</Pill> : null}
                            {entry.resolved ? <Pill>{say('Resolved')}</Pill> : null}
                          </View>
                          {entry.comments.map((comment, index) => (
                            // Replies hang from a line under the first comment, as one conversation.
                            <View
                              key={comment.id}
                              style={
                                index
                                  ? {
                                      gap: space.xs,
                                      marginLeft: 12,
                                      paddingLeft: space.m,
                                      borderLeftWidth: 1,
                                      borderLeftColor: c.line,
                                    }
                                  : { gap: space.xs }
                              }
                            >
                              <View
                                style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s }}
                              >
                                <CommentAvatar
                                  computerId={computerId}
                                  name={comment.author}
                                  url={comment.avatarUrl}
                                  bot={comment.bot}
                                  size={index ? 20 : 24}
                                />
                                <T size={font.control} weight="600">
                                  {comment.author ?? say('Someone')}
                                </T>
                                {comment.bot ? <Pill>{say('bot')}</Pill> : null}
                                {!comment.trusted ? (
                                  <T size={font.caption} tone="need">
                                    {say('From outside the repository')}
                                  </T>
                                ) : null}
                                {comment.createdAt ? (
                                  <T size={font.caption} tone="text2">
                                    {new Date(comment.createdAt).toLocaleDateString(undefined, {
                                      month: 'short',
                                      day: 'numeric',
                                    })}
                                  </T>
                                ) : null}
                                {canWrite && ownComment(comment) && editingComment?.id !== comment.id ? (
                                  <View style={{ flexDirection: 'row', marginLeft: 'auto' }}>
                                    {supportsPullRequest(service, 'edit-comment') ? (
                                      <IconButton
                                        icon={Pencil}
                                        label={say('Edit comment')}
                                        tone="text2"
                                        size={36}
                                        disabled={!!busy}
                                        onPress={() => setEditingComment({ id: comment.id, body: comment.body })}
                                      />
                                    ) : null}
                                    {supportsPullRequest(service, 'delete-comment') ? (
                                      <IconButton
                                        icon={Trash2}
                                        label={say('Delete comment')}
                                        tone="text2"
                                        size={36}
                                        disabled={!!busy}
                                        onPress={() =>
                                          void write('delete-comment', {
                                            kind: 'delete-comment',
                                            commentId: comment.id,
                                          })
                                        }
                                      />
                                    ) : null}
                                  </View>
                                ) : null}
                              </View>
                              {editingComment?.id === comment.id ? (
                                <View style={{ gap: space.s }}>
                                  <CommentField
                                    value={editingComment.body}
                                    onChangeText={(body) => setEditingComment({ id: comment.id, body })}
                                    label={say('Edit comment')}
                                  />
                                  <View style={{ flexDirection: 'row', gap: space.s }}>
                                    <Button
                                      kind="secondary"
                                      title={say('Cancel')}
                                      disabled={!!busy}
                                      style={{ flex: 1 }}
                                      onPress={() => setEditingComment(null)}
                                    />
                                    <Button
                                      title={say('Save')}
                                      disabled={
                                        !!busy || !editingComment.body.trim() || editingComment.body === comment.body
                                      }
                                      style={{ flex: 1 }}
                                      onPress={() =>
                                        void write('edit-comment', {
                                          kind: 'edit-comment',
                                          commentId: comment.id,
                                          body: editingComment.body,
                                        }).then((done) => done && setEditingComment(null))
                                      }
                                    />
                                  </View>
                                </View>
                              ) : (
                                <PullRequestMarkdown name={`${url}#${comment.id}`} text={comment.body} />
                              )}
                              {canWrite ? (
                                <ReactionRow
                                  service={service}
                                  disabled={!!busy}
                                  onReact={(reaction) =>
                                    void write('react', {
                                      kind: 'react',
                                      commentId: comment.id,
                                      reaction,
                                      remove: false,
                                    })
                                  }
                                />
                              ) : null}
                            </View>
                          ))}
                          {canWrite && open && !isSendingComment(entry) ? (
                            <ThreadReply
                              draftKey={`thread-reply:${computerId}:${entry.id}`}
                              resolved={entry.resolved}
                              resolvable={entry.resolvable}
                              disabled={!!busy}
                              onReply={(body) => write('reply', { kind: 'reply', threadId: entry.id, body })}
                              onStatus={(resolve) =>
                                write('thread', {
                                  kind: 'thread-status',
                                  threadId: entry.id,
                                  status: resolve ? 'resolved' : 'active',
                                })
                              }
                              closeAs={threadStatusChoices(service, entry.resolved)
                                .filter((choice) => choice.status !== 'resolved' && choice.status !== 'active')
                                .map((choice) => ({
                                  key: choice.status,
                                  label: say(choice.label),
                                  onPress: () =>
                                    void write('thread', {
                                      kind: 'thread-status',
                                      threadId: entry.id,
                                      status: choice.status,
                                    }),
                                }))}
                            />
                          ) : null}
                        </Card>
                      ))
                    )}
                  </View>
                </>
              ) : tab === 'guide' ? (
                <ReviewGuideCard
                  computerId={computerId}
                  taskId={taskId}
                  repoId={repoId}
                  url={url}
                  head={files?.head ?? pr.headCommit}
                  canWrite={canWrite}
                  onOpen={(stop) => {
                    setTab('files')
                    setFocusFile({ path: stop.path, key: Date.now() })
                  }}
                />
              ) : files?.files.length ? (
                <View style={{ gap: space.s }}>
                  {newCommits ? (
                    <View style={{ marginBottom: space.xs }}>
                      <NewCommitsNotice commits={newCommits} />
                    </View>
                  ) : null}
                  {unplaced ? (
                    <T size={font.caption} tone="text2">
                      {say(...unplaced)}
                    </T>
                  ) : null}
                  {canReview ? (
                    <T size={font.caption} tone="text2">
                      {say('Tap a line to comment on it. Comments wait until you finish your review.')}
                    </T>
                  ) : null}
                  {search.trim() ? (
                    <T size={font.caption} tone="text2">
                      {shownFiles.length
                        ? say('{0} of {1} files', { 0: shownFiles.length, 1: files.files.length })
                        : say('No changed file or line matches “{0}”.', { 0: search.trim() })}
                    </T>
                  ) : null}
                  {shownFiles.length ? (
                    <PullRequestFilesList
                      key={search.trim() ? 'search' : 'all'}
                      files={shownFiles}
                      more={files.more}
                      threads={threads ?? []}
                      pending={pending}
                      onComment={
                        canReview ? (path, line, startLine) => setCommenting({ path, line, startLine }) : undefined
                      }
                      onEditPending={canReview ? (comment) => setCommenting(comment) : undefined}
                      focus={focusFile}
                      composer={
                        commenting ? (
                          <LineCommentComposer
                            key={commenting.id ?? `${commenting.path}:${commenting.line}`}
                            line={commenting.line}
                            startLine={commenting.startLine}
                            initial={commenting.body}
                            onClose={() => setCommenting(null)}
                            onAdd={(body) => {
                              const { id, path, line, startLine } = commenting
                              setPending((current) =>
                                id
                                  ? current.map((comment) => (comment.id === id ? { ...comment, body } : comment))
                                  : [
                                      ...current,
                                      {
                                        id: `${path}:${line}:${Date.now()}`,
                                        path,
                                        line,
                                        ...(startLine ? { startLine } : {}),
                                        body,
                                      },
                                    ],
                              )
                            }}
                            onRemove={
                              commenting.id
                                ? () =>
                                    setPending((current) => current.filter((comment) => comment.id !== commenting.id))
                                : undefined
                            }
                          />
                        ) : undefined
                      }
                      onClose={() => setCommenting(null)}
                      isViewed={fileViewed}
                      onViewed={onService && !canWrite ? undefined : setFileViewed}
                    />
                  ) : null}
                </View>
              ) : (
                <T tone="text2">{files ? say('No changed files to show.') : say('Loading files…')}</T>
              )}
            </>
          ) : null}
        </ScrollView>
      </ReferenceContext.Provider>
      {pr ? (
        <PullRequestActionBar
          busy={!!busy}
          primary={primary}
          shortcut={
            thread ? { icon: ThreadGlyph, label: say('Open thread'), onPress: () => openTask(thread.taskId) } : null
          }
          trailingShortcut={
            canFinishReview && primary?.key !== 'finish-review'
              ? {
                  icon: CheckCheck,
                  label: finishReviewLabel,
                  count: pending.length || undefined,
                  onPress: openFinishReview,
                }
              : null
          }
          note={
            !online
              ? { text: hostConnecting ? say('Connecting…') : say('Offline · reconnect to act on it') }
              : !canWrite
                ? { icon: Eye, text: say('View only') }
                : null
          }
        />
      ) : null}
      <SheetSlot>
        {finishing && pr ? (
          <FinishReviewSheet
            service={service}
            own={mine}
            pending={pending}
            busy={busy === 'submit-review'}
            error={reviewError}
            unseen={newCommits}
            onRemove={(id) => setPending((current) => current.filter((comment) => comment.id !== id))}
            onSubmit={(verdict, body) => void submitReview(verdict, body)}
            onClose={() => setFinishing(false)}
          />
        ) : null}
      </SheetSlot>
      <SheetSlot>
        {choosingHost ? (
          <PickSheet open onClose={() => setChoosingHost(false)} title={say('Host for this pull request')}>
            <SheetGroup footer={say('Its thread and checkout are on this host')}>
              {hostChoices.map((choice) => {
                const pc = store.computers.find((entry) => entry.id === choice.host)
                return (
                  <SheetOption
                    key={choice.host}
                    title={say('On {0}', { 0: pc?.name ?? choice.host })}
                    trailing={pc ? <ConnectionDot status={pc.status} /> : undefined}
                    selected={choice.host === computerId}
                    onPress={() => {
                      setChoosingHost(false)
                      if (choice.host === computerId) return
                      afterDismissals(() =>
                        router.replace({
                          pathname: '/pull-request',
                          params: { computer: choice.host, project: choice.projectId, repoId: choice.repoId, url },
                        }),
                      )
                    }}
                  />
                )
              })}
            </SheetGroup>
          </PickSheet>
        ) : null}
      </SheetSlot>
      <SheetSlot>
        {merging && pr ? (
          <MergeSheet
            computerId={computerId}
            taskId={taskId}
            repoId={repoId}
            url={url}
            service={service}
            offer={mergeOffer}
            checks={pr.checks}
            holds={held.holds}
            threadTaskId={thread?.taskId ?? null}
            onClose={(merged) => {
              setMerging(false)
              if (merged) void read(true)
            }}
          />
        ) : null}
      </SheetSlot>
      {pr ? (
        <Sheet open={more} onClose={() => setMore(false)} title={say('Pull request actions')}>
          {(linkMenu ? sections.filter(([first]) => first!.section === 'link') : sections).map((entries) => (
            <SheetGroup key={entries[0]!.section}>
              {entries.map((entry) => (
                <SheetOption
                  key={entry.key}
                  icon={entry.icon}
                  title={entry.label}
                  danger={entry.destructive}
                  onPress={() => {
                    setMore(false)
                    // iOS presents the next sheet or alert only once this one has gone; a picker sheet asked for
                    // sooner is dismissed as it opens.
                    afterDismissals(entry.run)
                  }}
                />
              ))}
            </SheetGroup>
          ))}
        </Sheet>
      ) : null}
      {inPane ? null : searchBar}
    </Screen>
  )
}

/** Merge with a method the repository allows, after saying what blocks it; then tidy up the thread. */
function MergeSheet({
  computerId,
  taskId,
  repoId,
  url,
  service,
  offer,
  checks,
  holds,
  threadTaskId,
  onClose,
}: {
  computerId: string
  taskId: string
  repoId: string
  url: string
  service: ForgeService
  /** The service will not take a merge yet when `when-ready`, so the sheet opens on leaving it to merge on its own. */
  offer: PullRequestMergeOffer
  checks: PullRequestSummary['checks']
  /** The host holds a merge itself where the service will not. */
  holds: boolean
  threadTaskId: string | null
  onClose: (merged: boolean) => void
}) {
  const say = useSay()
  const store = useStore()
  const { c } = useTheme()
  const [options, setOptions] = useState<MergeOptions | null>(null)
  const [method, setMethod] = useState<MergeMethod | null>(null)
  const [deleteBranch, setDeleteBranch] = useState(true)
  const [markDone, setMarkDone] = useState(true)
  // Undefined follows what it waits for; a tap makes it the person's choice.
  const [checksPass, setWhenChecksPass] = useState<boolean | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dismissed = useRef(false)
  useEffect(() => {
    store
      .invoke(computerId, 'forge.mergeOptions', taskId, repoId, url)
      .then(setOptions, (e: unknown) => setError(message(e)))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads once per pull request
  }, [computerId, taskId, repoId, url])
  const methods = options?.methods ?? []
  const chosen = method && methods.includes(method) ? method : (methods[0] ?? null)
  const missing = options?.missingReview
  // With a review missing nothing else blocks it, and the review is said on its own line.
  const blockers = missing ? [] : (options?.blockers ?? [])
  // A merge queue picks the method, merges in its turn and takes a pull request whose checks have not finished.
  const queue = !!options?.queue
  const standing = { offer, checks, missing }
  const laterChoice =
    (holds || supportsPullRequest(service, 'auto-merge')) && !queue ? mergeLaterChoice(standing) : null
  const whenChecksPass = !!laterChoice && (checksPass ?? mergesLater(standing))
  const later = whenChecksPass || queue
  // The one button: past a review nobody has to give, unless the person chose to wait for it.
  const skips = !later && !missing?.refused ? missing : undefined
  const mergeNow = useMergeWithoutReview(computerId, taskId, repoId, url)

  const readOptions = () => store.invoke(computerId, 'forge.mergeOptions', taskId, repoId, url).then(setOptions)

  const merge = async (withoutReview = false) => {
    if (!chosen && !queue) return
    setBusy(true)
    setError(null)
    try {
      const branchGoes = deleteBranch && !!options?.canDeleteBranch
      if (withoutReview && missing && chosen) await mergeNow(missing, chosen, branchGoes)
      else
        await store.invoke(computerId, 'forge.pullRequestAction', taskId, repoId, url, {
          kind: whenChecksPass && !queue ? 'auto-merge' : 'merge',
          method: chosen ?? 'merge',
          deleteBranch: branchGoes,
        })
      // An automatic merge happens later, so its thread stays open until it does.
      if (markDone && threadTaskId && (!later || withoutReview)) {
        const finish = await confirmDone(store.invoke, say, [{ computerId, taskId: threadTaskId }])
        if (finish) await store.invoke(computerId, 'tasks.done', ...finish(threadTaskId)).catch(() => {})
      }
      onClose(true)
    } catch (e) {
      // With the sheet swiped away the failure still has to be heard.
      if (dismissed.current) showError(say(message(e)), { again: true })
      setError(say(message(e)))
      setBusy(false)
      if (withoutReview) void readOptions().catch(() => {})
    }
  }

  return (
    <Sheet
      open
      onClose={() => {
        // A merge under way goes on; the phone is not held for it.
        dismissed.current = true
        onClose(false)
      }}
      title={say('Merge pull request')}
      footer={
        <>
          {error ? <ActionError size={font.control}>{error}</ActionError> : null}
          <Button
            icon={GitMerge}
            title={
              queue
                ? say('Add to merge queue')
                : busy
                  ? say('Merging…')
                  : whenChecksPass
                    ? say('Merge when ready')
                    : say(skips ? MERGE_WITHOUT_REVIEW : 'Merge')
            }
            disabled={busy || (!chosen && !queue) || ((!!blockers.length || !!missing?.refused) && !later)}
            onPress={() => (skips ? confirmMergeWithoutReview(say, skips, () => void merge(true)) : void merge())}
          />
        </>
      }
    >
      {!options && !error ? <LoadingLine style={{ marginVertical: space.l }} /> : null}
      {blockers.length ? (
        <View
          style={{
            marginHorizontal: space.l,
            padding: space.m,
            gap: space.xs,
            borderRadius: radius.m,
            backgroundColor: c.fill,
            borderLeftWidth: 2,
            borderLeftColor: c.need,
          }}
        >
          {blockers.map((blocker) => (
            <View key={blocker} style={{ flexDirection: 'row', gap: space.s }}>
              <CircleAlert size={15} color={c.need} style={{ marginTop: 2 }} />
              <T size={font.control} tone="need" style={{ flex: 1 }}>
                {say(blocker)}
              </T>
            </View>
          ))}
        </View>
      ) : null}
      {missing ? (
        <T size={font.control} tone="text2" style={{ marginHorizontal: space.l }}>
          {say(missingReviewNote(missing).text, missingReviewNote(missing).values)}
          {missing.optional ? ` ${say(REVIEW_OPTIONAL)}.` : ''}
          {missing.refused ? ` ${say(missing.refused)}` : ''}
        </T>
      ) : null}
      {options?.problems?.map((problem) => (
        <ForgeProblemNote
          key={`${problem.what}:${problem.kind}`}
          problem={problem}
          recent={false}
          onRetry={readOptions}
        />
      ))}
      {queue ? (
        <T size={font.control} tone="text2" style={{ marginHorizontal: space.l }}>
          {say('This branch merges through a queue. The hosting service merges the pull request in its turn.')}
        </T>
      ) : null}
      {methods.length ? (
        <SheetGroup title={say('Merge method')}>
          {methods.map((value) => (
            <SheetOption
              key={value}
              title={say(METHOD_LABEL[value])}
              selected={value === chosen}
              onPress={() => setMethod(value)}
            />
          ))}
        </SheetGroup>
      ) : null}
      {!queue && (options?.canDeleteBranch || threadTaskId || laterChoice) ? (
        <SheetGroup>
          {laterChoice ? (
            <SheetOption
              title={say(laterChoice)}
              trailing={
                <Toggle
                  value={whenChecksPass}
                  onValueChange={setWhenChecksPass}
                  accessibilityLabel={say(laterChoice)}
                />
              }
            />
          ) : null}
          {options?.canDeleteBranch ? (
            <SheetOption
              title={say('Delete the branch on the hosting service')}
              trailing={
                <Toggle
                  value={deleteBranch}
                  onValueChange={setDeleteBranch}
                  accessibilityLabel={say('Delete the branch on the hosting service')}
                />
              }
            />
          ) : null}
          {threadTaskId && !whenChecksPass ? (
            <SheetOption
              title={say('Mark its thread done')}
              trailing={
                <Toggle value={markDone} onValueChange={setMarkDone} accessibilityLabel={say('Mark its thread done')} />
              }
            />
          ) : null}
        </SheetGroup>
      ) : null}
    </Sheet>
  )
}
