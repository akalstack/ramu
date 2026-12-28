import { ActionError } from './Screen'
import { Spinner } from './Spinner'
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { HOST_FILES_REPO, hostFilesBinding, shownFilePath } from '@ramu/shared/workspace/fileLinks'
import { isScratchpadRepo, scratchpadFolderBinding } from '@ramu/shared/workspace/scratchpad'
import {
  AccessibilityInfo,
  Alert,
  Linking,
  Platform,
  ScrollView,
  TextInput,
  View,
  useWindowDimensions,
  type ScrollViewInstance,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { clampedScrollOffset, resetToTopOffset, scrollRange, type ScrollMetrics } from '../runtime/revealOffset'
import {
  CaseSensitive,
  Check,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  Copy,
  File,
  FileCode,
  FileLock,
  FileQuestion,
  FolderOpen,
  FolderSearch,
  Search,
  Pencil,
  Plus,
  MessageSquarePlus,
  WifiOff,
  X,
} from '../icons'
import { fileProblemView, systemErrorKind, type FileProblemKind } from '@ramu/shared/systemErrors'
import { Nothing } from './NeedsYouParts'
import { mediaKind, type MediaKind } from '@ramu/shared/mediaFile'
import { FileMedia } from './FileMedia'
import { Stack, useFocusEffect, useRouter } from 'expo-router'
import { copyText, failed } from '../runtime/feedback'
import { useT, useSay } from '../i18n'
import { useWorkspaces } from '../runtime/useWorkspaces'
import { ExplorerDraftError, type NewComposerOrigin } from '../runtime/composerDrafts'
import type { GitStatusEntry, RepositoryBinding } from '@ramu/shared/types'
import { TEXT_SCALE, font, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { changedFile } from '../runtime/diff'
import type { ChangedFile } from '../runtime/types'
import { Header, HeaderButton, HeaderMenu, PageLegendList, Screen } from '../components/Screen'
import type { LegendListRef } from '@legendapp/list/react-native'
import { DIFF_LINES_INSET, DiffLines } from '../components/DiffLines'
import { DiffOverviewStrip } from '../components/DiffOverviewStrip'
import { diffChanges } from '@ramu/shared/review/diffOverview'
import { changeOffset, stepChange, type DiffRows } from '../runtime/diffStrip'
import { CodeTokens, grammarFor, highlightLines } from '../components/Code'
import { Markdown, ReferenceContext, type ReferenceActions } from '../components/Markdown'
import { markdownLinkTarget, previewImagePath } from '@ramu/shared/workspace/fileLinks'
import { useOpenLink } from '../runtime/openFile'
import { diffMethod, type Revision } from '../runtime/gitRevision'
import { Button, IconButton, Segmented, Sheet, T } from '../components/ui'
import { ImagePager } from './ImageViewer'
import { findInLines, markTokens, matchFrom, matchOffset, matchesByLine, type FileMatch } from '../runtime/fileFind'
import { FindBar } from './FindBar'
import { KeyboardPadding } from './Keyboard'
import { SheetGroup, SheetOption } from './SheetOptions'
import { useFolderPictures } from '../runtime/useFolderPictures'
import { FLOATING_ACTION_CLEARANCE, FloatingActionButton } from './FloatingActionButton'

type Mode = 'file' | 'changes' | 'staged' | 'revision'
const PROBLEM_ICONS: Record<FileProblemKind, typeof File> = {
  missing: File,
  denied: FileLock,
  folder: FolderOpen,
  tooLarge: File,
  binary: FileCode,
  offline: WifiOff,
  unknown: CircleHelp,
}
const MARKDOWN = /\.(md|markdown|mdx)$/i
// SVG opens as a picture, like Markdown opens rendered; Source shows the code.
const SVG = /\.svg$/i
const LINE_HEIGHT = 18
const LINE_NUMBER_WIDTH = 38

/**
 * One screen for every way the desktop opens a file: the file itself, its unstaged changes, or its staged changes.
 * Text is virtualized by line, images pinch to zoom, and a link with a line number lands on that line.
 */
const CodeLine = memo(function CodeLine({
  line,
  number,
  tokens,
  highlighted,
  wash,
  matches,
  current,
}: {
  line: string
  number: number
  tokens?: Parameters<typeof CodeTokens>[0]['tokens']
  highlighted: boolean
  wash: string
  /** What a find is on in this line, and the column of the one being shown. */
  matches?: readonly FileMatch[]
  current?: number
}) {
  const shown = matches ? markTokens(tokens ?? [{ text: line }], matches, current) : tokens
  return (
    <View style={{ flexDirection: 'row', backgroundColor: highlighted ? wash : 'transparent' }}>
      <T
        size={font.micro}
        mono
        tone="text3"
        style={{ width: LINE_NUMBER_WIDTH, paddingRight: space.s, textAlign: 'right', lineHeight: LINE_HEIGHT }}
      >
        {number}
      </T>
      <T size={font.caption} mono tone="text2" copyable={line} style={{ flex: 1, lineHeight: LINE_HEIGHT }}>
        {line === '' ? ' ' : shown ? <CodeTokens tokens={shown} /> : line}
      </T>
    </View>
  )
})

/** Bigger files are read-only on the phone, where one text field would be slow to scroll and type in. */
const MAX_EDIT_CHARS = 200_000
/** Above this the text being edited stays plain, so typing stays quick. */
const MAX_HIGHLIGHT_EDIT = 30_000

export function FileViewer({
  computerId,
  contextId: taskId,
  repoId,
  path: opened,
  line,
  initial,
  revision,
  composer,
  readOnly,
}: {
  computerId?: string
  contextId?: string
  repoId: string
  path: string
  line?: string
  initial?: Exclude<Mode, 'revision'> | 'all'
  /** A file as one commit or stash changed it: opened from its row in Source Control, read-only. */
  revision?: Revision
  composer?: NewComposerOrigin
  /** Another thread's file, opened from a chat's Explorer: never edited from here. */
  readOnly?: boolean
}) {
  const say = useSay()
  const insets = useSafeAreaInsets()
  const store = useStore()
  const router = useRouter()
  const t = useT()
  // The file on screen: the one opened, until a swipe moves to another picture of its folder.
  const [moved, setMoved] = useState({ from: opened, to: opened })
  const path = moved.from === opened ? moved.to : opened
  const identity = JSON.stringify([computerId, taskId, repoId, path, revision])
  // The checkouts belong to the thread, whichever of its files is shown.
  const checkouts = JSON.stringify([computerId, taskId])
  const online = !!computerId && store.isOnline(computerId)
  const catalog = useWorkspaces(computerId ?? '', !!taskId?.startsWith('worktree:'))
  const [referenceError, setReferenceError] = useState('')
  const [reviewDraft, setReviewDraft] = useState(false)
  const [adding, setAdding] = useState(false)
  const addition = useRef(false)
  const activeIdentity = useRef(identity)
  activeIdentity.current = identity
  const { c, textSize } = useTheme()
  const { width } = useWindowDimensions()
  const [mode, setMode] = useState<Mode>(revision ? 'revision' : initial === 'all' ? 'changes' : (initial ?? 'file'))
  const [preview, setPreview] = useState(!(Number(line) > 0))
  // A picture is shown by the folder's viewer, which reads it and the ones beside it itself; an SVG's source is text.
  const picture = mode === 'file' && mediaKind(path) === 'image' && (preview || !SVG.test(path))
  const readIdentity = JSON.stringify([identity, mode, picture])
  const activeRead = useRef(readIdentity)
  activeRead.current = readIdentity
  useFocusEffect(
    useCallback(() => {
      activeRead.current = readIdentity
      addition.current = false
      setAdding(false)
      return () => {
        activeRead.current = ''
      }
    }, [readIdentity]),
  )
  type FileState =
    | { kind: 'loading' }
    | { kind: 'error'; error: unknown }
    | { kind: 'text'; lines: string[]; raw: string; hash?: string }
    | { kind: 'picture' }
    | { kind: 'unsupported'; note: string }
    | { kind: 'media'; media: MediaKind | null; why?: 'binary' | 'tooLarge' }
    | { kind: 'diff'; file: ChangedFile | null }
  // Bumped to read the file again: Retry, a restore, or the file coming back on the host.
  const [attempt, setAttempt] = useState(0)
  const [file, setFile] = useState<{ owner: string; value: FileState }>({
    owner: readIdentity,
    value: { kind: 'loading' },
  })
  const [loading] = useState<FileState>({ kind: 'loading' })
  const state: FileState = file.owner === readIdentity ? file.value : loading
  const [scope, setScope] = useState<{
    owner: string
    bindings: RepositoryBinding[]
    loading: boolean
    error?: string
  }>({
    owner: checkouts,
    bindings: [],
    loading: online,
  })
  const hostFiles = useMemo(
    () =>
      repoId === HOST_FILES_REPO && taskId
        ? hostFilesBinding(taskId)
        : isScratchpadRepo(repoId) && taskId
          ? scratchpadFolderBinding(taskId, repoId)
          : undefined,
    [repoId, taskId],
  )
  const binding = hostFiles ?? (scope.owner === checkouts ? scope.bindings.find((b) => b.repoId === repoId) : undefined)
  const repoName = binding?.repoName ?? ''
  const gitAvailable = !!binding && !binding.folderOnly && !binding.notGit
  const openLink = useOpenLink(computerId, taskId, (targetRepo, targetPath, targetLine) =>
    router.push({
      pathname: '/file',
      params: {
        computer: computerId!,
        ctx: taskId!,
        repoId: targetRepo,
        path: targetPath,
        ...(targetLine ? { line: String(targetLine) } : {}),
        ...(composer
          ? {
              composerProject: composer.projectId,
              ...(composer.draftContext ? { draftContext: composer.draftContext } : {}),
            }
          : {}),
      },
    }),
  )
  // Links in a Markdown preview resolve from this document, as on the desktop: relative files and folders open here,
  // relative images draw from the same repository.
  const markdownActions: ReferenceActions = {
    openFile: (href) => {
      const target = markdownLinkTarget(path, href)
      if (!target) return
      if (target.kind === 'local') void openLink(target.href)
      else if (binding) void openLink(`${binding.cwd.replace(/\/$/, '')}/${target.path}`)
    },
    openUrl: (url) => void Linking.openURL(url).catch(() => {}),
    image: async (href) => {
      const local = previewImagePath(path, href)
      if (!local || !computerId || !taskId) return null
      return (await store.invoke(computerId, 'files.media', taskId, repoId, local)).url
    },
  }
  const target = line && Number.isSafeInteger(Number(line)) && Number(line) > 0 ? Number(line) : undefined
  // The text being edited, or null while only viewing.
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // The text being edited is coloured like the viewer, re-highlighted as it changes. The coloured spans must spell out
  // exactly the field's text or the cursor would jump, so anything that does not round-trip (or a long file, where
  // highlighting every keystroke would lag) is edited plain.
  const editingTokens = useMemo(() => {
    if (draft === null || draft.length > MAX_HIGHLIGHT_EDIT) return null
    const lines = highlightLines(draft, grammarFor(draft, path))
    if (!lines) return null
    const rebuilt = lines.map((tokens) => tokens.map((token) => token.text).join('')).join('\n')
    return rebuilt === draft ? lines : null
  }, [draft, path])
  const editor = useRef<ComponentRef<typeof TextInput>>(null)
  // Where the cursor is in the text being edited, so a find starts there as the desktop's editor does.
  const caret = useRef(0)
  const [finding, setFinding] = useState(false)
  const [query, setQuery] = useState('')
  const [matchCase, setMatchCase] = useState(false)
  const [stepped, setStepped] = useState<number | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => {
    if (target !== undefined && path === opened) setPreview(false)
  }, [identity, target, path, opened])
  const list = useRef<LegendListRef>(null)
  const initialInsetTop = Platform.OS === 'ios' ? insets.top + 44 : 0
  const listScroll = useRef<ScrollMetrics>({
    offset: -initialInsetTop,
    viewport: 0,
    content: 0,
    insetTop: initialInsetTop,
    insetBottom: 0,
  })
  // A diff's rows are all one height, so its changes are found and scrolled to by row index.
  const diffFile = state.kind === 'diff' ? state.file : null
  const changes = useMemo(() => diffChanges(diffFile?.lines ?? []), [diffFile])
  const scroller = useRef<ScrollViewInstance>(null)
  const [scroll, setScroll] = useState<ScrollMetrics>({
    offset: -initialInsetTop,
    viewport: 0,
    content: 0,
    insetTop: initialInsetTop,
    insetBottom: 0,
  })
  // The floating action drops its label once the page has moved off the top.
  const [scrolled, setScrolled] = useState(false)
  const scrollRef = useRef(scroll)
  scrollRef.current = scroll
  const [diffBox, setDiffBox] = useState<{ y: number; height: number } | null>(null)
  const lastJump = useRef<{ index: number; offset: number } | null>(null)
  const lastReadIdentity = useRef(readIdentity)
  useEffect(() => {
    if (lastReadIdentity.current === readIdentity) return
    lastReadIdentity.current = readIdentity
    lastJump.current = null
    setDiffBox(null)
    const scrollerTop = resetToTopOffset(scrollRef.current)
    if (scrollerTop !== null) scroller.current?.scrollTo({ y: scrollerTop, animated: false })
    if (!target) {
      const listTop = resetToTopOffset(listScroll.current)
      if (listTop !== null) list.current?.scrollToOffset({ offset: listTop, animated: false })
    }
  }, [readIdentity, target])
  const rowCount = diffFile?.lines.length ?? 0
  const diffRows: DiffRows | null =
    diffBox && rowCount
      ? { top: diffBox.y + DIFF_LINES_INSET, rowHeight: (diffBox.height - 2 * DIFF_LINES_INSET) / rowCount }
      : null
  const { max: maxOffset } = scrollRange(scroll)
  const jumpTo = (index: number) => {
    const change = changes[index]
    if (!change || !diffRows) return
    const desired = changeOffset(change, diffRows, maxOffset)
    const to = clampedScrollOffset(desired, scrollRef.current)
    lastJump.current = { index, offset: to ?? scrollRef.current.offset }
    if (to !== null) scroller.current?.scrollTo({ y: to, animated: true })
    // Said aloud, so stepping with a screen reader tells where each change is and how big.
    const where =
      change.firstLine === undefined
        ? ''
        : change.firstLine === change.lastLine
          ? `${say('Line {0}', { 0: change.firstLine })} · `
          : `${say('Lines {0}', { 0: `${change.firstLine}–${change.lastLine}` })} · `
    AccessibilityInfo.announceForAccessibility(`${where}+${change.added} −${change.removed}`)
  }
  const stepTo = (direction: 'next' | 'previous') =>
    diffRows ? stepChange(changes, direction, scroll.offset, diffRows, lastJump.current) : -1
  const step = (direction: 'next' | 'previous') => {
    const index = stepTo(direction)
    if (index >= 0) jumpTo(index)
  }
  const name = path?.split('/').at(-1) ?? ''
  const dir = path?.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''

  useEffect(() => {
    setReferenceError('')
    setReviewDraft(false)
    addition.current = false
    setAdding(false)
  }, [identity])

  useEffect(() => {
    let alive = true
    // A lost connection keeps the checkouts already known, so what is on screen stays.
    setScope((now) =>
      now.owner === checkouts ? { ...now, loading: online } : { owner: checkouts, bindings: [], loading: online },
    )
    if (computerId && taskId && online)
      void store.invoke(computerId, 'files.explorerBindings', taskId).then(
        (bindings) => {
          if (alive) setScope({ owner: checkouts, bindings, loading: false })
        },
        (error) => {
          if (alive)
            setScope({
              owner: checkouts,
              bindings: [],
              loading: false,
              error: error instanceof Error ? error.message : String(error),
            })
        },
      )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [checkouts, online] by design; the values it reads beyond these are current as of that run
  }, [checkouts, online])

  useEffect(() => {
    if (!computerId || !taskId || !repoId || !path || !online || !binding || binding.setupState !== 'ready') return
    // A file being edited is not read again when the host comes back. The fresh read would put the disk's new hash
    // under the edit, and Save would then overwrite a change made on the host without asking.
    if (draft !== null && file.owner === readIdentity && file.value.kind === 'text') return
    let alive = true
    // A file read again because it changed stays on screen until the new one is here.
    setFile((shown) =>
      shown.owner === readIdentity && shown.value.kind !== 'error'
        ? shown
        : { owner: readIdentity, value: { kind: 'loading' } },
    )
    const run = async () => {
      if (mode !== 'file') {
        if (!gitAvailable) return { kind: 'unsupported' as const, note: t.fileNoGit }
        const diff =
          mode === 'revision' && revision
            ? await store.invoke(computerId, diffMethod(revision), taskId, repoId, revision.oid, path)
            : await store.invoke(
                computerId,
                'git.diff',
                taskId,
                repoId,
                path,
                mode === 'changes' ? 'all' : mode === 'staged',
              )
        return {
          kind: 'diff' as const,
          file: diff.original === diff.modified ? null : changedFile(path, repoName, diff.original, diff.modified),
        }
      }
      if (picture) return { kind: 'picture' as const }
      const media = mediaKind(path)
      if (media && media !== 'image') return { kind: 'media' as const, media }
      try {
        const { content, hash } = await store.invoke(computerId, 'files.read', taskId, repoId, path)
        return { kind: 'text' as const, raw: content, lines: content.split('\n'), hash }
      } catch (error) {
        // Not text and not a known kind of media, or too much of it: there is nothing to show, but it can be shared.
        const why = systemErrorKind(error)
        if (why === 'binary' || why === 'tooLarge') return { kind: 'media' as const, media: null, why }
        throw error
      }
    }
    run().then(
      (next) => {
        if (alive) setFile({ owner: readIdentity, value: next })
      },
      (error) => {
        if (alive)
          setFile({
            owner: readIdentity,
            value: { kind: 'error', error },
          })
      },
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [readIdentity, online, binding, attempt] by design; the values it reads beyond these are current as of that run
  }, [readIdentity, online, binding, attempt])

  // The agent or the desktop edits the file while it is read. A revision is fixed, and an edit in progress is left alone.
  useEffect(() => {
    if (!computerId || !binding || mode === 'revision' || draft !== null || picture) return
    const unwatch = store.watch(computerId, ['fs:changed'])
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = store.subscribe(computerId, (channel, payload) => {
      if (channel !== 'background:connection') {
        if (channel !== 'fs:changed' || payload.cwd !== binding.cwd || payload.path !== path) return
      }
      clearTimeout(timer)
      timer = setTimeout(() => setAttempt((value) => value + 1), 300)
    })
    return () => {
      clearTimeout(timer)
      off()
      unwatch()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows the open file and checkout; store.watch and subscribe keep one identity
  }, [computerId, binding?.cwd, path, mode, draft !== null, picture])

  // A file that could not be read: what Git knows of it, and a read again when it comes back on the host.
  const failure = state.kind === 'error' ? state.error : null
  const missing = failure !== null && systemErrorKind(failure) === 'missing'
  const [change, setChange] = useState<{ owner: string; entry: GitStatusEntry | null } | null>(null)
  useEffect(() => {
    if (!missing || !computerId || !taskId || !binding || !gitAvailable) return
    let alive = true
    store.invoke(computerId, 'git.status', taskId, repoId).then(
      (status) => {
        if (alive)
          setChange({ owner: readIdentity, entry: status.entries.find((entry) => entry.path === path) ?? null })
      },
      () => {},
    )
    const unwatch = store.watch(computerId, ['fs:changed'])
    const off = store.subscribe(computerId, (channel, payload) => {
      if (channel === 'fs:changed' && payload.cwd === binding.cwd && payload.path === path)
        setAttempt((value) => value + 1)
    })
    return () => {
      alive = false
      off()
      unwatch()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs per missing file and checkout by design
  }, [missing, readIdentity, binding?.cwd, gitAvailable])
  const problem =
    failure === null
      ? null
      : fileProblemView(failure, {
          hostName: store.computers.find((host) => host.id === computerId)?.name ?? say('this host'),
          change: change?.owner === readIdentity ? change.entry : null,
        })
  const [restoring, setRestoring] = useState(false)
  const restore = () => {
    if (!computerId || !taskId || restoring) return
    setRestoring(true)
    store
      .invoke(computerId, 'git.discard', taskId, repoId, [path])
      .then(
        () => setAttempt((value) => value + 1),
        (error: unknown) => failed(error),
      )
      .finally(() => setRestoring(false))
  }

  const findable =
    state.kind === 'text' &&
    mode === 'file' &&
    (draft !== null || !((MARKDOWN.test(path ?? '') || SVG.test(path ?? '')) && preview))
  const searching = finding && findable
  // A find during an edit goes over the text as edited, shown like the file with every match marked. One text field can
  // neither mark words nor scroll to a place by itself; it stays mounted behind, with its text, cursor and undo.
  const text = state.kind !== 'text' ? null : searching && draft !== null ? draft : state.raw
  const rows = useMemo(() => text?.split('\n') ?? [], [text])
  // Coloured like the chat's code blocks; very large files stay plain (see highlightLines).
  const colored = useMemo(() => (text === null ? null : highlightLines(text, grammarFor(text, path))), [text, path])
  const matches = useMemo(
    () => (searching ? findInLines(rows, query, matchCase) : []),
    [searching, rows, query, matchCase],
  )
  const marks = useMemo(() => matchesByLine(matches), [matches])
  // Until the arrows are used, the first match: from the cursor when editing, from the top when reading.
  const current = stepped ?? (draft === null ? 0 : matchFrom(rows, matches, caret.current))
  const match = matches[current]
  const columns = Math.max(
    1,
    Math.floor((width - 2 * space.l - LINE_NUMBER_WIDTH) / (font.caption * TEXT_SCALE[textSize] * 0.6)),
  )
  useEffect(() => {
    if (!match) return
    // Let the list draw first when the find opened over the editor; a new letter also takes the place of the last one.
    const timer = setTimeout(
      () =>
        list.current?.scrollToIndex({
          index: match.line,
          // A third of the way down, over the keyboard. In a line that wraps, down to about the row the match is on.
          viewOffset: listScroll.current.viewport * 0.3 - Math.floor(match.column / columns) * LINE_HEIGHT,
          animated: false,
        }),
      60,
    )
    return () => clearTimeout(timer)
  }, [match, columns])
  const stepMatch = (delta: number) => {
    if (matches.length) setStepped((current + delta + matches.length) % matches.length)
  }
  const openFind = () => {
    // Words are found in the source, which is also the only view that can mark them.
    setPreview(false)
    setStepped(null)
    setFinding(true)
  }
  const closeFind = () => {
    setFinding(false)
    if (draft === null) return
    const start = match ? matchOffset(rows, match) : 0
    resume.current = match ? { start, end: start + match.length } : {}
  }
  // Back to typing once the text field is on screen again, which it must be to take the keyboard: on the match that was
  // shown, or where the cursor was when there was none.
  const resume = useRef<{ start?: number; end?: number } | null>(null)
  useEffect(() => {
    const place = resume.current
    if (searching || !place) return
    resume.current = null
    editor.current?.focus()
    if (place.start !== undefined) editor.current?.setSelection(place.start, place.end ?? place.start)
  }, [searching])
  const scrolledTarget = useRef<string | null>(null)
  useEffect(() => {
    if (
      state.kind !== 'text' ||
      !target ||
      mode !== 'file' ||
      ((MARKDOWN.test(path ?? '') || SVG.test(path ?? '')) && preview)
    )
      return
    const key = `${readIdentity}:${target}`
    if (scrolledTarget.current === key) return
    const timer = setTimeout(() => {
      if (activeRead.current !== readIdentity) return
      scrolledTarget.current = key
      const metrics = listScroll.current
      const estimatedContent = metrics.content > 0 ? metrics.content : rows.length * LINE_HEIGHT
      if (metrics.viewport > 0 && !scrollRange({ ...metrics, content: estimatedContent }).scrollable) return
      list.current?.scrollToIndex({
        index: Math.min(rows.length - 1, Math.max(0, target - 1)),
        viewPosition: 0.3,
        animated: false,
      })
    }, 60)
    return () => clearTimeout(timer)
  }, [state.kind, target, mode, preview, rows.length, path, readIdentity])

  const pictures = useFolderPictures({
    computerId: computerId ?? '',
    taskId: taskId ?? '',
    repoId,
    cwd: picture && binding?.setupState === 'ready' ? binding.cwd : undefined,
    path,
  })

  if (!computerId || !taskId || !store.computers.some((host) => host.id === computerId) || !repoId || !path)
    return (
      <Screen>
        <Header title={say('File not found')} name="" />
      </Screen>
    )
  const thread = store.chats.find((chat) => chat.computerId === computerId && chat.taskId === taskId)
  const worktree =
    taskId.startsWith('worktree:') && catalog.host === computerId
      ? catalog.rows.find((workspace) => workspace.id === taskId.slice('worktree:'.length))
      : undefined
  const sourceProject =
    thread?.projectId ??
    (taskId.startsWith('project:')
      ? `${computerId}:${taskId.slice('project:'.length)}`
      : worktree
        ? `${computerId}:${worktree.projectId}`
        : undefined)
  const knownProject =
    sourceProject === 'no-project' ||
    store.projects.some((project) => project.computerId === computerId && project.id === sourceProject)
  const canAdd =
    !revision &&
    online &&
    binding?.setupState === 'ready' &&
    knownProject &&
    (picture || ['text', 'diff'].includes(state.kind))
  const addFile = async () => {
    if (!canAdd || addition.current || activeRead.current !== readIdentity) return
    addition.current = true
    setAdding(true)
    try {
      const destination = await store.addExplorerFile({
        computerId,
        contextId: taskId,
        repoId,
        path,
        ...(mode !== 'file' ? { diff: mode === 'changes' ? 'all' : mode === 'staged' } : {}),
        ...(picture ? { asReference: true } : {}),
        composer,
        catalog: { host: catalog.host, rows: catalog.rows },
      })
      if (activeRead.current !== readIdentity) return
      if (destination.kind === 'chat') router.dismissTo({ pathname: '/chat/[id]', params: { id: destination.chatId } })
      else
        (composer ? router.dismissTo : router.push)({
          pathname: '/new',
          params: {
            computer: computerId,
            project: destination.projectId,
            ...(destination.draftContext ? { draftContext: destination.draftContext } : {}),
          },
        })
    } catch (error) {
      addition.current = false
      setAdding(false)
      setReviewDraft(error instanceof ExplorerDraftError && error.code === 'scope' && !thread && !composer)
      setReferenceError(
        error instanceof ExplorerDraftError && error.code === 'full'
          ? t.fileDraftFull
          : error instanceof ExplorerDraftError && error.code === 'scope'
            ? t.fileDraftScopeChanged
            : t.fileDraftFailed,
      )
    }
  }
  const reveal = () => {
    if (activeIdentity.current !== identity) return
    // A file outside the thread's folders shows the folder around it, which the Explorer's trees do not hold.
    if (isScratchpadRepo(repoId)) {
      router.push({ pathname: '/scratchpad', params: { computer: computerId, ctx: taskId } })
      return
    }
    if (repoId === HOST_FILES_REPO) {
      const slash = path.lastIndexOf('/')
      router.push({
        pathname: '/host-files',
        params: { computer: computerId, ctx: taskId, path: slash < 0 ? '' : path.slice(0, slash), file: path },
      })
      return
    }
    router.dismissTo({
      pathname: '/explorer',
      params: {
        computer: computerId,
        ctx: taskId,
        repoId,
        path,
        revealId: String(Date.now()),
        ...(composer
          ? {
              composerProject: composer.projectId,
              ...(composer.draftContext ? { draftContext: composer.draftContext } : {}),
            }
          : {}),
      },
    })
  }
  const markdown = MARKDOWN.test(path) && mode === 'file'
  const svg = SVG.test(path) && mode === 'file'
  const rendered = (markdown || svg) && preview
  // Editing on the phone: the whole file in one text field, saved only if nobody changed it on the host meanwhile.
  const viewOnly = !!readOnly || store.computers.find((host) => host.id === computerId)?.access === 'viewer'
  const editable =
    state.kind === 'text' &&
    mode === 'file' &&
    !revision &&
    online &&
    !viewOnly &&
    !!taskId &&
    !!state.hash &&
    state.raw.length <= MAX_EDIT_CHARS
  const save = async (base: string | null) => {
    if (draft === null || !computerId || !taskId || state.kind !== 'text') return
    setSaving(true)
    try {
      const result = await store.invoke(computerId, 'files.write', taskId, repoId, path, draft, base)
      if (!result.ok) {
        Alert.alert(say('Changed on the host'), say('This file changed on the host since you opened it.'), [
          { text: say('Cancel'), style: 'cancel' },
          {
            text: say('Reload'),
            onPress: () =>
              void store.invoke(computerId, 'files.read', taskId, repoId, path).then(({ content, hash }) => {
                setDraft(null)
                setFile({
                  owner: readIdentity,
                  value: { kind: 'text', raw: content, lines: content.split('\n'), hash },
                })
              }),
          },
          { text: say('Overwrite'), style: 'destructive', onPress: () => void save(result.diskHash) },
        ])
        return
      }
      setFile({ owner: readIdentity, value: { kind: 'text', raw: draft, lines: draft.split('\n'), hash: result.hash } })
      setDraft(null)
    } catch (error) {
      Alert.alert(say('Could not save'), error instanceof Error ? error.message : String(error))
    } finally {
      setSaving(false)
    }
  }
  const stopEditing = () => {
    if (draft === null || state.kind !== 'text' || draft === state.raw) return setDraft(null)
    Alert.alert(say('Discard changes?'), undefined, [
      { text: say('Keep editing'), style: 'cancel' },
      { text: say('Discard'), style: 'destructive', onPress: () => setDraft(null) },
    ])
  }
  const head = (
    <View style={{ gap: space.m, paddingBottom: space.m }}>
      <T size={font.caption} mono tone="text2" numberOfLines={2}>
        {[repoName, dir && shownFilePath(repoId, dir)].filter(Boolean).join('/') || shownFilePath(repoId, path)}
      </T>
      {!online ? <T tone="text2">{t.explorerOffline}</T> : null}
      {scope.owner === checkouts && scope.error ? <T tone="bad">{scope.error}</T> : null}
      {taskId.startsWith('worktree:') && catalog.loading ? <T tone="text2">{t.loadingWorkspaces}</T> : null}
      {taskId.startsWith('worktree:') && catalog.error ? <T tone="text2">{t.workspacesLoadFailed}</T> : null}
      {binding?.setupState === 'ready' && !knownProject && !catalog.loading && !catalog.error ? (
        <T tone="text2">{t.fileScopeUnavailable}</T>
      ) : null}
      {binding && binding.setupState !== 'ready' ? (
        <T tone="text2">{binding.setupError ?? t.workspaceUnavailable}</T>
      ) : null}
      {scope.owner === checkouts && !scope.loading && !binding && !scope.error && online ? (
        <T tone="text2">{t.fileScopeUnavailable}</T>
      ) : null}
      {referenceError ? <ActionError>{referenceError}</ActionError> : null}
      {reviewDraft && sourceProject ? (
        <Button
          kind="ghost"
          title={t.openDraft}
          onPress={() =>
            router.push({
              pathname: '/new',
              params: { computer: computerId, project: sourceProject, draftContext: taskId },
            })
          }
        />
      ) : null}
      <View style={{ flexDirection: 'row', gap: space.s, alignItems: 'center' }}>
        {revision || !gitAvailable ? null : (
          <Segmented<Mode>
            value={mode}
            onChange={setMode}
            options={[
              { key: 'file', label: t.fileLabel },
              { key: 'changes', label: t.changes },
              { key: 'staged', label: t.stagedChanges },
            ]}
            style={{ flex: 1 }}
          />
        )}
      </View>
      {/* How the file reads is a choice about its content, so it sits with the content, not beside the tabs. */}
      {(markdown && state.kind === 'text' && mode === 'file') || (svg && (picture || state.kind === 'text')) ? (
        <Segmented<'preview' | 'source'>
          small
          value={preview ? 'preview' : 'source'}
          onChange={(next) => setPreview(next === 'preview')}
          options={[
            { key: 'preview', label: say('Preview') },
            { key: 'source', label: say('Source') },
          ]}
          style={{ alignSelf: 'flex-end', width: 180 }}
        />
      ) : null}
    </View>
  )

  const copyPath = () => void copyText(shownFilePath(repoId, path))
  const findButton = (
    <HeaderButton icon={Search} label={say('Find in file')} systemIcon="magnifyingglass" onPress={openFind} />
  )

  return (
    <Screen bg="canvas">
      <Header
        title={name}
        subtitle={
          <T size={font.caption} tone="text2" numberOfLines={1}>
            {[store.computers.find((host) => host.id === computerId)?.name, repoName].filter(Boolean).join(' · ')}
            {picture && pictures.paths.length > 1
              ? ` · ${say('{0} of {1}', { 0: pictures.index + 1, 1: pictures.paths.length })}`
              : ''}
            {revision ? ` · ${revision.stash ? 'stash' : revision.oid.slice(0, 7)}` : ''}
          </T>
        }
        right={
          draft !== null ? (
            <>
              {searching ? null : findButton}
              <HeaderButton icon={X} label={say('Cancel')} systemIcon="xmark" onPress={stopEditing} />
              <HeaderButton
                icon={Check}
                label={saving ? say('Saving…') : say('Save')}
                systemIcon="checkmark"
                onPress={() => state.kind === 'text' && !saving && void save(state.hash ?? null)}
              />
            </>
          ) : (
            <>
              {editable && state.kind === 'text' ? (
                <HeaderButton
                  icon={Pencil}
                  label={say('Edit')}
                  systemIcon="pencil"
                  onPress={() => {
                    caret.current = 0
                    setDraft(state.raw)
                  }}
                />
              ) : null}
              {!searching && mode === 'file' && (state.kind === 'text' || (svg && picture)) ? findButton : null}
              {changes.length ? (
                <>
                  <HeaderButton
                    icon={ChevronUp}
                    label={say('Previous change')}
                    systemIcon="chevron.up"
                    disabled={stepTo('previous') < 0}
                    onPress={() => step('previous')}
                  />
                  <HeaderButton
                    icon={ChevronDown}
                    label={say('Next change')}
                    systemIcon="chevron.down"
                    disabled={stepTo('next') < 0}
                    onPress={() => step('next')}
                  />
                </>
              ) : null}
              {revision ? (
                <HeaderButton icon={Copy} label={t.copyPath} systemIcon="doc.on.doc" onPress={copyPath} />
              ) : (
                <HeaderMenu
                  label={say('More')}
                  actions={[
                    { label: t.showInExplorer, icon: 'folder', onPress: reveal },
                    { label: t.copyPath, icon: 'doc.on.doc', onPress: copyPath },
                  ]}
                  onPress={() => setMenuOpen(true)}
                />
              )}
            </>
          )
        }
      />
      {picture ? (
        <View style={{ flex: 1, paddingTop: initialInsetTop }}>
          {/* A swipe back over the whole screen (iOS) would take the swipe between pictures. */}
          {pictures.paths.length > 1 ? <Stack.Screen options={{ fullScreenGestureEnabled: false }} /> : null}
          <View style={{ paddingHorizontal: space.l, paddingTop: space.l }}>{head}</View>
          {binding?.setupState === 'ready' ? (
            <ImagePager
              images={pictures.images}
              index={pictures.index}
              onIndex={(index) => {
                const next = pictures.paths[index]
                if (next) setMoved({ from: opened, to: next })
              }}
              onRetry={pictures.retry}
              action={
                canAdd
                  ? { icon: Plus, label: t.addImageReference, text: say('Add'), disabled: adding, onPress: addFile }
                  : undefined
              }
            />
          ) : online && scope.loading ? (
            <Spinner style={{ marginTop: space.xl }} />
          ) : null}
        </View>
      ) : state.kind === 'media' && !problem ? (
        <View style={{ flex: 1, paddingTop: initialInsetTop }}>
          <View style={{ paddingHorizontal: space.l, paddingTop: space.l }}>{head}</View>
          <FileMedia
            key={readIdentity}
            computerId={computerId}
            request={{ from: 'file', taskId, repoId, path, name }}
            kind={state.media}
            tooLarge={state.why === 'tooLarge'}
          />
        </View>
      ) : draft !== null || (state.kind === 'text' && !rendered) ? (
        // The keyboard takes its room from the bottom, so the last lines can be typed in and a match is never behind it.
        <KeyboardPadding style={{ flex: 1 }}>
          {searching ? (
            <View style={{ paddingHorizontal: space.m, paddingVertical: space.s }}>
              <FindBar
                label={say('Find in file')}
                query={query}
                onQuery={(next) => {
                  setQuery(next)
                  setStepped(null)
                }}
                current={current}
                count={matches.length}
                onStep={stepMatch}
                onSubmit={() => stepMatch(1)}
                onClose={closeFind}
              >
                <IconButton
                  icon={CaseSensitive}
                  label={say('Match case')}
                  tone={matchCase ? 'text' : 'text2'}
                  selected={matchCase}
                  onPress={() => {
                    setMatchCase((on) => !on)
                    setStepped(null)
                  }}
                />
              </FindBar>
            </View>
          ) : null}
          {draft !== null ? (
            <TextInput
              ref={editor}
              accessibilityLabel={say('Edit {0}', { 0: name })}
              onChangeText={setDraft}
              onSelectionChange={(event) => {
                caret.current = event.nativeEvent.selection.start
              }}
              editable={!saving}
              multiline
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              textAlignVertical="top"
              style={{
                flex: 1,
                display: searching ? 'none' : 'flex',
                padding: space.l,
                // Above the home indicator, which the keyboard's own room leaves to the content.
                paddingBottom: Math.max(space.l, insets.bottom),
                color: c.text,
                backgroundColor: c.surface,
                fontFamily: font.mono,
                fontSize: font.control,
                lineHeight: 20,
              }}
            >
              {editingTokens
                ? editingTokens.map((tokens, index) => (
                    <Fragment key={index}>
                      {index ? '\n' : null}
                      <CodeTokens tokens={tokens} />
                    </Fragment>
                  ))
                : draft}
            </TextInput>
          ) : null}
          {draft === null || searching ? (
            <PageLegendList
              fullWidth
              ref={list}
              data={rows}
              keyExtractor={(_, index) => String(index)}
              contentInsetAdjustmentBehavior="automatic"
              contentContainerStyle={{ padding: space.l, paddingBottom: FLOATING_ACTION_CLEARANCE }}
              ListHeaderComponent={head}
              estimatedItemSize={LINE_HEIGHT}
              onScroll={(event) => {
                const { contentOffset, layoutMeasurement, contentSize, contentInset } = event.nativeEvent
                setScrolled(contentOffset.y > 24)
                listScroll.current = {
                  offset: contentOffset.y,
                  viewport: layoutMeasurement.height,
                  content: contentSize.height,
                  insetTop: contentInset?.top ?? listScroll.current.insetTop,
                  insetBottom: contentInset?.bottom ?? listScroll.current.insetBottom,
                }
              }}
              onLayout={(event) => {
                listScroll.current.viewport = event.nativeEvent.layout.height
              }}
              onContentSizeChange={(_w, h) => {
                listScroll.current.content = h
              }}
              // Colours arrive after the text and the line jumped to is marked, neither of which is in a line's data.
              extraData={[colored, target, marks, match]}
              renderItem={({ item, index }) => (
                <CodeLine
                  line={item}
                  number={index + 1}
                  tokens={colored?.[index]}
                  highlighted={target === index + 1}
                  wash={c.accentWash}
                  matches={marks.get(index)}
                  current={match?.line === index ? match.column : undefined}
                />
              )}
            />
          ) : null}
        </KeyboardPadding>
      ) : (
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <ScrollView
            ref={scroller}
            style={{ flex: 1 }}
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={{ padding: space.l, paddingBottom: FLOATING_ACTION_CLEARANCE, flexGrow: 1 }}
            scrollEventThrottle={32}
            onScroll={(event) => {
              const { contentOffset, layoutMeasurement, contentSize, contentInset } = event.nativeEvent
              setScrolled(contentOffset.y > 24)
              setScroll((current) => ({
                offset: contentOffset.y,
                viewport: layoutMeasurement.height,
                content: contentSize.height,
                insetTop: contentInset?.top ?? current.insetTop,
                insetBottom: contentInset?.bottom ?? current.insetBottom,
              }))
            }}
            onLayout={(event) => {
              const viewport = event.nativeEvent.layout.height
              setScroll((current) => ({ ...current, viewport }))
            }}
            onContentSizeChange={(_, content) => setScroll((current) => ({ ...current, content }))}
          >
            {head}
            {online &&
            (scope.loading ||
              (state.kind === 'loading' && scope.owner === checkouts && binding?.setupState === 'ready')) ? (
              <Spinner style={{ marginTop: space.xl }} />
            ) : null}
            {problem ? (
              <Nothing
                inline
                icon={PROBLEM_ICONS[problem.kind]}
                title={say(problem.title, problem.values)}
                detail={say(problem.body)}
                action={
                  <View style={{ gap: space.s }}>
                    {problem.actions.map((action) =>
                      action === 'viewChange' ? (
                        <Button
                          key={action}
                          kind={problem.actions.includes('restore') ? 'secondary' : 'primary'}
                          title={say('View the change')}
                          onPress={() => setMode('changes')}
                        />
                      ) : action === 'restore' ? (
                        <Button
                          key={action}
                          title={restoring ? say('Restoring…') : say('Restore')}
                          busy={restoring}
                          disabled={restoring}
                          onPress={restore}
                        />
                      ) : action === 'reveal' ? (
                        <Button key={action} title={say('Show in file tree')} onPress={reveal} />
                      ) : action === 'retry' ? (
                        <Button
                          key={action}
                          kind={problem.kind === 'offline' ? 'primary' : 'secondary'}
                          title={say('Retry')}
                          onPress={() => setAttempt((value) => value + 1)}
                        />
                      ) : (
                        <Button key={action} kind="secondary" title={say('Close')} onPress={() => router.back()} />
                      ),
                    )}
                    {problem.detail ? (
                      <Button
                        kind="ghost"
                        title={say('Details')}
                        onPress={() =>
                          Alert.alert(say('Details'), problem.detail ?? '', [
                            { text: say('Copy'), onPress: () => void copyText(problem.detail ?? '') },
                            { text: say('OK'), style: 'cancel' },
                          ])
                        }
                      />
                    ) : null}
                  </View>
                }
              />
            ) : null}
            {state.kind === 'unsupported' ? <Nothing icon={FileQuestion} title={state.note} detail="" /> : null}
            {state.kind === 'text' && markdown && preview ? (
              <ReferenceContext.Provider value={markdownActions}>
                <Markdown text={state.raw} density="document" />
              </ReferenceContext.Provider>
            ) : null}
            {state.kind === 'diff' ? (
              state.file ? (
                <View
                  onLayout={(event) =>
                    setDiffBox({ y: event.nativeEvent.layout.y, height: event.nativeEvent.layout.height })
                  }
                >
                  <DiffLines file={state.file} />
                </View>
              ) : (
                <T tone="text2">{mode === 'staged' ? t.fileNothingStaged : t.fileNoChanges}</T>
              )
            ) : null}
          </ScrollView>
          {changes.length > 0 && diffRows ? (
            <DiffOverviewStrip
              changes={changes}
              rowCount={rowCount}
              rows={diffRows}
              offset={scroll.offset}
              viewport={scroll.viewport}
              onJump={jumpTo}
              onStep={step}
              onScrollTo={(fraction) => {
                const to = clampedScrollOffset(
                  diffRows.top + fraction * rowCount * diffRows.rowHeight - scroll.viewport / 2,
                  scrollRef.current,
                )
                if (to !== null) scroller.current?.scrollTo({ y: to, animated: true })
              }}
            />
          ) : null}
        </View>
      )}
      {canAdd && !picture && draft === null ? (
        <FloatingActionButton
          everywhere
          overSystemBar
          extended
          collapsed={scrolled}
          icon={thread || composer ? Plus : MessageSquarePlus}
          label={thread || composer ? t.addToMessage : t.newThreadWithFile}
          disabled={adding}
          onPress={addFile}
        />
      ) : null}
      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title={name}>
        <SheetGroup>
          <SheetOption
            icon={FolderSearch}
            title={t.showInExplorer}
            onPress={() => {
              setMenuOpen(false)
              reveal()
            }}
          />
          <SheetOption
            icon={Copy}
            title={t.copyPath}
            onPress={() => {
              setMenuOpen(false)
              copyPath()
            }}
          />
        </SheetGroup>
      </Sheet>
    </Screen>
  )
}
