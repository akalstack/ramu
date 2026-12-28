import { LoadingLine } from '../components/LoadingLine'
import { ProjectIcon } from '../components/ProjectIcon'
import { Spinner } from '../components/Spinner'
import { copyText } from '../runtime/feedback'
import { BottomSearch } from '../components/BottomSearch'
import { ExplorerContentSearch } from '../components/ExplorerContentSearch'
import { FileIcon } from '../components/FileIcon'
import { FolderCrumbs } from '../components/FolderCrumbs'
import { translate } from '@ramu/shared/i18n'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, BackHandler, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useNavigation, usePreventRemove, useRouter } from 'expo-router'
import {
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  Files,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Pencil,
  Plus,
  RefreshCw,
  RepositoryGlyph,
  Search,
  Share2,
  SlidersHorizontal,
  Trash2,
} from '../icons'
import { HeaderActionsSheet, menuOf, type HeaderAction } from '../components/HeaderActions'
import { Nothing } from '../components/NeedsYouParts'
import type { DirEntry, RepositoryBinding, WorktreeWorkspace } from '@ramu/shared/types'
import {
  explorerKey,
  EXPLORER_SEARCH_LIMIT,
  searchExplorerFiles,
  projectExplorerContext,
  projectWorkspaces,
  explorerAncestors,
  parentFolder,
  sortEntries,
} from '@ramu/shared/workspace/explorer'
import { isConversation } from '@ramu/shared/chat/conversations'
import { folderName } from '@ramu/shared/workspace/terminalPlaces'
import { GIT_STATE_LETTER, gitMarkOf, gitMarks, type GitMark, type GitMarks } from '@ramu/shared/workspace/gitMarks'
import { scoped, useStore } from '../runtime/store'
import { projectSettingsHref } from '../runtime/projectSettingsModel'
import { useWorkspaces } from '../runtime/useWorkspaces'
import { fill, useSay, useT } from '../i18n'
import { duplicateName, explorerActions, planMove, planNewEntry, planRename } from '../runtime/explorerActions'
import { shareDownloadedFile } from '../runtime/explorerShare'
import { HostError } from '../runtime/transport'
import {
  explorerCrumbs,
  explorerFolderKey,
  explorerFolderOf,
  explorerParent,
  readExplorerNavigation,
  restoreExplorerFolder,
  withOffset,
  type ExplorerFolder,
} from '../runtime/explorerNavigation'
import { control, font, space, useTheme } from '../theme'
import { ActionError, Header, HeaderButton, HeaderMenu, PageLegendList, Screen } from '../components/Screen'
import type { LegendListRef } from '@legendapp/list/react-native'
import { Button, IconButton, Row, Segmented, Sheet, T, TextField } from '../components/ui'
import { worktreeRemoval } from '../runtime/worktreeRemoval'
import { showError } from '../runtime/toast'
import { SheetGroup, SheetOption } from '../components/SheetOptions'
import { ScratchpadEntry } from '../components/ScratchpadEntry'
import { WorktreePlace } from '../components/WorktreePlace'

type ExplorerScope = { host: string; context: string; label?: string }
/**
 * A row of the open folder: the step up to its parent, a repository (the top level of a checkout with several), or a
 * file or folder. Search results are entry rows from anywhere in the checkout.
 */
type ExplorerRow =
  | { kind: 'parent'; folder: ExplorerFolder | null; name: string }
  | { kind: 'repo'; binding: RepositoryBinding }
  | { kind: 'entry'; repoId: string; entry: DirEntry }
const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const MARK_TONE = { added: 'ok', modified: 'text2', deleted: 'bad' } as const
const MARK_LABEL = { added: 'Added', modified: 'Modified', deleted: 'Deleted' } as const
const NO_MARKS: GitMarks = { files: new Map(), dirs: new Set(), deleted: [] }

export default function Explorer() {
  const params = useLocalSearchParams<{
    computer?: string
    ctx?: string
    repoId?: string
    path?: string
    composerProject?: string
    draftContext?: string
    revealId?: string
    /** A thread another chat started, browsed from that chat: nothing in it can be changed here. */
    readOnly?: string
  }>()
  const store = useStore()
  const router = useRouter()
  const navigator = useNavigation()
  const t = useT()
  const say = useSay()
  const { c } = useTheme()
  const routeKey = JSON.stringify([params.computer, params.ctx])
  const routeScope: ExplorerScope | null =
    params.computer && params.ctx ? { host: params.computer, context: params.ctx } : null
  const [scopeSelection, setScopeSelection] = useState<{ routeKey: string; value: ExplorerScope | null }>(() => ({
    routeKey,
    value: routeScope,
  }))
  const scope = scopeSelection.routeKey === routeKey ? scopeSelection.value : routeScope
  const setScope = (value: ExplorerScope | null) => setScopeSelection({ routeKey, value })
  const list = useRef<LegendListRef>(null)
  const selected =
    scope && params.computer === scope.host && params.ctx === scope.context && params.repoId && params.path
      ? { repoId: params.repoId, path: params.path }
      : undefined
  const revealed = useRef('')
  const revealKey = selected
    ? JSON.stringify([scope?.host, scope?.context, selected.repoId, selected.path, params.revealId])
    : ''
  // A search result shown in its folder, marked there as a link's file is.
  const [picked, setPicked] = useState<{ repoId: string; path: string } | null>(null)
  const marked = picked ?? selected
  useEffect(() => {
    if (!selected) return
    setQuery('')
    setPicked(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [revealKey] by design; the values it reads beyond these are current as of that run
  }, [revealKey])
  const [menuOpen, setMenuOpen] = useState(false)
  const [project, setProject] = useState<(typeof store.projects)[number] | null>(null)
  // The project being browsed, by its checkout's context or the one chosen first: its name opens its settings.
  const settingsProject =
    (scope?.context.startsWith('project:') &&
      store.projects.find((entry) => entry.id === scoped(scope.host, scope.context.slice('project:'.length)))) ||
    project
  const catalog = useWorkspaces(project?.computerId ?? '', !!project && !scope)
  // Worktrees removed here, hidden at once; one the host refuses comes back with its reason.
  const [removedWorktrees, setRemovedWorktrees] = useState<ReadonlySet<string>>(new Set())
  const removeWorktree = (host: string, workspace: WorktreeWorkspace) => {
    const threads = store.chats.filter((chat) => chat.computerId === host && chat.workspaceId === workspace.id).length
    const plan = worktreeRemoval(workspace, threads)
    if (!plan.allowed) return Alert.alert(workspace.name, say(...plan.reason))
    Alert.alert(say(...plan.title), say(...plan.body), [
      { text: say('Cancel'), style: 'cancel' },
      {
        text: say('Remove'),
        style: 'destructive',
        onPress: () => {
          setRemovedWorktrees((current) => new Set(current).add(workspace.id))
          void store.invoke(host, 'workspaces.remove', workspace.id).then(catalog.refresh, (reason: unknown) => {
            setRemovedWorktrees((current) => {
              const next = new Set(current)
              next.delete(workspace.id)
              return next
            })
            showError(reason instanceof Error ? reason.message : String(reason), { again: true })
          })
        },
      },
    ])
  }
  const workspaces = project ? projectWorkspaces(project.computerId, project.id, catalog.rows) : []
  const [bindings, setBindings] = useState<RepositoryBinding[]>([])
  const [directories, setDirectories] = useState<Record<string, Record<string, DirEntry[]>>>({})
  const [continuations, setContinuations] = useState<
    Record<string, { repoId: string; path: string; cursor: string; loading?: boolean }>
  >({})
  // The one folder shown; null is the top, which lists the repositories when the checkout has several.
  const [folder, setFolder] = useState<ExplorerFolder | null>(null)
  const [marks, setMarks] = useState<Record<string, GitMarks>>({})
  const [query, setQuery] = useState('')
  const searching = !!query.trim()
  const searchingRef = useRef(searching)
  searchingRef.current = searching
  // What a search looks in: file names and paths (from the file list), or the files' text (searched on the host).
  const [searchIn, setSearchIn] = useState<'names' | 'contents'>('names')
  const searchingContents = searchIn === 'contents' && !!query.trim()
  const [matches, setMatches] = useState<{ repoId: string; path: string }[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [revision, reload] = useState(0)
  const epoch = useRef(0)
  const lastScope = useRef('')
  const bindingsRef = useRef(bindings)
  bindingsRef.current = bindings
  const inFlight = useRef(new Set<string>())
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(new Set())
  const online = scope ? store.isOnline(scope.host) : false
  const viewOnly =
    params.readOnly === '1' ||
    (scope ? store.computers.find((computer) => computer.id === scope.host)?.access === 'viewer' : false)
  // The row whose actions are open, and its rename draft; closing the sheet changes nothing.
  const [acting, setActing] = useState<{ repoId: string; entry: DirEntry } | null>(null)
  const [renameDraft, setRenameDraft] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [acted, setActed] = useState(false)
  // Choosing where to move or copy the item: the folder being browsed in the sheet.
  const [moving, setMoving] = useState<{ mode: 'move' | 'copy'; folder: string } | null>(null)
  // Whether an agent is writing in the checkout of the row whose actions are open; asked while the sheet is open.
  const [writerActive, setWriterActive] = useState(false)
  // A new file or folder for the open folder: its kind once chosen, and the name being typed.
  const [creating, setCreating] = useState<{ kind: 'file' | 'dir' | null; name: string } | null>(null)
  const [createError, setCreateError] = useState('')
  // The folder browsed for a move or copy loads when it opens, so it lists what is there now.
  const browsing = moving && acting ? `${acting.repoId}:${moving.folder}` : null
  useEffect(() => {
    if (!moving || !acting) return
    const binding = bindingsRef.current.find((entry) => entry.repoId === acting.repoId)
    if (binding) void loadDirectory(binding, moving.folder)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the browsed folder; loading refreshes `directories`
  }, [browsing])
  const closeActions = () => {
    setActing(null)
    setRenameDraft(null)
    setMoving(null)
    setWriterActive(false)
    setActionError('')
  }
  useEffect(() => {
    if (!acting || !scope || !online) return
    let current = true
    store
      .invoke(scope.host, 'files.writer', scope.context, acting.repoId)
      .then((result) => current && setWriterActive(result.active))
      .catch(() => current && setWriterActive(false))
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [acting?.repoId, acting?.entry.path] by design; the values it reads beyond these are current as of that run
  }, [acting?.repoId, acting?.entry.path])
  /** Reads a file's text from the host (bounded there) and hands it to the device's clipboard or share sheet. */
  const withContents = async (consume: (text: string) => Promise<unknown> | void) => {
    if (!scope || !acting || acted) return
    setActed(true)
    setActionError('')
    try {
      const file = await store.invoke(scope.host, 'files.read', scope.context, acting.repoId, acting.entry.path)
      await consume(file.content)
      closeActions()
    } catch (cause) {
      setActionError(`${t.explorerUnreadable} ${String(cause instanceof Error ? cause.message : cause)}`)
    } finally {
      setActed(false)
    }
  }
  /** Runs a change on the host, then reloads only the folder it touched. A failure keeps the sheet open to retry. */
  const change = async (work: () => Promise<unknown>, folder: string, repoId: string) => {
    if (!scope || acted) return
    setActed(true)
    setActionError('')
    try {
      await work()
      closeActions()
      const binding = bindingsRef.current.find((entry) => entry.repoId === repoId)
      if (binding) void loadDirectory(binding, folder)
    } catch (cause) {
      if (cause instanceof HostError && cause.ambiguous) {
        // The host may have applied it: reload instead of offering a blind retry, and let the person check.
        const binding = bindingsRef.current.find((entry) => entry.repoId === repoId)
        if (binding) void loadDirectory(binding, folder)
        setActionError(t.explorerAmbiguous)
      } else setActionError(`${t.explorerActionFailed} ${String(cause instanceof Error ? cause.message : cause)}`)
    } finally {
      setActed(false)
    }
  }
  const submitRename = () => {
    if (!acting || !scope || renameDraft === null) return
    const plan = planRename(acting.entry.path, renameDraft)
    if (!plan.ok) {
      if (plan.reason === 'invalid') setActionError(t.explorerNameInvalid)
      else if (plan.reason === 'unchanged') closeActions()
      return
    }
    void change(
      () => store.invoke(scope.host, 'files.rename', scope.context, acting.repoId, acting.entry.path, plan.destination),
      parentFolder(acting.entry.path),
      acting.repoId,
    )
  }
  const scopeIdentity = scope ? JSON.stringify([scope.host, scope.context]) : ''
  const activeScope = useRef(scopeIdentity)
  activeScope.current = scopeIdentity
  const navigation = useRef({
    identity: '',
    host: '',
    context: '',
    folder: null as ExplorerFolder | null,
    offsets: {} as Record<string, number>,
    // Whether the open folder's remembered scroll position has been applied since it opened.
    restored: false,
  })
  // Where the list is scrolled now; folded into the open folder's remembered offset when it closes or settles.
  const scrollY = useRef(0)
  const keepOffset = () => {
    const value = navigation.current
    if (value.identity !== activeScope.current || !value.restored) return
    value.offsets = withOffset(value.offsets, explorerFolderKey(value.folder), scrollY.current)
  }
  const saveNavigation = () => {
    const value = navigation.current
    if (value.identity)
      store.rememberExplorer(value.host, value.context, { folder: value.folder, offsets: value.offsets })
  }
  const settleScroll = () => {
    keepOffset()
    saveNavigation()
  }
  useEffect(() => {
    if (loading || navigation.current.identity !== scopeIdentity) return
    const timer = setTimeout(saveNavigation, 350)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [folder, loading, scopeIdentity] by design; the values it reads beyond these are current as of that run
  }, [folder, loading, scopeIdentity])
  useFocusEffect(
    useCallback(
      () => () => {
        if (!searchingRef.current) keepOffset()
        saveNavigation()
      },
      // eslint-disable-next-line react-hooks/exhaustive-deps -- saves on blur; the values it reads are current as of that run
      [],
    ),
  )
  // Search results take the list over; the folder keeps its place and gets it back when the search is cleared.
  useEffect(() => {
    if (!searching) return
    keepOffset()
    navigation.current.restored = false
  }, [searching])
  const loadDirectory = async (binding: RepositoryBinding, path: string, version = epoch.current, cursor?: string) => {
    if (!scope || binding.setupState !== 'ready' || activeScope.current !== scopeIdentity || version !== epoch.current)
      return
    const key = `${version}:${explorerKey(scope.host, scope.context, binding.repoId, path)}`
    if (inFlight.current.has(key)) return
    inFlight.current.add(key)
    const loadingKey = `${binding.repoId}:${path}`
    setLoadingDirs((all) => new Set(all).add(loadingKey))
    const directoryKey = explorerKey(scope.host, scope.context, binding.repoId, path)
    if (cursor)
      setContinuations((all) => ({ ...all, [directoryKey]: { repoId: binding.repoId, path, cursor, loading: true } }))
    try {
      const { entries, truncated, nextCursor } = cursor
        ? await store.invoke(scope.host, 'files.browse', scope.context, binding.repoId, path, cursor)
        : await store.invoke(scope.host, 'files.browse', scope.context, binding.repoId, path)
      if (version === epoch.current && activeScope.current === scopeIdentity) {
        if (truncated && !nextCursor) setError(t.explorerTruncated)
        setDirectories((all) => ({
          ...all,
          [binding.repoId]: {
            ...all[binding.repoId],
            [path]: cursor ? [...(all[binding.repoId]?.[path] ?? []), ...entries] : entries,
          },
        }))
        setContinuations((all) => {
          const next = { ...all }
          if (nextCursor) next[directoryKey] = { repoId: binding.repoId, path, cursor: nextCursor }
          else delete next[directoryKey]
          return next
        })
        return entries
      }
    } catch (cause) {
      if (version === epoch.current && activeScope.current === scopeIdentity) {
        setError(String(cause instanceof Error ? cause.message : cause))
        if (cursor) setContinuations((all) => ({ ...all, [directoryKey]: { repoId: binding.repoId, path, cursor } }))
      }
    } finally {
      inFlight.current.delete(key)
      setLoadingDirs((all) => {
        const next = new Set(all)
        next.delete(loadingKey)
        return next
      })
    }
  }
  /** Shows `next` and lists it again; the folder being left keeps where it was scrolled to. */
  const openFolder = (next: ExplorerFolder | null, version = epoch.current) => {
    if (activeScope.current !== scopeIdentity) return Promise.resolve(undefined)
    // Listing the open folder again (a refresh, a change on the host) keeps the list where it is.
    if (explorerFolderKey(next) !== explorerFolderKey(navigation.current.folder)) {
      keepOffset()
      navigation.current.folder = next
      navigation.current.restored = false
    }
    setFolder(next)
    const binding = next && bindingsRef.current.find((entry) => entry.repoId === next.repoId)
    return binding ? loadDirectory(binding, next.path, version) : Promise.resolve(undefined)
  }
  useEffect(() => {
    const version = ++epoch.current
    const identity = JSON.stringify([scope?.host, scope?.context])
    if (lastScope.current !== identity || !online) {
      if (navigation.current.identity !== scopeIdentity) {
        saveNavigation()
        const saved = scope
          ? readExplorerNavigation(store.drafts, scope.host, scope.context)
          : { folder: null, offsets: {} }
        navigation.current = {
          identity: scopeIdentity,
          host: scope?.host ?? '',
          context: scope?.context ?? '',
          folder: saved.folder,
          offsets: saved.offsets,
          restored: false,
        }
      }
      setBindings([])
      setDirectories({})
      setMarks({})
      setFolder(null)
      setMatches([])
      setQuery('')
    }
    lastScope.current = identity
    setContinuations({})
    setError('')
    if (!scope || !online) {
      setLoading(false)
      return
    }
    setLoading(true)
    void store
      .invoke(scope.host, 'files.explorerBindings', scope.context)
      .then(
        async (received) => {
          if (version !== epoch.current) return
          const owner = store.chats.find((chat) => chat.computerId === scope.host && chat.taskId === scope.context)
          const next = received.map((binding) => {
            const named = folderName(binding, !!owner && isConversation(owner))
            return named.own ? { ...binding, repoName: say(named.name) } : binding
          })
          setBindings(next)
          bindingsRef.current = next
          // Each repository's changes mark its rows, as Source Control lists them; a plain folder or a viewer has none.
          for (const binding of next)
            if (!viewOnly && !binding.folderOnly && binding.setupState === 'ready')
              store.invoke(scope.host, 'git.status', scope.context, binding.repoId).then(
                (status) => {
                  if (version === epoch.current)
                    setMarks((all) => ({ ...all, [binding.repoId]: gitMarks(status.entries) }))
                },
                () => {},
              )
          const reveal = selected && revealed.current !== revealKey ? selected : undefined
          const revealBinding = reveal && next.find((binding) => binding.repoId === reveal.repoId)
          if (reveal && !revealBinding) setError(t.explorerRevealMissing)
          if (reveal && revealBinding) {
            if (!explorerAncestors(reveal.path).length) {
              setError(t.explorerRevealMissing)
              return
            }
            // A link can name a folder as well as a file: a folder opens itself, a file the folder holding it.
            const listed = await loadDirectory(revealBinding, parentFolder(reveal.path), version)
            if (version !== epoch.current) return
            const target = listed?.find((entry) => entry.path === reveal.path)
            revealed.current = revealKey
            if (!target) setError(t.explorerRevealMissing)
            await openFolder(explorerFolderOf(reveal.repoId, reveal.path, target?.kind ?? 'file'), version)
            return
          }
          const target = restoreExplorerFolder(
            navigation.current.folder,
            next.map((binding) => binding.repoId),
          )
          const entries = await openFolder(target, version)
          // A remembered folder that is gone (deleted, or renamed by an agent) falls back to its repository's root.
          const binding = target && next.find((entry) => entry.repoId === target.repoId)
          if (!entries && target?.path && binding?.setupState === 'ready' && version === epoch.current) {
            setError('')
            await openFolder({ repoId: target.repoId, path: '' }, version)
          }
        },
        (cause) => {
          if (version === epoch.current) setError(String(cause))
        },
      )
      .finally(() => {
        if (version === epoch.current) setLoading(false)
      })
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter that invalidates in-flight work; it is not a DOM ref
      ++epoch.current
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [scope?.host, scope?.context, online, revision, selected?.repoId, se...] by design; the values it reads beyond these are current as of that run
  }, [scope?.host, scope?.context, online, revision, selected?.repoId, selected?.path, revealKey])
  useFocusEffect(
    useCallback(() => {
      if (!scope) return
      reload((value) => value + 1)
      let timer: ReturnType<typeof setTimeout> | undefined
      const unwatch = store.watch(scope.host, ['fs:changed'])
      const off = store.subscribe(scope.host, (channel, payload) => {
        if (
          channel === 'background:connection' ||
          (channel === 'fs:changed' && bindingsRef.current.some((b) => b.cwd === payload.cwd))
        ) {
          clearTimeout(timer)
          timer = setTimeout(() => reload((value) => value + 1), 300)
        }
      })
      return () => {
        clearTimeout(timer)
        off()
        unwatch()
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [scope?.host, scope?.context] by design; the values it reads beyond these are current as of that run
    }, [scope?.host, scope?.context]),
  )
  useEffect(() => {
    let alive = true
    setMatches([])
    if (!scope || !online || !query.trim() || searchIn !== 'names') return
    const timer = setTimeout(() => {
      void store.invoke(scope.host, 'files.all', scope.context).then(
        (all) => {
          if (alive) setMatches(searchExplorerFiles(all, query, EXPLORER_SEARCH_LIMIT + 1))
        },
        (cause) => {
          if (alive) setError(String(cause))
        },
      )
    }, 300)
    return () => {
      alive = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [scope?.host, scope?.context, online, query, searchIn, revision] by design; the values it reads beyond these are current as of that run
  }, [scope?.host, scope?.context, online, query, searchIn, revision])
  const multiRoot = bindings.length > 1
  const openBinding = folder ? bindings.find((binding) => binding.repoId === folder.repoId) : undefined
  const listed = folder ? directories[folder.repoId]?.[folder.path] : undefined
  const folderLoading = !!folder && loadingDirs.has(`${folder.repoId}:${folder.path}`)
  const crumbs = explorerCrumbs(folder, {
    repoName: openBinding?.repoName ?? '',
    topName: say('Repositories'),
    multiRoot,
  })
  // Going up is for browsing: while searching, Back leaves the screen as it would any other.
  const parent = searching ? undefined : explorerParent(folder, multiRoot)
  const parentRow: ExplorerRow[] =
    parent === undefined
      ? []
      : [{ kind: 'parent', folder: parent, name: crumbs[crumbs.length - 2]?.name ?? say('Repositories') }]
  const rows = useMemo<ExplorerRow[]>(
    () =>
      searching
        ? matches.slice(0, EXPLORER_SEARCH_LIMIT).map((entry) => ({
            kind: 'entry' as const,
            repoId: entry.repoId,
            entry: { name: baseName(entry.path), path: entry.path, kind: 'file' as const },
          }))
        : !folder
          ? multiRoot
            ? bindings.map((binding) => ({ kind: 'repo' as const, binding }))
            : []
          : [
              ...parentRow,
              ...sortEntries(listed ?? []).map((entry) => ({ kind: 'entry' as const, repoId: folder.repoId, entry })),
            ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `parentRow` follows `folder`, `multiRoot`, `searching` and the repository names in `bindings`
    [bindings, listed, folder, multiRoot, searching, matches],
  )
  const folderKey = explorerFolderKey(folder)
  /** Steps up one folder; false at the top, where Back leaves the screen. */
  const goUp = () => {
    if (!scope || parent === undefined) return false
    void openFolder(parent)
    return true
  }
  const goUpRef = useRef(goUp)
  goUpRef.current = goUp
  // Back steps up one folder before it leaves: Android's back button, and on iOS the back button and swipe.
  const [leaving, setLeaving] = useState(false)
  const allowLeave = usePreventRemove(!!scope && parent !== undefined && !leaving, ({ data }) => {
    const { type, payload } = data.action
    const steps = payload && typeof payload === 'object' && 'count' in payload ? payload.count : 1
    if ((type === 'GO_BACK' || (type === 'POP' && steps === 1)) && goUpRef.current()) return
    // Anything else (going back several screens, closing the stack, a link elsewhere) leaves as asked.
    setLeaving(true)
    allowLeave()
    navigator.dispatch(data.action)
  })
  useFocusEffect(
    useCallback(() => {
      // Back to this screen after something else was let through: Back steps up folders again.
      setLeaving(false)
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => goUpRef.current())
      return () => subscription.remove()
    }, []),
  )
  // The marked file is scrolled to once per folder it shows in, so a refresh after that leaves the list alone.
  const markShown = useRef('')
  useEffect(() => {
    if (!marked || searching || loading) return
    const index = rows.findIndex(
      (row) => row.kind === 'entry' && row.repoId === marked.repoId && row.entry.path === marked.path,
    )
    const shownKey = JSON.stringify([revealKey, picked?.repoId, picked?.path, folderKey])
    if (index < 0 || markShown.current === shownKey) return
    const frame = requestAnimationFrame(() => {
      list.current?.scrollToIndex({ index, viewPosition: 0.4, animated: false })
      markShown.current = shownKey
      navigation.current.restored = true
    })
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [marked?.repoId, marked?.path, rows, searching, loading] by design; the values it reads beyond these are current as of that run
  }, [marked?.repoId, marked?.path, rows, searching, loading])
  useEffect(() => {
    const value = navigation.current
    const ready = folder ? listed !== undefined : !loading
    if (searching || loading || !ready || value.identity !== scopeIdentity || value.restored) return
    if (
      marked &&
      markShown.current !== JSON.stringify([revealKey, picked?.repoId, picked?.path, folderKey]) &&
      rows.some((row) => row.kind === 'entry' && row.repoId === marked.repoId && row.entry.path === marked.path)
    )
      return
    const frame = requestAnimationFrame(() => {
      if (navigation.current !== value || explorerFolderKey(value.folder) !== folderKey) return
      const offset = value.offsets[folderKey] ?? 0
      list.current?.scrollToOffset({ offset, animated: false })
      scrollY.current = offset
      value.restored = true
    })
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [rows, loading, searching, folderKey, scopeIdentity] by design; the values it reads beyond these are current as of that run
  }, [rows, loading, searching, folderKey, scopeIdentity])
  const open = (repoId: string, path: string, line?: number) =>
    scope &&
    activeScope.current === scopeIdentity &&
    router.push({
      pathname: '/file',
      params: {
        computer: scope.host,
        ctx: scope.context,
        repoId,
        path,
        ...(line ? { line: String(line) } : {}),
        ...(params.readOnly === '1' ? { readOnly: '1' } : {}),
        ...(params.composerProject && params.computer === scope.host && params.ctx === scope.context
          ? {
              composerProject: params.composerProject,
              ...(params.draftContext ? { draftContext: params.draftContext } : {}),
            }
          : {}),
      },
    })
  /** Leaves the search for the folder holding a result, with the result marked there. */
  const showInFolder = (repoId: string, path: string) => {
    setQuery('')
    setPicked({ repoId, path })
    void openFolder(explorerFolderOf(repoId, path, 'file'))
  }
  const canCreate = !!scope && online && !viewOnly && !!folder && openBinding?.setupState === 'ready'
  const createEntry = async () => {
    if (!scope || !folder || !creating?.kind || acted) return
    const plan = planNewEntry(
      folder.path,
      creating.name,
      (listed ?? []).map((entry) => entry.name),
    )
    if (!plan.ok) {
      if (plan.reason === 'invalid') setCreateError(t.explorerNameInvalid)
      else if (plan.reason === 'taken')
        setCreateError(say('{0} already exists in this folder.', { 0: creating.name.trim() }))
      return
    }
    const kind = creating.kind
    const binding = bindingsRef.current.find((entry) => entry.repoId === folder.repoId)
    setActed(true)
    setCreateError('')
    try {
      await store.invoke(scope.host, 'files.create', scope.context, folder.repoId, plan.path, kind)
      setCreating(null)
      // As on the desktop, a new file opens to be written and a new folder opens to be filled.
      if (kind === 'dir') void openFolder({ repoId: folder.repoId, path: plan.path })
      else {
        if (binding) void loadDirectory(binding, folder.path)
        open(folder.repoId, plan.path)
      }
    } catch (cause) {
      if (binding) void loadDirectory(binding, folder.path)
      setCreateError(
        cause instanceof HostError && cause.ambiguous
          ? t.explorerAmbiguous
          : `${t.explorerActionFailed} ${String(cause instanceof Error ? cause.message : cause)}`,
      )
    } finally {
      setActed(false)
    }
  }
  const markOf = (repoId: string, entry: DirEntry): GitMark | undefined => gitMarkOf(marks[repoId] ?? NO_MARKS, entry)
  const continuation = folder
    ? continuations[explorerKey(scope?.host ?? '', scope?.context ?? '', folder.repoId, folder.path)]
    : undefined
  const searchChoice = query.trim() ? (
    <Segmented
      value={searchIn}
      onChange={setSearchIn}
      options={[
        { key: 'names', label: say('File names') },
        { key: 'contents', label: say('File contents') },
      ]}
    />
  ) : null
  const available = acting ? explorerActions({ online, viewOnly, kind: acting.entry.kind }) : []
  const scopeActions: HeaderAction[] = [
    {
      label: t.refreshFiles,
      icon: RefreshCw,
      symbol: 'arrow.clockwise',
      onPress: () => reload((value) => value + 1),
    },
    {
      label: t.changeCheckout,
      icon: Folder,
      symbol: 'folder',
      onPress: () => {
        setScope(null)
        setProject(null)
      },
    },
    ...(settingsProject
      ? [
          {
            label: say('Repository settings'),
            icon: SlidersHorizontal,
            symbol: 'slider.horizontal.3',
            onPress: () => router.push(projectSettingsHref(settingsProject)),
          } as const,
        ]
      : []),
  ]
  return (
    <Screen>
      <Header
        scrollEdge
        title={t.explorerTitle}
        subtitle={
          <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
            {scope
              ? `${store.computers.find((h) => h.id === scope.host)?.name ?? t.hostUnavailable} · ${scope.label ?? (scope.context.startsWith('project:') ? t.currentCheckout : t.threadFiles)}`
              : project
                ? `${project.name} · ${t.chooseCheckout}`
                : t.chooseHostProject}
          </T>
        }
        right={
          scope ? (
            // Siblings in a fragment (not a View) so iOS renders each as a native toolbar button.
            <>
              {canCreate ? (
                <HeaderButton
                  icon={Plus}
                  label={say('New')}
                  systemIcon="plus"
                  onPress={() => {
                    setCreateError('')
                    setCreating({ kind: null, name: '' })
                  }}
                />
              ) : null}
              <HeaderMenu label={say('More')} actions={menuOf(scopeActions)} onPress={() => setMenuOpen(true)} />
            </>
          ) : project ? (
            <>
              <HeaderButton
                icon={SlidersHorizontal}
                label={say('Repository settings')}
                systemIcon="slider.horizontal.3"
                onPress={() => router.push(projectSettingsHref(project))}
              />
              <HeaderButton
                icon={Folder}
                label={t.changeCheckout}
                systemIcon="folder"
                onPress={() => setProject(null)}
              />
            </>
          ) : undefined
        }
      />
      {!scope ? (
        <PageLegendList
          contentInsetAdjustmentBehavior="automatic"
          data={project ? [] : store.projects}
          keyExtractor={(project) => project.id}
          estimatedItemSize={56}
          renderItem={({ item }) => (
            <Row onPress={() => setProject(item)}>
              {item.kind === 'workspace' ? (
                <Folder size={18} color={c.text2} />
              ) : (
                <ProjectIcon project={item} size={18} />
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
                <T numberOfLines={1}>{item.name}</T>
                <T tone="text2" size={font.caption} numberOfLines={1}>
                  {[
                    store.computers.length > 1
                      ? store.computers.find((h) => h.id === item.computerId)?.name
                      : undefined,
                    item.kind === 'workspace'
                      ? translate(store.language, '{count} repos', { count: item.repos.length })
                      : undefined,
                  ]
                    .filter(Boolean)
                    .join(' · ') || store.computers.find((h) => h.id === item.computerId)?.name}
                </T>
              </View>
              <ChevronRight size={16} color={c.text2} />
            </Row>
          )}
          ListEmptyComponent={
            project ? (
              <>
                {/* The project's own host browses its checkout; one held for a moment from another host offers none. */}
                {project.id.startsWith(`${project.computerId}:`) ? (
                  <Row
                    onPress={() =>
                      setScope({
                        host: project.computerId,
                        context: projectExplorerContext(project.computerId, project.id),
                        label: `${project.name} · ${t.currentCheckout}`,
                      })
                    }
                  >
                    <Folder size={18} color={c.text2} />
                    <T>{t.currentCheckout}</T>
                  </Row>
                ) : null}
                {!store.isOnline(project.computerId) ? (
                  <T style={{ padding: space.m }} tone="text2">
                    {t.explorerOffline}
                  </T>
                ) : null}
                {catalog.loading ? <Spinner /> : null}
                {catalog.error ? (
                  <Row onPress={catalog.refresh}>
                    <T tone="text2">{t.workspacesLoadFailed}</T>
                  </Row>
                ) : null}
                {workspaces
                  .filter((workspace) => !removedWorktrees.has(workspace.id))
                  .map((workspace) => (
                    <View key={`${workspace.id}:row`} style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <Row
                        key={workspace.id}
                        style={{ flex: 1 }}
                        onPress={() =>
                          setScope({
                            host: project.computerId,
                            context: `worktree:${workspace.id}`,
                            label: `${project.name} · ${workspace.name}`,
                          })
                        }
                      >
                        <GitBranch size={18} color={c.text2} />
                        <View style={{ flex: 1 }}>
                          <T>{workspace.name}</T>
                          <WorktreePlace worktree={workspace} />
                        </View>
                      </Row>
                      {store.isOnline(project.computerId) &&
                      store.computers.find((computer) => computer.id === project.computerId)?.access !== 'viewer' ? (
                        <IconButton
                          icon={Trash2}
                          label={say('Remove {0}', { 0: workspace.name })}
                          size={control.height.default}
                          style={{ marginRight: space.s }}
                          onPress={() => removeWorktree(project.computerId, workspace)}
                        />
                      ) : null}
                    </View>
                  ))}
              </>
            ) : (
              <T style={{ padding: space.l }}>{t.explorerNoProjects}</T>
            )
          }
        />
      ) : searchingContents ? (
        <ExplorerContentSearch
          host={scope.host}
          context={scope.context}
          query={query}
          online={online}
          repoNames={
            multiRoot ? Object.fromEntries(bindings.map((binding) => [binding.repoId, binding.repoName])) : undefined
          }
          header={
            <>
              {searchChoice}
              {!online ? (
                <T tone="text2" style={{ padding: space.m }}>
                  {t.explorerOffline}
                </T>
              ) : null}
            </>
          }
          onOpen={open}
        />
      ) : (
        <>
          {/* Where the open folder is, one tap to any folder above it, as in the folder picker. */}
          {!searching && crumbs.length > 1 ? (
            <FolderCrumbs
              crumbs={crumbs.map((crumb) => ({ key: explorerFolderKey(crumb.folder) || 'top', name: crumb.name }))}
              onOpen={(index) => {
                const crumb = crumbs[index]
                if (crumb) void openFolder(crumb.folder)
              }}
              busy={folderLoading}
            />
          ) : null}
          <PageLegendList
            ref={list}
            onScroll={(event) => {
              if (!searching && navigation.current.identity === scopeIdentity)
                scrollY.current = event.nativeEvent.contentOffset.y
            }}
            scrollEventThrottle={100}
            onMomentumScrollEnd={() => !searching && settleScroll()}
            onScrollEndDrag={() => !searching && settleScroll()}
            data={rows}
            keyExtractor={(row) =>
              row.kind === 'parent'
                ? 'parent'
                : row.kind === 'repo'
                  ? `repo:${row.binding.repoId}`
                  : explorerKey(scope.host, scope.context, row.repoId, row.entry.path)
            }
            getItemType={(row) => row.kind}
            estimatedItemSize={48}
            // The marked file and the Git marks change rows that their own data does not carry.
            extraData={[marked?.repoId, marked?.path, marks]}
            contentInsetAdjustmentBehavior="automatic"
            ListHeaderComponent={
              <View style={{ paddingHorizontal: space.m, gap: space.s }}>
                {searchChoice}
                {!online ? (
                  <T tone="text2" style={{ padding: space.m }}>
                    {t.explorerOffline}
                  </T>
                ) : null}
                {error ? <ActionError style={{ padding: space.m }}>{error}</ActionError> : null}
                {matches.length > EXPLORER_SEARCH_LIMIT ? (
                  <T tone="text2" style={{ padding: space.m }}>
                    {t.explorerMoreMatches}
                  </T>
                ) : null}
                {loading ? <Spinner /> : null}

                {/* One repository is named once up here, at its root; several are the top level's rows instead. */}
                {!searching && !multiRoot && openBinding && folder?.path === '' ? (
                  <View style={{ paddingHorizontal: space.s, paddingTop: space.m, paddingBottom: space.s, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                      <RepositoryGlyph size={14} color={c.text2} />
                      <T weight="600" numberOfLines={1} style={{ flexShrink: 1 }}>
                        {openBinding.repoName}
                      </T>
                      {openBinding.taskBranch ? (
                        <>
                          <GitBranch size={12} color={c.text2} />
                          <T mono size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
                            {openBinding.taskBranch}
                          </T>
                        </>
                      ) : null}
                    </View>
                    <T tone="text2" size={font.caption} numberOfLines={1} ellipsizeMode="head">
                      {openBinding.cwd}
                    </T>
                    {openBinding.setupState !== 'ready' ? (
                      <T tone="bad" size={font.caption}>
                        {openBinding.setupError ?? t.workspaceUnavailable}
                      </T>
                    ) : null}
                  </View>
                ) : null}
              </View>
            }
            ListFooterComponent={
              !searching && (folder || multiRoot) ? (
                <View>
                  {listed === undefined && folderLoading ? <LoadingLine /> : null}
                  {listed?.length === 0 && rows.length > 0 ? (
                    <T tone="text2" style={{ paddingHorizontal: space.l, paddingVertical: space.m }}>
                      {t.explorerEmptyFolder}
                    </T>
                  ) : null}
                  {continuation && openBinding ? (
                    <Row
                      disabled={!online || loading || continuation.loading}
                      onPress={() =>
                        void loadDirectory(openBinding, continuation.path, epoch.current, continuation.cursor)
                      }
                    >
                      {continuation.loading ? <Spinner /> : null}
                      <T tone="accent">{t.loadMoreFiles}</T>
                    </Row>
                  ) : null}
                  {/* The thread's scratchpad sits beside its folders' top level, outside the project. */}
                  {scope && (multiRoot ? !folder : folder?.path === '') ? (
                    <ScratchpadEntry host={scope.host} context={scope.context} />
                  ) : null}
                </View>
              ) : undefined
            }
            renderItem={({ item: row }) => {
              if (row.kind === 'parent')
                return (
                  <Row
                    onPress={() => void openFolder(row.folder)}
                    accessibilityLabel={`${say('Parent folder')}, ${row.name}`}
                  >
                    <ArrowUp size={16} color={c.text2} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <T numberOfLines={1}>{row.name}</T>
                      <T size={font.caption} tone="text2" numberOfLines={1}>
                        {say('Parent folder')}
                      </T>
                    </View>
                  </Row>
                )
              if (row.kind === 'repo') {
                const { binding } = row
                const changed = (marks[binding.repoId]?.files.size ?? 0) > 0
                return (
                  <View>
                    <Row
                      onPress={() => void openFolder({ repoId: binding.repoId, path: '' })}
                      accessibilityLabel={changed ? `${binding.repoName}, ${say('Modified')}` : binding.repoName}
                    >
                      <RepositoryGlyph size={16} color={c.text2} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <T weight="600" numberOfLines={1}>
                          {binding.repoName}
                        </T>
                        {binding.setupState !== 'ready' ? (
                          <T tone="bad" size={font.caption} numberOfLines={2}>
                            {binding.setupError ?? t.workspaceUnavailable}
                          </T>
                        ) : binding.taskBranch ? (
                          <T mono size={font.caption} tone="text2" numberOfLines={1}>
                            {binding.taskBranch}
                          </T>
                        ) : null}
                      </View>
                      {changed ? (
                        <T mono size={font.caption} weight="500" tone="text2">
                          {GIT_STATE_LETTER.modified}
                        </T>
                      ) : null}
                      <ChevronRight size={15} color={c.text2} />
                    </Row>
                  </View>
                )
              }
              const binding = bindings.find((b) => b.repoId === row.repoId)
              const mark = markOf(row.repoId, row.entry)
              const isMarked = marked?.repoId === row.repoId && marked.path === row.entry.path
              // Search results name the file, then where it lives (and in which repository when there are several).
              const where = searching
                ? [multiRoot ? binding?.repoName : undefined, parentFolder(row.entry.path) || undefined]
                    .filter(Boolean)
                    .join(' / ')
                : ''
              return (
                <View>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Row
                      accessibilityLabel={[
                        searching ? `${binding?.repoName ?? row.repoId}/${row.entry.path}` : row.entry.name,
                        mark ? say(MARK_LABEL[mark.tone]) : '',
                      ]
                        .filter(Boolean)
                        .join(', ')}
                      accessibilityState={row.entry.kind === 'file' ? { selected: isMarked } : undefined}
                      accessibilityHint={t.explorerCopyHint}
                      onLongPress={() => setActing({ repoId: row.repoId, entry: row.entry })}
                      onPress={() => {
                        if (activeScope.current !== scopeIdentity) return
                        if (row.entry.kind === 'file') open(row.repoId, row.entry.path)
                        else void openFolder({ repoId: row.repoId, path: row.entry.path })
                      }}
                      style={[{ flex: 1 }, isMarked ? { backgroundColor: c.accentWash } : null]}
                    >
                      {row.entry.kind === 'dir' ? (
                        <Folder size={16} color={c.text2} />
                      ) : (
                        <FileIcon path={row.entry.name} size={16} />
                      )}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <T
                          numberOfLines={1}
                          ellipsizeMode="middle"
                          tone={mark && mark.tone !== 'modified' ? MARK_TONE[mark.tone] : undefined}
                        >
                          {row.entry.name}
                        </T>
                        {where ? (
                          <T size={font.caption} tone="text2" numberOfLines={1} ellipsizeMode="head">
                            {where}
                          </T>
                        ) : null}
                      </View>
                      {mark ? (
                        <T mono size={font.caption} weight="500" tone={MARK_TONE[mark.tone]}>
                          {mark.letter}
                        </T>
                      ) : null}
                      {row.entry.kind === 'dir' ? <ChevronRight size={15} color={c.text2} /> : null}
                    </Row>
                    {searching ? (
                      <IconButton
                        icon={FolderOpen}
                        label={say('Show in folder')}
                        size={control.height.default}
                        style={{ marginRight: space.s }}
                        onPress={() => showInFolder(row.repoId, row.entry.path)}
                      />
                    ) : null}
                  </View>
                </View>
              )
            }}
            ListEmptyComponent={
              !loading && online && !(folder && listed === undefined) ? (
                <Nothing
                  icon={searching ? Search : FolderOpen}
                  title={searching ? t.explorerNoMatches : t.explorerNoFiles}
                  detail=""
                />
              ) : undefined
            }
          />
        </>
      )}
      <HeaderActionsSheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={t.explorerTitle}
        actions={scopeActions}
      />
      <Sheet open={!!acting} onClose={closeActions} title={acting?.entry.name}>
        {acting && scope && (
          <>
            {actionError ? (
              <ActionError style={{ paddingHorizontal: space.l, paddingBottom: space.s }}>{actionError}</ActionError>
            ) : null}
            {writerActive && renameDraft === null && !moving ? (
              <T tone="text2" size={font.caption} style={{ paddingHorizontal: space.l, paddingBottom: space.s }}>
                {t.explorerWriterWarning}
              </T>
            ) : null}
            {moving ? (
              (() => {
                const binding = bindingsRef.current.find((entry) => entry.repoId === acting.repoId)
                const listed = directories[acting.repoId]?.[moving.folder]
                const plan = planMove(acting.entry.path, moving.folder)
                const names = (listed ?? []).map((entry) => entry.name)
                // A copy into a folder that already has the name gets a free one; a move there would overwrite.
                const name = acting.entry.path.slice(acting.entry.path.lastIndexOf('/') + 1)
                const taken = names.includes(name)
                const copyDestination = taken
                  ? duplicateName(moving.folder ? `${moving.folder}/${name}` : name, names)
                  : moving.folder
                    ? `${moving.folder}/${name}`
                    : name
                const canMove = plan.ok && !taken
                const canCopy = moving.mode === 'copy' && (plan.ok || plan.reason === 'unchanged')
                return (
                  <>
                    <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l, paddingBottom: space.s }}>
                      {moving.folder || t.explorerRootFolder}
                    </T>
                    <SheetGroup title={t.explorerMoveTitle}>
                      {moving.folder ? (
                        <SheetOption
                          icon={ChevronLeft}
                          title={t.explorerUpFolder}
                          onPress={() => setMoving({ ...moving, folder: parentFolder(moving.folder) })}
                        />
                      ) : null}
                      {(listed ?? [])
                        .filter(
                          (entry) =>
                            entry.kind === 'dir' &&
                            entry.path !== acting.entry.path &&
                            !entry.path.startsWith(`${acting.entry.path}/`),
                        )
                        .map((entry) => (
                          <SheetOption
                            key={entry.path}
                            icon={Folder}
                            title={entry.name}
                            onPress={() => setMoving({ ...moving, folder: entry.path })}
                          />
                        ))}
                      {!listed ? <LoadingLine /> : null}
                    </SheetGroup>
                    <View style={{ paddingHorizontal: space.l, paddingTop: space.m }}>
                      <Button
                        title={moving.mode === 'move' ? t.explorerMoveHere : t.explorerCopyHere}
                        disabled={acted || (moving.mode === 'move' ? !canMove : !canCopy)}
                        onPress={() =>
                          void change(
                            () =>
                              store.invoke(
                                scope.host,
                                moving.mode === 'move' ? 'files.rename' : 'files.copy',
                                scope.context,
                                acting.repoId,
                                acting.entry.path,
                                moving.mode === 'move' && plan.ok ? plan.destination : copyDestination,
                              ),
                            parentFolder(acting.entry.path),
                            acting.repoId,
                          ).then(() => {
                            if (binding) void loadDirectory(binding, moving.folder)
                          })
                        }
                      />
                    </View>
                  </>
                )
              })()
            ) : renameDraft === null ? (
              <>
                <SheetGroup>
                  {available.includes('copy-path') && (
                    <SheetOption
                      icon={Copy}
                      title={t.explorerCopyPath}
                      help={fill(
                        t.explorerCopyPathNote,
                        store.computers.find((pc) => pc.id === scope.host)?.name ?? '',
                      )}
                      onPress={() => {
                        void copyText(acting.entry.path)
                        closeActions()
                      }}
                    />
                  )}
                  {available.includes('copy-contents') && (
                    <SheetOption
                      icon={FileText}
                      title={t.explorerCopyContents}
                      disabled={acted}
                      onPress={() => void withContents((text) => copyText(text))}
                    />
                  )}
                  {available.includes('share') && (
                    <SheetOption
                      icon={Share2}
                      title={t.explorerShare}
                      disabled={acted}
                      onPress={() =>
                        void withContents(async (text) => {
                          if (!(await shareDownloadedFile(acting.entry.name, text)))
                            throw new Error(t.explorerShareUnavailable)
                        })
                      }
                    />
                  )}
                </SheetGroup>
                <SheetGroup>
                  {available.includes('duplicate') && (
                    <SheetOption
                      icon={Files}
                      title={t.explorerDuplicate}
                      disabled={acted}
                      onPress={() =>
                        void change(
                          () =>
                            store.invoke(
                              scope.host,
                              'files.copy',
                              scope.context,
                              acting.repoId,
                              acting.entry.path,
                              duplicateName(
                                acting.entry.path,
                                (directories[acting.repoId]?.[parentFolder(acting.entry.path)] ?? []).map(
                                  (entry) => entry.name,
                                ),
                              ),
                            ),
                          parentFolder(acting.entry.path),
                          acting.repoId,
                        )
                      }
                    />
                  )}
                  {available.includes('duplicate') && (
                    <SheetOption
                      icon={Copy}
                      title={t.explorerCopyTo}
                      onPress={() => setMoving({ mode: 'copy', folder: parentFolder(acting.entry.path) })}
                    />
                  )}
                  {available.includes('move') && (
                    <SheetOption
                      icon={FolderInput}
                      title={t.explorerMove}
                      onPress={() => setMoving({ mode: 'move', folder: parentFolder(acting.entry.path) })}
                    />
                  )}
                  {available.includes('rename') && (
                    <SheetOption
                      icon={Pencil}
                      title={t.explorerRename}
                      onPress={() => setRenameDraft(acting.entry.name)}
                    />
                  )}
                </SheetGroup>
                <SheetGroup>
                  {available.includes('delete') && (
                    <SheetOption
                      icon={Trash2}
                      danger
                      title={t.explorerDelete}
                      disabled={acted}
                      onPress={() =>
                        Alert.alert(
                          t.explorerDelete,
                          fill(t.explorerDeleteConfirm, acting.entry.path) +
                            (writerActive ? `\n\n${t.explorerWriterWarning}` : ''),
                          [
                            { text: t.cancel, style: 'cancel' },
                            {
                              text: t.explorerDelete,
                              style: 'destructive',
                              onPress: () =>
                                void change(
                                  () =>
                                    store.invoke(
                                      scope.host,
                                      'files.delete',
                                      scope.context,
                                      acting.repoId,
                                      acting.entry.path,
                                    ),
                                  parentFolder(acting.entry.path),
                                  acting.repoId,
                                ),
                            },
                          ],
                        )
                      }
                    />
                  )}
                </SheetGroup>
              </>
            ) : (
              <>
                <View style={{ paddingHorizontal: space.l, gap: space.m }}>
                  <TextField
                    autoFocus
                    accessibilityLabel={t.explorerRenameTitle}
                    value={renameDraft}
                    onChangeText={setRenameDraft}
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="done"
                    onSubmitEditing={submitRename}
                  />
                  <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.m }}>
                    <Button title={t.cancel} kind="ghost" disabled={acted} onPress={closeActions} />
                    <Button
                      title={t.explorerRename}
                      disabled={acted || !renameDraft.trim() || renameDraft === acting.entry.name}
                      onPress={submitRename}
                    />
                  </View>
                </View>
              </>
            )}
          </>
        )}
      </Sheet>
      <Sheet
        open={!!creating}
        onClose={() => setCreating(null)}
        title={creating?.kind === 'file' ? say('New file') : creating?.kind === 'dir' ? say('New folder') : say('New')}
      >
        {creating && folder ? (
          creating.kind === null ? (
            <SheetGroup>
              <SheetOption
                icon={FileText}
                title={say('New file')}
                onPress={() => setCreating({ kind: 'file', name: '' })}
              />
              <SheetOption
                icon={FolderPlus}
                title={say('New folder')}
                onPress={() => setCreating({ kind: 'dir', name: '' })}
              />
            </SheetGroup>
          ) : (
            <View style={{ paddingHorizontal: space.l, gap: space.m }}>
              {/* New items go in the open folder, named here so the person knows where. */}
              <TextField
                autoFocus
                value={creating.name}
                onChangeText={(name) => {
                  setCreating({ ...creating, name })
                  setCreateError('')
                }}
                placeholder={creating.kind === 'file' ? say('File name') : say('Folder name')}
                accessibilityLabel={creating.kind === 'file' ? say('File name') : say('Folder name')}
                help={crumbs.map((crumb) => crumb.name).join(' / ')}
                error={createError || null}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
                onSubmitEditing={() => void createEntry()}
              />
              <Button
                title={say('Create')}
                busy={acted}
                disabled={acted || !creating.name.trim()}
                onPress={() => void createEntry()}
              />
            </View>
          )
        ) : null}
      </Sheet>
      {scope ? (
        <BottomSearch
          value={query}
          onChangeText={setQuery}
          placeholder={searchIn === 'contents' ? say('Search text in these files') : t.searchFilePaths}
          label={t.searchCheckout}
        />
      ) : null}
    </Screen>
  )
}
