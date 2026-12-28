import { translate } from '@ramu/shared/i18n'
import { plainErrorText } from '../../../runtime/plainError'
import { ReadableColumn } from '../../../components/ReadableColumn'
import { BottomSearch } from '../../../components/BottomSearch'
import { readSyncConfirmation } from '@ramu/shared/protectedBranch'
import { chooseCommitBranch } from '../../../runtime/commitBranchPrompt'
import { workHref } from '../../../runtime/places'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Alert, Pressable, TextInput, View } from 'react-native'
import { KeyboardPadding } from '../../../components/Keyboard'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CloudDownload,
  CloudUpload,
  Ellipsis,
  FileWarning,
  GitBranch,
  GitBranchPlus,
  GitPullRequest,
  Minus,
  Plus,
  RefreshCcw,
  RepositoryGlyph,
  Sparkles,
  Trash2,
  Undo2,
} from '../../../icons'
import { control, font, radius, space, useTheme } from '../../../theme'
import { useChat, useLatestStore, useStore } from '../../../runtime/store'
import type { ChangedFile } from '../../../runtime/types'
import {
  DEFAULT_AGENT_SETTINGS,
  type RepositoryBinding,
  type GitStash,
  type CommitDraft,
  type GitCommit,
  type GitStatus,
  type GitBranchInfo,
} from '@ramu/shared/types'
import { CommitPages } from '@ramu/shared/commitPages'
import { conflictGroup, type ConflictChoice } from '@ramu/shared/conflicts'
import { trackingMoves, type TrackingMove } from '@ramu/shared/gitTracking'
import { validBranchName } from '@ramu/shared/workspaceDefaults'
import { branchSections, worktreePlaces } from '@ramu/shared/branchSections'
type GitStashInfo = GitStash
import { draftCommit, ownPaths } from '../../../runtime/gitQuick'
import { stagingOf, withMoves } from '../../../runtime/stagedMoves'
import { showError } from '../../../runtime/toast'
import { commitBlock, gitGates, startingAction, type CommitAction } from '../../../runtime/gitGates'
import { revisionParams, stashTitle } from '../../../runtime/gitRevision'
import { ago, useSay } from '../../../i18n'
import { useOpenFile } from '../../../runtime/openFile'
import { Disclosure } from '../../../components/Motion'
import { Header, HeaderButton, Screen, PageLegendList } from '../../../components/Screen'
import { LoadMoreRow } from '../../../components/LoadMoreRow'
import { Glass } from '../../../components/Glass'
import { SheetGroup, SheetOption } from '../../../components/SheetOptions'
import { CurrentPullRequest } from '../../../components/PullRequestSections'
import { PublishRepository } from '../../../components/PublishRepository'
import { canWriteHost } from '../../../runtime/viewerAccess'
import { routeMergeConflicts, runBranchAction, type BranchAction } from '../../../runtime/branchActions'
import { BranchActionOptions, BranchActionSheets, type BranchSheet } from '../../../components/BranchActionSheets'
import {
  ALL_FILES_LABEL,
  ALL_FILES_TITLE,
  CHOICES,
  CHOICE_LABEL,
  startConflictThread,
} from '../../../runtime/conflicts'
import {
  Button,
  IconButton,
  Pill,
  Notice,
  Row,
  Segmented,
  Sheet,
  SplitButton,
  T,
  TextField,
  tap,
  type Icon,
} from '../../../components/ui'
import { afterDismissals } from '../../../runtime/presentation'
import { PickSheet } from '../../../components/PickSheet'

// Mirrors the desktop Source Control panel (apps/web/src/sidebar/ScmPanel.tsx) per repository:
// branch picker + sync, commit box with a Commit & Push split button, Staged / Changes groups,
// and the Git section with Commits and Stashes. All actions run on the selected host.

const ACTIONS: { key: CommitAction; label: string; help: string }[] = [
  { key: 'commit', label: 'Commit', help: 'Save the changes to this branch.' },
  { key: 'push', label: 'Commit & Push', help: 'Commit, then push the branch.' },
  { key: 'sync', label: 'Commit & Sync', help: 'Commit, then pull and push.' },
  { key: 'amend', label: 'Commit (Amend)', help: 'Fold the changes into the last commit.' },
  { key: 'branch', label: 'Commit on new branch', help: 'Put the commit on a new branch and leave this one.' },
]

const BRANCH_DONE: Record<BranchAction['kind'], string> = {
  merge: 'Merged branch',
  'create-from': 'Created branch',
  rename: 'Renamed branch',
  delete: 'Deleted branch',
}

interface FileState extends ChangedFile {
  staged: boolean | 'all'
}

/** The host's branch prefix plus a short slug of the commit subject; a subject with nothing usable in it gets a random suffix. */
/** Returned by work the person cancelled part-way, so no "done" toast follows. */
const CANCELLED = Symbol('cancelled')

function newBranchName(subject: string, prefix = 'ramu/') {
  const slug = subject
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/, '')
  return `${prefix && `${prefix.replace(/\/$/, '')}/`}${slug || `commit-${Date.now().toString(36).slice(-4)}`}`
}

/** Entries Git could not merge (`conflicted`), or every other entry. */
function unresolved<E extends { staged: string | null; unstaged: string | null }>(entries: E[], conflicted: boolean) {
  return entries.filter((entry) => (entry.staged === 'unmerged' || entry.unstaged === 'unmerged') === conflicted)
}

function StatusLetter({ status }: { status: ChangedFile['status'] }) {
  const map = {
    modified: ['M', 'need'],
    added: ['A', 'ok'],
    deleted: ['D', 'bad'],
  } as const
  const [letter, tone] = map[status]
  return <Pill tone={tone}>{letter}</Pill>
}

function FileRow({
  file,
  onOpen,
  onStage,
  onDiscard,
}: {
  file: FileState
  onOpen: () => void
  onStage?: () => void
  onDiscard?: () => void
}) {
  const say = useSay()
  const dir = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/') + 1) : ''
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.s,
        paddingLeft: space.l,
        paddingRight: space.s,
        minHeight: 52,
      }}
    >
      <View style={{ width: 24, alignItems: 'center' }}>
        <StatusLetter status={file.status} />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          file.staged === 'all'
            ? say('Open all changes in {0}', { 0: file.path })
            : file.staged
              ? say('Open staged changes in {0}', { 0: file.path })
              : say('Open unstaged changes in {0}', { 0: file.path })
        }
        onPress={() => {
          tap()
          onOpen()
        }}
        style={{ flex: 1, justifyContent: 'center', alignSelf: 'stretch' }}
      >
        <T size={font.body} weight="500" numberOfLines={1}>
          {file.path.slice(dir.length)}
        </T>
        <T size={font.caption} tone="text2" numberOfLines={1}>
          {dir}
        </T>
      </Pressable>
      {onDiscard ? (
        <IconButton
          icon={Undo2}
          label={file.staged === 'all' ? say('Discard unstaged changes') : say('Discard changes')}
          size={34}
          tone="text2"
          onPress={onDiscard}
        />
      ) : null}
      {onStage ? (
        <IconButton
          icon={file.staged ? Minus : Plus}
          label={file.staged ? say('Unstage changes') : say('Stage changes')}
          size={34}
          tone="text2"
          onPress={onStage}
        />
      ) : null}
    </View>
  )
}

/** A file Git could not merge: it opens conflict by conflict, and its menu keeps one side of the whole file. */
function ConflictRow({
  path,
  resolved,
  onOpen,
  onMenu,
  onStage,
}: {
  path: string
  /** Its conflict markers are all gone; it only needs staging. */
  resolved?: boolean
  onOpen: () => void
  onMenu?: () => void
  onStage?: () => void
}) {
  const { c } = useTheme()
  const say = useSay()
  const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : ''
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.s,
        paddingLeft: space.l,
        paddingRight: space.s,
        minHeight: 52,
      }}
    >
      <View style={{ width: 24, alignItems: 'center' }}>
        {resolved ? (
          <Check size={16} color={c.ok} accessibilityLabel={say('No conflicts left')} />
        ) : (
          <Pill tone="need">!</Pill>
        )}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          resolved
            ? say('{0}: no conflicts left. Stage it to mark it resolved.', { 0: path })
            : say('Choose a side for each conflict in {0}', { 0: path })
        }
        onPress={() => {
          tap()
          onOpen()
        }}
        style={{ flex: 1, justifyContent: 'center', alignSelf: 'stretch' }}
      >
        <T size={font.body} weight="500" numberOfLines={1}>
          {path.slice(dir.length)}
        </T>
        <T size={font.caption} tone="text2" numberOfLines={1}>
          {dir}
        </T>
      </Pressable>
      {resolved && onStage ? (
        <IconButton
          icon={Plus}
          label={say('Mark {0} resolved', { 0: path })}
          size={34}
          tone="text2"
          onPress={onStage}
        />
      ) : onMenu ? (
        <IconButton icon={Ellipsis} label={say('Resolve {0}', { 0: path })} size={34} tone="text2" onPress={onMenu} />
      ) : null}
    </View>
  )
}

type GroupHeadProps = {
  title: string
  count: number
  /** The count is the amber needs-you badge, shown alone. */
  needsYou?: boolean
  open: boolean
  onToggle: () => void
  action?: { icon: Icon; label: string; onPress: () => void }
}

/** A group's heading in the changes list: it folds the rows below it and holds the group's stage or unstage-all. */
function GroupHead({ title, count, needsYou, open, onToggle, action }: GroupHeadProps) {
  const { c } = useTheme()
  return (
    // The action sits in the rows' trailing column, nearer the edge than the heading's text.
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: space.l,
        paddingRight: space.s,
        marginTop: space.l,
        marginBottom: space.xs,
        minHeight: 36,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          tap()
          onToggle()
        }}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'stretch' }}
      >
        <Disclosure open={open} size={14} color={c.text2} />
        <T size={font.control} weight="600" tone="text2" style={{ flexShrink: 1 }}>
          {title}{' '}
          <T size={font.control} tone={needsYou ? 'need' : 'text3'}>
            {count}
          </T>
        </T>
      </Pressable>
      {action ? (
        <IconButton icon={action.icon} label={action.label} size={34} tone="text2" onPress={action.onPress} />
      ) : null}
    </View>
  )
}

/** The Changes tab's rows: each group's heading, then its files while it is open. */
type ChangeRow =
  | ({ kind: 'head'; key: string } & GroupHeadProps)
  | { kind: 'conflict'; key: string; path: string }
  | { kind: 'file'; key: string; file: FileState; mode: 'staged' | 'changes' }

export default function SourceControl() {
  const tr = useSay()
  const router = useRouter()
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  const { id } = useLocalSearchParams<{ id: string }>()
  const chat = useChat(id)
  const store = useStore()
  const project = store.projects.find((p) => p.id === chat?.projectId)
  const [bindings, setBindings] = useState<RepositoryBinding[]>([])
  const repos = bindings.filter((b) => !b.folderOnly).map((b) => b.repoName)
  const [repo, setRepo] = useState('')
  const binding = bindings.find((b) => b.repoName === repo)
  const [files, setFiles] = useState<FileState[]>([])
  const [branch, setBranch] = useState('')
  const [branchList, setBranchList] = useState<GitBranchInfo[]>([])
  const branches = branchList.map((b) => b.name)
  const [ahead, setAhead] = useState(0)
  const [behind, setBehind] = useState(0)
  const [published, setPublished] = useState(false)
  const [gitStatus, setGitStatus] = useState<GitStatus | null>(null)
  // Branches another worktree has checked out are listed apart: Git will not switch to them here.
  const branchGroups = branchSections(branchList, gitStatus?.branch)
  const worktreeNames = worktreePlaces(
    branchGroups.elsewhere.map((b) => b.worktree),
    binding?.cwd,
  )
  const actionPicked = useRef(false)
  const [head, setHead] = useState<string | null>(null)
  const openFile = useOpenFile(chat)
  const [newest, setNewest] = useState<readonly GitCommit[]>([])
  const runtime = useLatestStore()
  const commitPages = useMemo(
    () =>
      new CommitPages((from, skip, limit) =>
        runtime().invoke(chat!.computerId, 'git.historyPage', chat!.taskId, binding!.repoId, from, skip, limit),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one for each repository; nothing is read before both exist
    [runtime, chat?.computerId, chat?.taskId, binding?.repoId],
  )
  useSyncExternalStore(commitPages.subscribe, commitPages.state)
  useEffect(() => void commitPages.update(newest), [commitPages, newest])
  const commits = commitPages.commits(newest)
  const [stashes, setStashes] = useState<GitStashInfo[]>([])
  const [message, setMessage] = useState('')
  const [draft, setDraft] = useState<CommitDraft | null>(null)
  const [action, setAction] = useState<CommitAction>('commit')
  const [tab, setTab] = useState<'changes' | 'commits' | 'stashes'>('changes')
  const [filter, setFilter] = useState('')
  // How the person left each group, remembered on this phone for every thread.
  const groupKey = (group: 'staged' | 'changes' | 'conflicts') => `pref-device:scm-folded:${group}`
  const isOpen = (group: Parameters<typeof groupKey>[0]) => store.drafts?.[groupKey(group)] !== '1'
  const setOpen = (group: Parameters<typeof groupKey>[0], open: boolean) =>
    store.setDraft(groupKey(group), open ? '0' : '1')
  // The pull or push started from the branch row, which shows it working until it ends.
  const [moving, setMoving] = useState<TrackingMove['kind'] | null>(null)
  const [sheet, setSheet] = useState<
    'repo' | 'branch' | 'newBranch' | 'action' | 'menu' | 'conflicts' | 'conflict' | null
  >(null)
  const [branchSheet, setBranchSheet] = useState<BranchSheet | null>(null)
  const [conflictPath, setConflictPath] = useState<string | null>(null)
  const [branchName, setBranchName] = useState('')
  const [working, setBusy] = useState(false)
  const staging = stagingOf(`${chat?.computerId}:${chat?.taskId}:${binding?.repoId}`, {
    send: async (paths, staged) => call(staged ? 'git.stage' : 'git.unstage', [...paths]),
    refused: (error) =>
      showError(plainErrorText(error instanceof Error ? error.message : String(error), tr), { again: true }),
  })
  const { moves: stagedMoves, settled } = useSyncExternalStore(staging.subscribe, staging.now)
  // Until the host confirmed what is staged, nothing that builds on it may start, a commit above all.
  const busy = working || !settled
  const running = useRef(false)
  const [toast, setToast] = useState<{ text: string; failed: boolean } | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current)
    },
    [],
  )
  useEffect(() => {
    let canceled = false
    if (chat?.taskId)
      store
        .invoke(chat.computerId, 'tasks.bindings', chat.taskId)
        .then((list) => {
          if (!canceled) {
            setBindings(list)
            setRepo(list.find((b) => !b.folderOnly)?.repoName ?? '')
          }
        })
        .catch((e) => setToast({ text: String(e.message), failed: true }))
    return () => {
      canceled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [chat?.computerId, chat?.taskId] by design; the values it reads beyond these are current as of that run
  }, [chat?.computerId, chat?.taskId])
  const readRef = useRef<() => Promise<void>>(async () => {})
  // Reads can land out of order: an older one never replaces what a newer one showed, nor another repository's.
  const reads = useRef({ started: 0, shown: 0 })
  const repoNow = useRef(binding?.repoId)
  repoNow.current = binding?.repoId
  const read = async () => {
    if (!chat || !binding) return
    const args = [chat.taskId, binding.repoId] as const
    const mine = ++reads.current.started
    const [status, history, branchInfo, stashList] = await Promise.all([
      store.invoke(chat.computerId, 'git.status', ...args),
      store.invoke(chat.computerId, 'git.history', ...args),
      store.invoke(chat.computerId, 'git.branches', ...args),
      store.invoke(chat.computerId, 'git.stashes', ...args),
    ])
    if (repoNow.current !== binding.repoId || mine < reads.current.shown) return
    reads.current.shown = mine
    setBranch(status.branch ?? '(detached)')
    setGitStatus(status)
    setHead(status.oid)
    setAhead(status.ahead)
    setBehind(status.behind)
    setPublished(Boolean(status.upstream))
    setBranchList(branchInfo)
    setNewest(history)
    setStashes(stashList)
    setFiles(
      // Conflicted files have their own group; they are staged by resolving them.
      unresolved(status.entries, false).flatMap((e) =>
        [true, false].flatMap((staged) => {
          const state = staged ? e.staged : e.unstaged
          return state
            ? [
                {
                  path: e.path,
                  repo,
                  staged,
                  status:
                    state === 'added' || state === 'untracked'
                      ? ('added' as const)
                      : state === 'deleted'
                        ? ('deleted' as const)
                        : ('modified' as const),
                  additions: 0,
                  deletions: 0,
                  lines: [],
                },
              ]
            : []
        }),
      ),
    )
  }
  readRef.current = read
  const repoId = binding?.repoId
  useEffect(
    () =>
      staging.readWith(async () => {
        await readRef.current()
        if (repoNow.current !== repoId) throw new Error('Another repository is open.')
      }),
    [staging, repoId],
  )
  useEffect(() => {
    let alive = true
    if (binding && !binding.notGit) void read().catch((e) => alive && setToast({ text: e.message, failed: true }))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [chat?.computerId, chat?.taskId, binding?.repoId] by design; the values it reads beyond these are current as of that run
  }, [chat?.computerId, chat?.taskId, binding?.repoId])
  // Coming back from a commit or stash screen (where a stash may have been popped), and while the host's files change:
  // the agent or the desktop edits, stages or commits, as the desktop's panel follows.
  const focused = useRef(false)
  useFocusEffect(
    useCallback(() => {
      if (!chat || !binding || binding.notGit) return
      if (focused.current) void staging.read()
      focused.current = true
      // The host decides whether a fetch is due; opening never pulls. It reports through git:state below.
      void store.invoke(chat.computerId, 'git.refreshRemote', chat.taskId, binding.repoId, false).catch(() => {})
      let timer: ReturnType<typeof setTimeout> | undefined
      // The host announces its Git state once per settled change and answers the reads from its cache. A host from
      // before that only reports file changes, so until this one announces, those stand in for it.
      let announces = false
      const unwatch = store.watch(chat.computerId, ['git:state', 'fs:changed'])
      const off = store.subscribe(chat.computerId, (channel, payload) => {
        if (channel !== 'background:connection') {
          if (channel === 'git:state') {
            announces = true
            if (!payload.parts.some((part) => part !== 'lineStats')) return
          } else if (channel !== 'fs:changed' || announces) return
          if (payload.cwd !== binding.cwd) return
        }
        if (running.current) return
        clearTimeout(timer)
        timer = setTimeout(() => void staging.read(), 400)
      })
      return () => {
        clearTimeout(timer)
        off()
        unwatch()
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [chat?.computerId, binding?.repoId, binding?.cwd] by design; the values it reads beyond these are current as of that run
    }, [chat?.computerId, binding?.repoId, binding?.cwd]),
  )
  const mine = withMoves(
    files.filter((f) => f.repo === repo),
    stagedMoves,
  )
  const staged = mine.filter((f) => f.staged === true)
  const unstaged = mine.filter((f) => f.staged === false)
  const changes: FileState[] = unstaged
  const conflicted = gitStatus ? unresolved(gitStatus.entries, true).map((entry) => entry.path) : []
  // Conflicted files whose markers are gone, edited by hand or by an agent: one tap stages them.
  const resolvedConflicts = gitStatus
    ? unresolved(gitStatus.entries, true)
        .filter((entry) => entry.resolved)
        .map((entry) => entry.path)
    : []
  const shownConflicted = filter.trim()
    ? conflicted.filter((path) => path.toLowerCase().includes(filter.trim().toLowerCase()))
    : conflicted
  const changeCount = mine.length + conflicted.length
  const needle = filter.trim().toLowerCase()
  const shownStaged = needle ? staged.filter((f) => f.path.toLowerCase().includes(needle)) : staged
  const shownUnstaged = needle ? changes.filter((f) => f.path.toLowerCase().includes(needle)) : changes
  const gates = gitGates(gitStatus, commits.length)
  const moves = gitStatus ? trackingMoves(gitStatus) : []
  const conflictState = conflictGroup(gates.conflicts, resolvedConflicts.length)
  const conflictsLeft = conflictState.left
  const loaded = gitStatus !== null
  const hasRemote = !!gitStatus?.remote
  const canWrite = canWriteHost(store.computers.find((pc) => pc.id === chat?.computerId))
  // The computer's own default (Commit, Commit & Push or Commit & Sync) until you pick another here.
  const savedAction = store.appPreferences[chat?.computerId ?? '']?.defaultCommitAction
  useEffect(() => {
    if (gitStatus && !actionPicked.current) setAction(startingAction(savedAction, gates))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [loaded, savedAction, gates.canRemote] by design; the values it reads beyond these are current as of that run
  }, [loaded, savedAction, gates.canRemote])
  const notify = (text: string, failed = false) => {
    setToast({ text, failed })
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), failed ? 8000 : 5000)
  }
  const say = (text: string) => notify(tr(text))
  const run = async (fn: () => Promise<unknown>, done: string) => {
    if (running.current) return
    if (!staging.now().settled)
      return notify(tr('The host is still confirming what is staged. Try again in a moment.'), true)
    running.current = true
    setBusy(true)
    try {
      const result = await fn()
      // What happened is said as soon as the host answers; the files are read again behind it.
      if (result !== CANCELLED) say(done)
      await read()
    } catch (error) {
      notify(plainErrorText(error instanceof Error ? error.message : String(error), tr), true)
      await read().catch(() => {})
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  const call = (method: 'git.stage' | 'git.unstage' | 'git.discard', paths: string[]) => {
    if (!chat || !binding) throw new Error(tr('Select a repository first.'))
    return store.invoke(chat.computerId, method, chat.taskId, binding.repoId, paths)
  }
  const setStaged = (paths: string[], value: boolean) => {
    // Staging a conflicted file ends its conflict, which only the host can show.
    if (paths.some((path) => conflicted.includes(path)))
      return void run(() => call('git.stage', paths), 'Staged changes')
    if (!running.current && chat && binding) void staging.move(paths, value)
  }
  const discard = (targets: FileState[]) =>
    void run(async () => {
      if (!chat || !binding || !targets.length) return
      const paths = targets.map((f) => f.path)
      const preview = await store.invoke(chat.computerId, 'git.discardPreview', chat.taskId, binding.repoId, paths)
      Alert.alert(
        tr('Discard changes?'),
        `${store.computers.find((c) => c.id === chat.computerId)?.name} · ${binding.cwd}\n\n${preview.files.map((f) => `${f.path} (${f.untracked ? tr('permanently delete') : tr('restore')})`).join('\n')}`,
        [
          { text: tr('Cancel'), style: 'cancel' },
          {
            text: tr('Discard'),
            style: 'destructive',
            onPress: () =>
              void run(
                () =>
                  store.invoke(chat.computerId, 'git.discard', chat.taskId, binding.repoId, paths, preview.fingerprint),
                'Discarded changes',
              ),
          },
        ],
      )
    }, 'Review discard preview')
  const syncRepo = async () => {
    if (!chat || !binding) throw new Error(tr('Select a repository first.'))
    try {
      await store.invoke(chat.computerId, 'git.sync', chat.taskId, binding.repoId)
    } catch (error) {
      const approval = readSyncConfirmation(error)
      if (!approval) throw error
      const approved = await new Promise<boolean>((resolve) =>
        Alert.alert(
          tr('Push to a protected branch?'),
          `${binding.repoName} · ${approval.branch} → ${approval.targetBranch}`,
          [
            { text: tr('Cancel'), style: 'cancel', onPress: () => resolve(false) },
            { text: tr('Sync anyway'), onPress: () => resolve(true) },
          ],
          { cancelable: true, onDismiss: () => resolve(false) },
        ),
      )
      if (!approved) throw new Error(tr('Sync cancelled. Nothing was pushed.'), { cause: error })
      await store.invoke(chat.computerId, 'git.sync', chat.taskId, binding.repoId, approval)
    }
  }
  const sync = () => void run(syncRepo, 'Synced changes')
  // The same pull and push as the Remote menu, started from the branch row's incoming and outgoing counts.
  const move = (kind: TrackingMove['kind']) => {
    setMoving(kind)
    void run(() => gitAction(kind === 'pull' ? 'git.pull' : 'git.push'), kind === 'pull' ? 'Pulled' : 'Pushed').finally(
      () => setMoving(null),
    )
  }
  const continueOperation = (method: 'git.continueOperation' | 'git.abortOperation') => {
    if (!chat || !binding) throw new Error(tr('Select a repository first.'))
    return store.invoke(chat.computerId, method, chat.taskId, binding.repoId)
  }
  const openConflict = (path: string) => {
    if (!chat || !binding) return
    router.push({ pathname: '/chat/[id]/conflict', params: { id: chat.id, repoId: binding.repoId, path } })
  }
  /** One side for one file, or for every conflicted file when `path` is null (after a confirmation). */
  const chooseSide = (path: string | null, choice: ConflictChoice) => {
    if (!chat || !binding) return
    if (path) {
      void run(
        () => store.invoke(chat.computerId, 'git.resolveConflict', chat.taskId, binding.repoId, path, choice),
        'Resolved and staged.',
      )
      return
    }
    Alert.alert(
      tr(ALL_FILES_TITLE[choice]),
      tr(
        'Every conflict in {0} files is replaced by that side, and each file is staged. Changes Git merged cleanly stay.',
        { 0: conflicted.length },
      ),
      [
        { text: tr('Cancel'), style: 'cancel' },
        {
          text: tr(ALL_FILES_LABEL[choice]),
          onPress: () =>
            void run(async () => {
              const result = await store.invoke(
                chat.computerId,
                'git.resolveAllConflicts',
                chat.taskId,
                binding.repoId,
                choice,
              )
              if (result.skipped.length)
                throw new Error(result.skipped.map((entry) => `${entry.path}: ${entry.error}`).join('\n'))
            }, 'Resolved and staged.'),
        },
      ],
    )
  }
  /** Hands every conflicted file, or only the given ones, to an agent in a new thread in this checkout. */
  const resolveWithAi = async (only?: string[]) => {
    const paths = only ?? conflicted
    if (running.current || !chat || !binding || !paths.length) return
    running.current = true
    setBusy(true)
    try {
      if (!chat.projectId) throw new Error(tr('This checkout is not part of a repository in Ramu.'))
      const started = await startConflictThread(store.invoke, {
        computerId: chat.computerId,
        projectId: chat.projectId.slice(chat.projectId.indexOf(':') + 1),
        workspaceId: chat.mode === 'worktree' ? chat.workspaceId : null,
        repoName: binding.repoName,
        cwd: binding.cwd,
        kind: gates.operation ?? 'merge',
        paths,
        whole: !only,
        settings: chat.settings?.model ? chat.settings : (store.defaults[chat.computerId] ?? DEFAULT_AGENT_SETTINGS),
        say: tr,
      })
      await store.refresh(chat.computerId, new Set([started])).catch(() => {})
      afterDismissals(() =>
        router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(chat.computerId, started) } }),
      )
    } catch (error) {
      notify(plainErrorText(error instanceof Error ? error.message : String(error), tr), true)
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  const generate = async () => {
    if (gates.operation || gates.conflicts)
      throw new Error(
        tr(gates.operation ? 'Finish the rebase or merge in progress first.' : 'Resolve conflicts before committing.'),
      )
    if (!chat || !binding) throw new Error(tr('Select a repository first.'))
    const result = await draftCommit(
      store.invoke,
      chat,
      binding.repoId,
      !staged.length ? unstaged.map((f) => f.path) : undefined,
    )
    setDraft(result)
    setMessage(result.message)
    return result
  }
  /** Commit & Push or Sync on the default branch asks first; null when the person cancels. */
  const chooseBranch = () =>
    chat && binding && (action === 'push' || action === 'sync')
      ? chooseCommitBranch(
          store.invoke,
          { computerId: chat.computerId, taskId: chat.taskId, repoId: binding.repoId },
          action,
          store.appPreferences[chat.computerId]?.defaultCommitBranch,
          tr,
        )
      : Promise.resolve(undefined)
  const commit = () =>
    void run(async () => {
      const blocked = commitBlock(action, gates, changeCount, !!head)
      if (blocked) throw new Error(tr(blocked))
      if (!chat || !binding) throw new Error(tr('Select a repository first.'))
      const onBranch = await chooseBranch()
      if (onBranch === null) return CANCELLED
      const mine =
        !staged.length && unstaged.length
          ? await ownPaths(
              store.invoke,
              chat,
              binding.repoId,
              unstaged.map((f) => f.path),
            )
          : []
      if (mine.length) await call('git.stage', mine)
      // Amending without a new message keeps the one the commit has; everything else drafts one.
      const reused = action === 'amend' && !message.trim() ? commits[0]?.subject : undefined
      const generated = !message.trim() && !reused ? await generate() : null
      const subject = message.trim() || reused || generated!.message
      await store.invoke(
        chat.computerId,
        'git.commit',
        chat.taskId,
        binding.repoId,
        subject,
        generated?.fingerprint ?? (draft?.message === subject ? draft.fingerprint : undefined),
        action === 'amend' ? (head ?? undefined) : undefined,
        action === 'branch'
          ? {
              expectedBranch: branch === '(detached)' ? null : branch,
              newBranch: newBranchName(subject, store.appPreferences[chat.computerId]?.worktreeBranchPrefix),
            }
          : onBranch,
      )
      setMessage('')
      setDraft(null)
      if (action === 'push' || action === 'sync')
        if (action === 'push') await store.invoke(chat.computerId, 'git.push', chat.taskId, binding.repoId)
        else await syncRepo()
    }, 'Commit completed')
  const label = ACTIONS.find((a) => a.key === action)!.label
  const blocked = gates.syncOnly ? null : commitBlock(action, gates, changeCount, !!head)
  const gitAction = (
    method:
      | 'git.fetch'
      | 'git.push'
      | 'git.pull'
      | 'git.popStash'
      | 'git.applyStash'
      | 'git.dropStash'
      | 'git.createBranch'
      | 'git.checkout'
      | 'git.stash'
      | 'git.undoCommit',
    argument?: string,
    stagedOnly?: boolean,
  ) => {
    if (!chat || !binding) throw new Error(tr('Select a repository first.'))
    const pc = chat.computerId,
      task = chat.taskId,
      repoId = binding.repoId
    if (method === 'git.stash') return store.invoke(pc, method, task, repoId, argument ?? '', stagedOnly)
    if (
      method === 'git.popStash' ||
      method === 'git.applyStash' ||
      method === 'git.dropStash' ||
      method === 'git.createBranch' ||
      method === 'git.checkout' ||
      method === 'git.undoCommit'
    )
      return store.invoke(pc, method, task, repoId, argument!)
    return store.invoke(pc, method, task, repoId)
  }
  // A switch rewrites files under every thread in the checkout: while one works, it waits for them, holding new turns.
  const switchTo = (target: string) => {
    if (!chat || !binding) return
    const switched = tr('Switched to {0}', { 0: target })
    void store
      .invoke(chat.computerId, 'files.writer', chat.taskId, binding.repoId)
      .catch(() => ({ active: false }))
      .then(({ active }) => {
        if (!active) return void run(() => gitAction('git.checkout', target), switched)
        Alert.alert(
          tr('Switch when threads finish?'),
          tr(
            'Threads are working in this checkout. Ramu switches to {0} as soon as they finish, and new messages there wait until it has.',
            { 0: target },
          ),
          [
            { text: tr('Cancel'), style: 'cancel' },
            {
              text: tr('Switch when they finish'),
              onPress: () =>
                void run(
                  () =>
                    store.invoke(chat.computerId, 'git.checkout', chat.taskId, binding.repoId, target, {
                      whenIdle: true,
                    }),
                  switched,
                ),
            },
          ],
        )
      })
  }
  const openRevision = (
    revision: { oid: string; stash: boolean },
    info: { subject: string; author?: string; at?: number; ref?: string },
  ) => {
    if (!chat || !binding) return
    tap()
    router.push({
      pathname: '/chat/[id]/revision',
      params: {
        id: chat.id,
        repoId: binding.repoId,
        repoName: binding.repoName,
        ...revisionParams(revision),
        subject: info.subject,
        ...(info.author ? { author: info.author } : {}),
        ...(info.at ? { at: String(info.at) } : {}),
        ...(info.ref ? { ref: info.ref } : {}),
      },
    })
  }
  type MenuItem = { icon: Icon; label: string; onPress: () => void; danger?: boolean; off?: string }
  const confirmUndo = () =>
    Alert.alert(
      tr('Undo last commit?'),
      `${binding?.cwd}\n${commits[0]?.subject ?? ''}\n${tr('Its changes return to the working tree.')}`,
      [
        { text: tr('Cancel'), style: 'cancel' },
        { text: tr('Undo'), onPress: () => void run(() => gitAction('git.undoCommit', head ?? ''), 'Undid commit') },
      ],
    )
  const offline = gates.operation ? 'Finish the rebase or merge in progress first.' : 'This branch has no remote.'
  // Each section is one card in the sheet; an item that cannot run now says why instead of disappearing. Actions the
  // page already shows (stage and unstage all on the group headings, sync beside the branch, create branch in the
  // branch picker) stay off this menu.
  const menu: { title: string; items: MenuItem[] }[] = [
    {
      title: 'Changes',
      items: [
        { icon: RefreshCcw, label: 'Refresh', onPress: () => void (settled ? run(read, 'Refreshed') : staging.read()) },
        {
          icon: Trash2,
          label: 'Discard unstaged changes…',
          danger: true,
          off: unstaged.length ? undefined : 'Nothing to discard.',
          onPress: () => discard(unstaged),
        },
        {
          icon: Undo2,
          label: 'Undo last commit…',
          off: gates.canUndo
            ? undefined
            : commits.length < 2
              ? 'There is no earlier commit to return to.'
              : gates.operation || gates.conflicts
                ? 'Resolve the repository state first.'
                : 'This commit is already on the remote.',
          onPress: confirmUndo,
        },
      ],
    },
    {
      title: 'Stash',
      items: [
        {
          icon: Archive,
          label: 'Stash all changes',
          off: changeCount ? undefined : 'Nothing to stash.',
          onPress: () => void run(() => gitAction('git.stash', `WIP on ${branch}`), 'Stashed'),
        },
        {
          icon: Archive,
          label: 'Stash staged changes',
          off: staged.length ? undefined : 'Nothing is staged.',
          onPress: () => void run(() => gitAction('git.stash', `WIP on ${branch}`, true), 'Stashed'),
        },
        {
          icon: ArchiveRestore,
          label: 'Pop latest stash',
          off: stashes.length ? undefined : 'There are no stashes.',
          onPress: () => void run(() => gitAction('git.popStash', stashes[0]!.oid), 'Popped stash'),
        },
      ],
    },
    {
      title: 'Remote',
      items: [
        {
          icon: ArrowDown,
          label: 'Pull (rebase)',
          off: gates.canRemote ? undefined : offline,
          onPress: () => void run(() => gitAction('git.pull'), 'Pulled'),
        },
        {
          icon: ArrowUp,
          label: 'Push',
          off: gates.canRemote ? undefined : offline,
          onPress: () => void run(() => gitAction('git.push'), 'Pushed'),
        },
        {
          icon: CloudDownload,
          label: 'Fetch',
          off: gates.canRemote ? undefined : offline,
          onPress: () => void run(() => gitAction('git.fetch'), 'Fetched'),
        },
      ],
    },
  ]
  const branchContext = {
    canWrite,
    status: gitStatus ?? { branch: null, entries: [] },
    branches: branchList,
  }
  /** A merge that stops on conflicts opens the first conflicted file; the rest follow from its Next conflicted file. */
  const branchAction = (action: BranchAction) => {
    if (!chat || !binding) return
    let conflicts: string[] = []
    void run(async () => {
      ;({ conflicts } = await runBranchAction(
        store.invoke,
        { computerId: chat.computerId, taskId: chat.taskId, repoId: binding.repoId },
        action,
      ))
    }, BRANCH_DONE[action.kind]).then(() =>
      routeMergeConflicts(
        conflicts,
        {
          showConflicts: () => {
            setTab('changes')
            setOpen('conflicts', true)
          },
          notify: (message) => notify(message, true),
          openConflict,
        },
        tr('Merge stopped on conflicts. Choose a side for each, then finish the merge.'),
      ),
    )
  }
  const createBranch = () => {
    const name = branchName.trim()
    if (!validBranchName(name)) return
    setSheet(null)
    setBranchName('')
    void run(() => gitAction('git.createBranch', name), tr('Created {0}', { 0: name }))
  }

  const group = (head: Omit<Extract<ChangeRow, { kind: 'head' }>, 'kind'>, rows: ChangeRow[]): ChangeRow[] => [
    { kind: 'head', ...head },
    ...(head.open ? rows : []),
  ]
  // Only the rows near the screen are mounted, so a checkout with thousands of changed files opens at once.
  const changeRows: ChangeRow[] =
    tab !== 'changes'
      ? []
      : [
          ...(conflicted.length
            ? group(
                {
                  key: 'head:conflicts',
                  title: tr('Conflicts'),
                  count: shownConflicted.length,
                  needsYou: conflictState.needsYou,
                  open: isOpen('conflicts'),
                  onToggle: () => setOpen('conflicts', !isOpen('conflicts')),
                  // With markers left the sheet holds every bulk step; once none is left only staging remains.
                  action: !canWrite
                    ? undefined
                    : conflictState.resolveAll
                      ? {
                          icon: CheckCheck,
                          label: tr('Accept a side in every conflicted file'),
                          onPress: () => setSheet('conflicts'),
                        }
                      : {
                          icon: Plus,
                          label: tr('Stage resolved ({0})', { 0: resolvedConflicts.length }),
                          onPress: () => setStaged(resolvedConflicts, true),
                        },
                },
                shownConflicted.map((path) => ({ kind: 'conflict', key: `conflict:${path}`, path })),
              )
            : []),
          ...group(
            {
              key: 'head:staged',
              title: tr('Staged Changes'),
              count: shownStaged.length,
              open: isOpen('staged'),
              onToggle: () => setOpen('staged', !isOpen('staged')),
              action: staged.length
                ? {
                    icon: Minus,
                    label: tr('Unstage all changes'),
                    onPress: () =>
                      setStaged(
                        staged.map((f) => f.path),
                        false,
                      ),
                  }
                : undefined,
            },
            shownStaged.map((file) => ({
              kind: 'file',
              key: `staged:${file.path}`,
              file,
              mode: 'staged',
            })),
          ),
          ...group(
            {
              key: 'head:changes',
              title: tr('Changes'),
              count: shownUnstaged.length,
              open: isOpen('changes'),
              onToggle: () => setOpen('changes', !isOpen('changes')),
              action: unstaged.length
                ? {
                    icon: Plus,
                    label: tr('Stage all changes'),
                    onPress: () =>
                      setStaged(
                        unstaged.map((f) => f.path),
                        true,
                      ),
                  }
                : undefined,
            },
            shownUnstaged.map((file) => ({
              kind: 'file',
              key: `changes:${file.path}`,
              file,
              mode: 'changes',
            })),
          ),
        ]
  const renderChangeRow = (row: ChangeRow) => {
    if (row.kind === 'head') return <GroupHead {...row} />
    if (row.kind === 'conflict')
      return (
        <View>
          <ConflictRow
            path={row.path}
            resolved={resolvedConflicts.includes(row.path)}
            onOpen={() => openConflict(row.path)}
            onStage={canWrite ? () => setStaged([row.path], true) : undefined}
            onMenu={
              canWrite
                ? () => {
                    setConflictPath(row.path)
                    setSheet('conflict')
                  }
                : undefined
            }
          />
        </View>
      )
    const { file, mode } = row
    return (
      <View>
        <FileRow
          file={file}
          onOpen={() => openFile.open(binding!.repoId, file.path, { mode })}
          onStage={() => setStaged([file.path], mode === 'changes')}
          onDiscard={
            mode === 'changes' && unstaged.some((entry) => entry.path === file.path) ? () => discard([file]) : undefined
          }
        />
      </View>
    )
  }

  return (
    <Screen bg="canvas">
      <Header
        title={tr('Source Control')}
        search={tab === 'changes' && changeCount > 8}
        subtitle={
          project
            ? `${project.name} · ${chat?.mode === 'worktree' ? tr('worktree') : tr('current checkout')}`
            : undefined
        }
        right={
          <HeaderButton
            icon={Ellipsis}
            systemIcon="ellipsis"
            label={tr('Source control actions')}
            onPress={() => setSheet('menu')}
          />
        }
      />
      {/* The commit box rides the keyboard like the thread composer: padding that follows the keyboard on the UI thread. */}
      <View style={{ flex: 1 }}>
        <PageLegendList
          data={changeRows}
          keyExtractor={(row) => row.key}
          renderItem={({ item }) => renderChangeRow(item)}
          getItemType={(row) => row.kind}
          estimatedItemSize={52}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{ paddingBottom: space.xl }}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets={false}
          keyboardDismissMode="on-drag"
          style={{ backgroundColor: c.surface }}
          ListHeaderComponent={
            <View style={{ paddingHorizontal: space.l, paddingTop: space.s, gap: space.l }}>
              {!binding ? (
                <T tone="text2">{tr('No repository is attached to this thread.')}</T>
              ) : binding.notGit ? (
                <Row
                  onPress={() =>
                    void run(
                      () => store.invoke(chat!.computerId, 'git.init', chat!.taskId, binding.repoId),
                      'Initialized repository',
                    )
                  }
                >
                  <T>{tr('Initialize Git in {0}', { 0: binding.cwd })}</T>
                </Row>
              ) : null}
              {/* One picker instead of tabs: a workspace project can hold any number of repositories. */}
              {repos.length > 1 ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    tap()
                    setSheet('repo')
                  }}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: space.s,
                    minHeight: control.field,
                    paddingHorizontal: space.m,
                    borderRadius: radius.s,
                    backgroundColor: pressed ? c.pressed : c.fill,
                  })}
                >
                  <RepositoryGlyph size={control.icon.default} color={c.text2} />
                  <T weight="600" numberOfLines={1} style={{ flexShrink: 1 }}>
                    {repo}
                  </T>
                  <T size={font.caption} tone="text2" style={{ flex: 1 }} numberOfLines={1}>
                    {!changeCount
                      ? tr('no changes')
                      : changeCount === 1
                        ? tr('1 change')
                        : tr('{count} changes', { count: changeCount })}{' '}
                    · {tr('{count} repositories', { count: repos.length })}
                  </T>
                  <ChevronDown size={control.icon.default} color={c.text2} />
                </Pressable>
              ) : null}

              {/* Branch picker and sync, like the desktop's Git controls. */}
              <View style={{ flexDirection: 'row', gap: space.s }}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    tap()
                    setSheet('branch')
                  }}
                  style={({ pressed }) => ({
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: space.s,
                    minHeight: control.field,
                    paddingHorizontal: space.m,
                    borderRadius: radius.s,
                    backgroundColor: pressed ? c.pressed : c.fill,
                  })}
                >
                  <GitBranch size={control.icon.default} color={c.text2} />
                  <T weight="500" numberOfLines={1} style={{ flex: 1 }}>
                    {branch}
                  </T>
                  <ChevronDown size={control.icon.default} color={c.text2} />
                </Pressable>
                {/* Incoming and outgoing commits are each one tap from pulled or pushed; with neither, Sync. */}
                {moves.length ? (
                  moves.map((step) => (
                    <Button
                      key={step.kind}
                      kind="secondary"
                      size="lg"
                      icon={step.kind === 'pull' ? ArrowDown : ArrowUp}
                      busy={moving === step.kind}
                      disabled={busy || !gates.canRemote}
                      onPress={() => {
                        tap()
                        move(step.kind)
                      }}
                      accessibilityLabel={tr(step.label, { 0: step.count })}
                      title={String(step.count)}
                    />
                  ))
                ) : (
                  <Button
                    kind="secondary"
                    size="lg"
                    icon={published ? RefreshCcw : CloudUpload}
                    disabled={busy || !gates.canRemote}
                    onPress={() => {
                      tap()
                      if (published) sync()
                      else void run(() => gitAction('git.push'), tr('Published {0} to origin', { 0: branch }))
                    }}
                    accessibilityLabel={published ? tr('Sync changes') : tr('Publish branch')}
                    title={published ? `${behind}↓ ${ahead}↑` : tr('Publish')}
                  />
                )}
              </View>

              {gates.operation ? (
                <Notice
                  tone="need"
                  icon={CircleAlert}
                  title={tr(gates.operation === 'rebase' ? 'Rebase in progress' : 'Merge in progress')}
                  actions={
                    <View style={{ flexDirection: 'row', gap: space.s }}>
                      {conflictsLeft > 0 ? (
                        <Button
                          title={tr('Resolve with AI')}
                          disabled={busy || !canWrite}
                          style={{ flex: 1 }}
                          onPress={() => void resolveWithAi()}
                        />
                      ) : gates.conflicts > 0 ? (
                        <Button
                          title={tr('Stage resolved ({0})', { 0: resolvedConflicts.length })}
                          disabled={busy || !canWrite}
                          style={{ flex: 1 }}
                          onPress={() => setStaged(resolvedConflicts, true)}
                        />
                      ) : (
                        <Button
                          title={tr(gates.operation === 'rebase' ? 'Continue rebase' : 'Finish merge')}
                          disabled={busy || !canWrite}
                          style={{ flex: 1 }}
                          onPress={() => void run(() => continueOperation('git.continueOperation'), 'Continued')}
                        />
                      )}
                      <Button
                        kind="secondary"
                        title={tr(gates.operation === 'rebase' ? 'Abort rebase' : 'Abort merge')}
                        disabled={busy}
                        style={{ flex: 1 }}
                        onPress={() =>
                          Alert.alert(
                            tr(gates.operation === 'rebase' ? 'Abort the rebase?' : 'Abort the merge?'),
                            tr('Your branch returns to how it was before it started.'),
                            [
                              { text: tr('Cancel'), style: 'cancel' },
                              {
                                text: tr('Abort'),
                                style: 'destructive',
                                onPress: () => void run(() => continueOperation('git.abortOperation'), 'Aborted'),
                              },
                            ],
                          )
                        }
                      />
                    </View>
                  }
                >
                  {!gates.conflicts
                    ? tr(
                        gates.operation === 'rebase'
                          ? 'Rebasing. Every conflict is resolved, so the rebase can go on.'
                          : 'Merging. Every conflict is resolved, so the merge can be finished.',
                      )
                    : conflictsLeft === 0
                      ? tr(
                          gates.operation === 'rebase'
                            ? 'Rebasing. Every conflict is resolved; stage the files to go on.'
                            : 'Merging. Every conflict is resolved; stage the files to finish.',
                        )
                      : conflictsLeft === 1
                        ? tr('1 file still has conflicts. Open it to choose a side, or let AI resolve it.')
                        : tr('{0} files still have conflicts. Open each to choose a side, or let AI resolve them.', {
                            0: conflictsLeft,
                          })}
                </Notice>
              ) : null}
              {chat && binding && gitStatus && !hasRemote && gitStatus.branch && !gates.operation ? (
                <PublishRepository
                  computerId={chat.computerId}
                  taskId={chat.taskId}
                  repoId={binding.repoId}
                  repoName={binding.repoName}
                  readOnly={!canWrite}
                  onPublished={() => {
                    void read().catch(() => {})
                    say('Published to GitHub')
                  }}
                  onError={(text) => notify(text, true)}
                />
              ) : null}
              {/* A merge or rebase finishes from its card; a pull request step beside it would compete. */}
              {chat && binding && hasRemote && gitStatus?.branch && !gates.operation ? (
                <CurrentPullRequest
                  chat={chat}
                  repoId={binding.repoId}
                  branch={gitStatus.branch}
                  readOnly={!canWrite}
                  onError={(text) => notify(text, true)}
                />
              ) : null}
              {chat && binding && hasRemote ? (
                // The repository's other pull requests are on the Pull requests tab, narrowed to this repository.
                <Pressable
                  accessibilityRole="link"
                  onPress={() => {
                    tap()
                    router.navigate(workHref('pulls', { computer: chat.computerId, repo: binding.repoId }))
                  }}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: space.s,
                    minHeight: control.field,
                    marginTop: -space.s,
                    paddingHorizontal: space.m,
                    borderRadius: radius.s,
                    backgroundColor: pressed ? c.pressed : c.fill,
                  })}
                >
                  <GitPullRequest size={control.icon.default} color={c.text2} />
                  <T weight="500" numberOfLines={1} style={{ flex: 1 }}>
                    {tr('All pull requests in {0}', { 0: binding.repoName })}
                  </T>
                  <ChevronRight size={control.icon.default} color={c.text2} />
                </Pressable>
              ) : null}
              <Segmented
                value={tab}
                onChange={setTab}
                options={[
                  { key: 'changes', label: tr('Changes'), count: changeCount },
                  { key: 'commits', label: tr('Commits'), count: commitPages.more ? undefined : commits.length },
                  { key: 'stashes', label: tr('Stashes'), count: stashes.length },
                ]}
              />
            </View>
          }
          ListFooterComponent={
            tab === 'changes' ? (
              <View style={{ paddingHorizontal: space.l, paddingTop: space.l, gap: space.l }}>
                {needle && !shownStaged.length && !shownUnstaged.length && !shownConflicted.length ? (
                  <T tone="text2">{tr('No changed file matches.')}</T>
                ) : null}
                {!changeCount ? <T tone="text2">{tr('No changes in this checkout.')}</T> : null}
              </View>
            ) : (
              // Commits come a page at a time and stashes are few, so both are drawn whole below the tabs.
              <View style={{ marginTop: space.l }}>
                {tab === 'commits' ? (
                  commits.length ? (
                    <>
                      {commits.map((x) => (
                        <View key={x.oid}>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={tr('Open commit {hash}', { hash: x.oid.slice(0, 7) })}
                            onPress={() =>
                              openRevision(
                                { oid: x.oid, stash: false },
                                { subject: x.subject, author: x.author, at: x.timestamp },
                              )
                            }
                            style={({ pressed }) => ({
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: space.m,
                              paddingHorizontal: space.l,
                              paddingVertical: space.m,
                              minHeight: 56,
                              backgroundColor: pressed ? c.pressed : 'transparent',
                            })}
                          >
                            <View
                              style={{
                                width: 8,
                                height: 8,
                                borderRadius: 4,
                                borderWidth: 1.5,
                                borderColor: x.incoming ? c.ok : x.outgoing ? c.accent : c.text2,
                                backgroundColor: x.incoming ? c.ok : x.outgoing ? c.accent : 'transparent',
                              }}
                            />
                            <View style={{ flex: 1, gap: 2 }}>
                              <T size={font.body} weight="500" numberOfLines={1}>
                                {x.subject}
                              </T>
                              <T size={font.caption} tone="text2" numberOfLines={1}>
                                {x.author} · {ago(x.timestamp)}
                                {x.incoming ? ` · ${tr('not pulled')}` : x.outgoing ? ` · ${tr('not pushed')}` : ''}
                              </T>
                            </View>
                            <T size={font.caption} mono tone="text2" numberOfLines={1} style={{ flexShrink: 0 }}>
                              {x.oid.slice(0, 7)}
                            </T>
                            <ChevronRight size={16} color={c.text2} />
                          </Pressable>
                        </View>
                      ))}
                      <LoadMoreRow
                        label={tr('Load more commits')}
                        more={commitPages.more}
                        loading={commitPages.loading}
                        error={commitPages.error}
                        onLoadMore={() => void commitPages.loadMore()}
                      />
                    </>
                  ) : (
                    <T size={font.control} tone="text2" style={{ padding: space.l }}>
                      {tr('No commits yet.')}
                    </T>
                  )
                ) : stashes.length ? (
                  stashes.map((s, i) => (
                    <View key={s.oid + i}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={tr('Open {ref}', { ref: s.ref })}
                        onPress={() => openRevision({ oid: s.oid, stash: true }, { subject: s.subject, ref: s.ref })}
                        style={({ pressed }) => ({
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: space.m,
                          paddingHorizontal: space.l,
                          paddingVertical: space.m,
                          minHeight: 56,
                          backgroundColor: pressed ? c.pressed : 'transparent',
                        })}
                      >
                        <Archive size={16} color={c.text2} />
                        <View style={{ flex: 1, gap: 2 }}>
                          <T size={font.body} weight="500" numberOfLines={1}>
                            {stashTitle(s.subject)}
                          </T>
                          <T size={font.caption} mono tone="text2" numberOfLines={1}>
                            {s.ref}
                          </T>
                        </View>
                        <ChevronRight size={16} color={c.text2} />
                      </Pressable>
                    </View>
                  ))
                ) : (
                  <T size={font.control} tone="text2" style={{ padding: space.l }}>
                    {tr('No saved stashes. Stash changes from the ⋯ menu to set them aside.')}
                  </T>
                )}
              </View>
            )
          }
        />
        {tab === 'changes' && binding && !binding.notGit && !gates.operation ? (
          // Follows the keyboard on the UI thread; the column keeps space.s between the box and the keys.
          <KeyboardPadding
            style={{ backgroundColor: c.surface, borderTopWidth: 0.5, borderTopColor: c.line2, paddingTop: space.s }}
            gap={Math.max(insets.bottom, space.s) - space.s}
          >
            <ReadableColumn style={{ gap: space.s, paddingHorizontal: space.l, paddingBottom: space.s }}>
              {/* The draft button stays on the last line as the message grows, centred on a single line. */}
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'flex-end',
                  backgroundColor: c.fill,
                  borderRadius: radius.s,
                  paddingRight: space.xs,
                }}
              >
                <TextInput
                  value={message}
                  onChangeText={setMessage}
                  multiline
                  placeholder={tr('Message (leave empty for AI to write one)')}
                  placeholderTextColor={c.text3}
                  style={{
                    flex: 1,
                    color: c.text,
                    fontSize: font.body,
                    minHeight: control.field,
                    maxHeight: 140,
                    paddingHorizontal: space.m,
                    paddingTop: space.m,
                    paddingBottom: space.m,
                  }}
                />
                <View style={{ height: control.field, justifyContent: 'center' }}>
                  <IconButton
                    icon={Sparkles}
                    label={tr('Draft a commit message from staged changes')}
                    size={36}
                    tone="accent"
                    onPress={() => void run(generate, 'Drafted commit message')}
                  />
                </View>
              </View>
              <SplitButton
                size="lg"
                icon={gates.syncOnly ? RefreshCcw : Check}
                title={
                  busy
                    ? tr('Working…')
                    : gates.syncOnly
                      ? published
                        ? `${tr('Sync changes')} ${behind}↓ ${ahead}↑`
                        : tr('Publish branch')
                      : tr(label)
                }
                busy={busy}
                disabled={!!blocked}
                onPress={() => {
                  tap()
                  if (!gates.syncOnly) commit()
                  else if (published) sync()
                  else void run(() => gitAction('git.push'), tr('Published {0} to origin', { 0: branch }))
                }}
                menuLabel={tr('Commit options')}
                onMenu={() => {
                  tap()
                  setSheet('action')
                }}
              />
              <T
                size={font.caption}
                tone={blocked && blocked !== 'No changes in this checkout.' ? 'need' : 'text2'}
                style={{ textAlign: 'center' }}
              >
                {blocked
                  ? tr(blocked)
                  : gates.syncOnly
                    ? published
                      ? tr('Everything is committed. Sync to match the remote.')
                      : tr('Everything is committed. Publish the branch to share it.')
                    : action === 'amend' && !changeCount
                      ? tr('Rewords the last commit with the message above.')
                      : staged.length
                        ? tr(staged.length === 1 ? 'Commits 1 staged file.' : 'Commits {count} staged files.', {
                            count: staged.length,
                          })
                        : tr(
                            unstaged.length === 1
                              ? 'Nothing staged: stages and commits the 1 change.'
                              : 'Nothing staged: stages and commits all {count} changes.',
                            { count: unstaged.length },
                          )}
              </T>
            </ReadableColumn>
          </KeyboardPadding>
        ) : null}
      </View>

      {toast ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: space.m,
            right: space.m,
            // Every outcome reads where the action was taken, as the app's other toasts do.
            bottom: Math.max(insets.bottom, space.m),
          }}
        >
          <Glass
            floating
            radius={radius.l}
            style={{
              paddingHorizontal: space.l,
              paddingVertical: space.m,
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.s,
            }}
          >
            {toast.failed ? <CircleAlert size={15} color={c.bad} /> : <Check size={15} color={c.ok} />}
            <T size={font.control} weight="500" numberOfLines={3} accessibilityLiveRegion="polite" style={{ flex: 1 }}>
              {toast.text}
            </T>
          </Glass>
        </View>
      ) : null}

      <PickSheet open={sheet === 'repo'} onClose={() => setSheet(null)} title={tr('Repository')}>
        <SheetGroup footer={tr('Each repository has its own branch, changes, commits and stashes.')}>
          {[...repos]
            .sort((a, b) => files.filter((f) => f.repo === b).length - files.filter((f) => f.repo === a).length)
            .map((r) => {
              const n = files.filter((f) => f.repo === r).length
              return (
                <SheetOption
                  key={r}
                  icon={RepositoryGlyph}
                  title={r}
                  help={project?.root ? `${project.root}/${r}` : undefined}
                  selected={r === repo}
                  trailing={n ? <Pill tone="need">{String(n)}</Pill> : null}
                  onPress={() => {
                    setRepo(r)
                    setSheet(null)
                  }}
                />
              )
            })}
        </SheetGroup>
      </PickSheet>

      <PickSheet open={sheet === 'branch'} onClose={() => setSheet(null)} title={tr('Switch branch')}>
        <SheetGroup title={tr('Branches')}>
          {[...(branchGroups.current ? [branchGroups.current] : []), ...branchGroups.branches].map(({ name }) => (
            <SheetOption
              key={name}
              icon={GitBranch}
              title={name}
              selected={name === branch}
              onPress={() => {
                setSheet(null)
                if (name !== branch) switchTo(name)
              }}
            />
          ))}
        </SheetGroup>
        {branchGroups.elsewhere.length ? (
          <SheetGroup title={tr('In other worktrees')}>
            {branchGroups.elsewhere.map(({ name, worktree }) => (
              <SheetOption
                key={name}
                icon={RepositoryGlyph}
                title={name}
                help={tr('Checked out in {0}. Open that worktree to work on it.', {
                  0: worktreeNames.get(worktree) ?? worktree,
                })}
                disabled
              />
            ))}
          </SheetGroup>
        ) : null}
        <SheetGroup>
          <SheetOption
            icon={GitBranchPlus}
            title={tr('Create branch…')}
            help={tr('Start a new branch from {branch}.', { branch })}
            onPress={() => {
              setSheet(null)
              setTimeout(() => setSheet('newBranch'), 300)
            }}
          />
        </SheetGroup>
        <BranchActionOptions
          context={branchContext}
          busy={busy}
          onPick={(next) => {
            setSheet(null)
            setTimeout(() => setBranchSheet(next), 300)
          }}
        />
      </PickSheet>
      <BranchActionSheets
        sheet={branchSheet}
        context={branchContext}
        busy={busy}
        onClose={() => setBranchSheet(null)}
        onRun={branchAction}
      />

      <Sheet
        open={sheet === 'newBranch'}
        onClose={() => {
          setSheet(null)
          setBranchName('')
        }}
        title={tr('Create branch')}
      >
        <View style={{ paddingHorizontal: space.l, gap: space.m }}>
          <T tone="text2">{tr('The new branch starts from {branch} and is checked out right away.', { branch })}</T>
          <TextField
            value={branchName}
            onChangeText={setBranchName}
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={200}
            placeholder="feature/name"
            accessibilityLabel={tr('Branch name')}
            returnKeyType="done"
            onSubmitEditing={createBranch}
            error={
              branchName.trim() && !validBranchName(branchName.trim())
                ? tr('Use letters, numbers, “/”, “-”, “_” and “.” without spaces.')
                : null
            }
          />
          <Button
            title={tr('Create and switch')}
            disabled={!validBranchName(branchName.trim()) || branches.includes(branchName.trim())}
            onPress={createBranch}
          />
        </View>
      </Sheet>

      <Sheet open={sheet === 'action'} onClose={() => setSheet(null)} title={tr('Commit')}>
        <SheetGroup footer={tr('Your choice stays for this session. Commit & Push and Commit & Sync need a remote.')}>
          {ACTIONS.map((a) => {
            const off =
              a.key === 'amend'
                ? !gates.canAmend
                  ? 'There is no commit to amend yet.'
                  : null
                : (a.key === 'push' || a.key === 'sync') && !gates.canRemote
                  ? gates.operation
                    ? 'Finish the rebase or merge in progress first.'
                    : 'This branch has no remote to push to.'
                  : null
            return (
              <SheetOption
                key={a.key}
                title={tr(a.label)}
                help={off ? tr(off) : tr(a.help)}
                selected={a.key === action}
                disabled={!!off}
                onPress={() => {
                  actionPicked.current = true
                  setAction(a.key)
                  setSheet(null)
                }}
              />
            )
          })}
        </SheetGroup>
      </Sheet>

      <Sheet open={sheet === 'conflicts'} onClose={() => setSheet(null)} title={tr('Conflicts')}>
        <SheetGroup>
          {conflictState.stageResolved ? (
            <SheetOption
              icon={Plus}
              title={tr('Stage resolved ({0})', { 0: resolvedConflicts.length })}
              disabled={busy}
              onPress={() => {
                setSheet(null)
                setStaged(resolvedConflicts, true)
              }}
            />
          ) : null}
          <SheetOption
            icon={Sparkles}
            title={tr('Resolve with AI')}
            disabled={busy}
            onPress={() => {
              setSheet(null)
              void resolveWithAi()
            }}
          />
        </SheetGroup>
        <SheetGroup
          footer={tr(
            'Every conflict in {0} files is replaced by that side, and each file is staged. Changes Git merged cleanly stay.',
            { 0: conflicted.length },
          )}
        >
          {CHOICES.map((choice) => (
            <SheetOption
              key={choice}
              icon={CheckCheck}
              title={tr(ALL_FILES_LABEL[choice])}
              disabled={busy}
              onPress={() => {
                setSheet(null)
                chooseSide(null, choice)
              }}
            />
          ))}
        </SheetGroup>
      </Sheet>

      <Sheet open={sheet === 'conflict'} onClose={() => setSheet(null)} title={conflictPath ?? ''}>
        <SheetGroup>
          <SheetOption
            icon={FileWarning}
            title={tr('Open conflicts')}
            help={tr('Choose a side for each conflict in {0}', { 0: conflictPath ?? '' })}
            onPress={() => {
              setSheet(null)
              if (conflictPath) afterDismissals(() => openConflict(conflictPath))
            }}
          />
        </SheetGroup>
        <SheetGroup>
          {CHOICES.map((choice) => (
            <SheetOption
              key={choice}
              icon={Check}
              title={tr(CHOICE_LABEL[choice])}
              disabled={busy}
              onPress={() => {
                setSheet(null)
                if (conflictPath) chooseSide(conflictPath, choice)
              }}
            />
          ))}
        </SheetGroup>
        <SheetGroup>
          <SheetOption
            icon={Sparkles}
            title={tr('Resolve this file with AI')}
            disabled={busy}
            onPress={() => {
              setSheet(null)
              if (conflictPath) void resolveWithAi([conflictPath])
            }}
          />
          <SheetOption
            icon={Plus}
            title={tr('Mark resolved')}
            help={tr('Mark resolved after editing it yourself')}
            disabled={busy}
            onPress={() => {
              setSheet(null)
              if (conflictPath) setStaged([conflictPath], true)
            }}
          />
        </SheetGroup>
      </Sheet>

      <Sheet open={sheet === 'menu'} onClose={() => setSheet(null)} title={tr('Source control')}>
        {menu.map((group) => (
          <SheetGroup key={group.title} title={tr(group.title)}>
            {group.items.map((item) => (
              <SheetOption
                key={item.label}
                icon={item.icon}
                title={tr(item.label)}
                help={item.off ? tr(item.off) : undefined}
                danger={item.danger}
                disabled={!!item.off || busy}
                onPress={() => {
                  setSheet(null)
                  setTimeout(item.onPress, 300)
                }}
              />
            ))}
          </SheetGroup>
        ))}
      </Sheet>
      {tab === 'changes' && changeCount > 8 ? (
        // The commit box owns the bottom edge, so the filter is a search button in the navigation bar.
        <BottomSearch
          placement="header"
          value={filter}
          onChangeText={setFilter}
          placeholder={translate(store.language, 'Filter {count} files', { count: changeCount })}
        />
      ) : null}
    </Screen>
  )
}
