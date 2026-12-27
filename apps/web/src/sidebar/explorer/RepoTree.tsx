import { isConversation } from '@ramu/shared/chat/conversations'
import { folderName } from '@ramu/shared/workspace/terminalPlaces'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { TreeLoading } from './TreeLoading'
import { Button } from '@/components/desktop-button'
import type { DirEntry, RepositoryBinding } from '@ramu/shared/types'
import { t, useLanguage } from '../../i18n'
import { useContextMenu } from '../../Menu'
import { endPinDrag, startPinDrag } from '../../workspace/pinned'
import { isPinned } from '../../workspace/workspaceModel'
import { notifyError } from '../../chat/Notifications'
import { errorText } from '../../workspace/TaskPane'
import { ramu, copyText, invoke as ownInvoke } from '../../ipc'
import { LOCAL_HOST } from '../../hosts'
import { useComputers } from '../../workspace/computers'
import { FILE_DRAG_TYPE } from '../../composer/ComposerSuggestions'
import { changesKey, chooseChanges } from '../../changes/changesChoice'
import { useWorkspace } from '../../workspace/workspace'
import { useListPicked } from '../../lib/listDetail'
import { ActionDialog } from './ActionDialog'
import { REPO_TREE_CLASS, TREE_CHILDREN_CLASS, TREE_ROOT_CLASS } from './constants'
import { explorerMenuEntries } from './menuEntries'
import { baseName, freeName, isValidEntryName, isWithin, joinPath, parentOf } from './paths'
import {
  explorerClipboard,
  sharedForHost,
  type Clip,
  type PlaceSource,
  type TreeAction,
  type TreeItems,
} from './shared'
import { copyBetweenHosts } from './transfer'
import { withTransferToast } from './transferToast'
import { TreeCaret } from './TreeCaret'
import { TreeRow, type TreeRowHandlers } from './TreeRow'
import { useRepoListing } from './useRepoListing'
import { useExplorerReveal } from './explorerReveal'
import { useHost } from '../../workspace/HostProvider'
import { gitMarkOf } from '@ramu/shared/workspace/gitMarks'
import { useGitMarks } from './useGitMarks'
import { NewEntryField } from './NewEntryField'
import { GrowingRows } from '@/components/growing-rows'

export function RepoTree({
  taskId,
  viewTaskId = taskId,
  terminalTitle,
  binding,
  primary,
  rootless = false,
  nested,
}: {
  taskId: string
  /** Where opened file and terminal tabs live (differs from `taskId` when browsing from a chat's picker). */
  viewTaskId?: string
  terminalTitle?: string
  binding: RepositoryBinding
  primary: boolean
  /** The only folder listed: its files stand at the top level, and the empty room below them is the folder itself. */
  rootless?: boolean
  /** Folders shown as their own tree, left out here. */
  nested: Set<string>
}) {
  const borrowed = viewTaskId !== taskId
  const listPicked = useListPicked()
  const openFile = (path: string, preview?: boolean) => {
    ws.openView(viewTaskId, {
      kind: 'file',
      repoId: binding.repoId,
      path,
      ...(borrowed ? { taskId } : {}),
      ...(preview !== undefined ? { preview } : {}),
    })
    listPicked()
  }
  useLanguage()
  const marks = useGitMarks(taskId, binding)
  const ws = useWorkspace()
  const host = useHost()
  const { invoke } = host
  const shared = sharedForHost(host.id)
  const computers = useComputers()
  const folderOwner = ws.task(taskId)
  const named = folderName(binding, !!folderOwner && isConversation(folderOwner))
  const [target, setTarget] = useState<DirEntry>({ name: binding.repoName, path: '', kind: 'dir' })
  const [action, setAction] = useState<TreeAction | null>(null)
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [showFolderSelection, setShowFolderSelection] = useState(true)
  const anchor = useRef<string | null>(null)
  const [dropDir, setDropDir] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (action && action.type !== 'delete') {
      nameInput.current?.focus()
      nameInput.current?.select()
    }
  }, [action])
  const selectedRow = useRef<HTMLButtonElement>(null)
  const state = ws.taskUi[viewTaskId]
  const active = state?.views.find((view) => view.id === state.activeViewId)
  const workspaceUi = ws.taskUi[ws.workspaceOf(viewTaskId)]
  const lastFile = workspaceUi?.views.find((view) => view.id === workspaceUi.activeViewId)
  const selected = active?.kind === 'file' || active?.kind === 'diff' ? active : lastFile
  const selectedMatchesSource =
    selected &&
    (selected.kind === 'file' ? ws.workspaceOf(selected.taskId ?? viewTaskId) === ws.workspaceOf(taskId) : !borrowed)
  const selectedPath =
    selectedMatchesSource &&
    selected &&
    (selected.kind === 'file' || selected.kind === 'diff') &&
    selected.repoId === binding.repoId
      ? selected.path
      : null
  useLayoutEffect(() => {
    // Tab changes replace the previous tree selection as well as the active-file highlight.
    setPicked(selectedPath ? [selectedPath] : [])
    anchor.current = selectedPath
  }, [selectedPath])
  const { open, setOpen, children, load, toggle, reloadAll, revealPath } = useRepoListing(
    taskId,
    binding,
    selectedPath,
    selectedRow,
    nested,
  )
  // Folded as a root row earlier: without that row nothing else would open it.
  const closed = rootless && !open.has('')
  useEffect(() => {
    if (closed) setOpen((current) => new Set([...current, '']))
  }, [closed, setOpen])
  useExplorerReveal(host.id, ws.workspaceOf(taskId), binding.repoId, (path, isFile) => {
    revealPath(path, isFile)
    if (!path) return
    setShowFolderSelection(true)
    setPicked([path])
    anchor.current = path
  })

  // ---- selection, clipboard, drag and drop ----
  const entryAt = (path: string): DirEntry | undefined =>
    (children[parentOf(path)] ?? []).find((entry) => entry.path === path)
  const visible = (dir: string): DirEntry[] =>
    (children[dir] ?? []).flatMap((entry) =>
      entry.kind === 'dir' && open.has(entry.path) ? [entry, ...visible(entry.path)] : [entry],
    )
  const pickedEntries = picked.map(entryAt).filter((entry): entry is DirEntry => !!entry)
  const deletePicked = (clicked?: DirEntry) => {
    const entries =
      clicked && !picked.includes(clicked.path)
        ? [clicked]
        : pickedEntries.length
          ? pickedEntries
          : clicked
            ? [clicked]
            : []
    if (entries.length) begin({ type: 'delete', entries })
  }
  const fail = (reason: unknown) => notifyError(errorText(reason), 'Files')
  const hostName = (id: string) =>
    computers?.computers.find((computer) => computer.id === id)?.name ?? (id === LOCAL_HOST ? t('this computer') : id)
  /** Open views of these items with unsaved changes, in the checkout of `owner` (this tree's by default). */
  const viewsWithin = (paths: string[], owner = { taskId, repoId: binding.repoId }) =>
    (ws.taskUi[ws.workspaceOf(owner.taskId)]?.views ?? []).filter(
      (view) =>
        (view.kind === 'file' || (view.kind === 'diff' && !view.oid)) &&
        view.repoId === owner.repoId &&
        paths.some((path) => isWithin(view.path, path)),
    )
  const hasDirty = (paths: string[], owner?: { taskId: string; repoId: string }) =>
    viewsWithin(paths, owner).some((view) => ws.dirty[view.id])
  const absolute = (path: string) => (path ? `${binding.cwd}/${path}` : binding.cwd)
  /** A picked folder already carries what is picked inside it. */
  const outermost = (paths: string[]) =>
    paths.filter((path) => !paths.some((parent) => path !== parent && path.startsWith(`${parent}/`)))
  const here: TreeItems = { hostId: host.id, taskId, repoId: binding.repoId, cwd: binding.cwd, paths: [] }
  /** Where picked items are now: a chat's folder may have taken the chat's title since they were picked. */
  const cwdOf = (items: TreeItems) =>
    (items.hostId === host.id && ws.binding(items.taskId, items.repoId)?.cwd) || items.cwd
  const sameCheckout = (items: TreeItems) => items.hostId === host.id && cwdOf(items) === binding.cwd
  const setClip = (paths: string[], cut: boolean) => {
    if (!paths.length) return
    const clip: Clip = { ...here, paths, cut }
    explorerClipboard.clip = clip
    // Copies of this computer's files also go to the system clipboard, so Finder can paste them too.
    const system = host.isLocal && !cut ? outermost(paths).map(absolute) : null
    if (system) {
      clip.systemFiles = system.join('\n')
      void ownInvoke('clipboard.writeFiles', system).catch(() => {})
    } else
      void ownInvoke('clipboard.readFiles')
        .catch(() => [])
        .then((files) => {
          if (explorerClipboard.clip === clip) clip.systemFiles = files.join('\n')
        })
  }
  const [systemFiles, setSystemFiles] = useState<string[]>([])
  const readSystemFiles = () =>
    ownInvoke('clipboard.readFiles').then(
      (files) => {
        setSystemFiles(files)
        return files
      },
      () => [] as string[],
    )
  /** The newest copy wins: this window's, unless files were copied in Finder (or another app) after it. */
  const pasteSource = (files: string[]): PlaceSource | null => {
    const clip = explorerClipboard.clip
    if (clip && (!files.length || clip.systemFiles === undefined || files.join('\n') === clip.systemFiles))
      return { kind: 'tree', ...clip }
    return files.length ? { kind: 'system', paths: files } : null
  }
  const paste = async (dir: string) => {
    const source = pasteSource(await readSystemFiles())
    if (!source) return
    const moved = await placeInto(dir, source)
    if (moved && source.kind === 'tree' && source.cut) explorerClipboard.clip = null
  }
  const placed = async (dir: string, done: string[]) => {
    setOpen((current) => new Set([...current, dir]))
    await reloadAll()
    if (done.length) {
      setPicked(done)
      anchor.current = done[0]!
    }
    window.dispatchEvent(new Event('ramu:git-updated'))
  }
  /** Rearranges items inside this checkout: a copy gets a free name, a cut moves (and keeps its name). */
  const arrange = async (dir: string, paths: string[], cut: boolean) => {
    if (cut && hasDirty(paths)) throw new Error(t('Save or close unsaved files in these items before moving them.'))
    const listing = await invoke('files.list', taskId, binding.repoId, dir).catch(() => [])
    const taken = new Set(listing.map((entry) => entry.name)),
      done: string[] = []
    for (const path of outermost(paths)) {
      if (cut && (path === dir || dir.startsWith(`${path}/`)))
        throw new Error(t('A folder cannot be moved into itself.'))
      if (cut && parentOf(path) === dir) continue
      const name = cut ? baseName(path) : freeName(baseName(path), taken)
      if (cut && taken.has(name)) throw new Error(`"${name}" already exists in the destination.`)
      const destination = joinPath(dir, name)
      if (cut) {
        await invoke('files.rename', taskId, binding.repoId, path, destination)
        ws.renameFileViews(taskId, binding.repoId, path, destination)
      } else await invoke('files.copy', taskId, binding.repoId, path, destination)
      taken.add(name)
      done.push(destination)
    }
    return done
  }
  /**
   * Places items in `dir`, wherever they come from: inside this checkout they move or copy in place, from another
   * project on this host they are copied there (and a cut removes the originals), and from another computer they
   * travel through this app with progress. Returns whether it finished.
   */
  const placeInto = async (dir: string, source: PlaceSource, forceCopy = false): Promise<boolean> => {
    if (source.kind === 'tree' && sameCheckout(source)) {
      setBusy(true)
      try {
        await placed(dir, await arrange(dir, source.paths, source.cut && !forceCopy))
        return true
      } catch (reason) {
        fail(reason)
        await reloadAll()
        return false
      } finally {
        setBusy(false)
      }
    }
    const from = source.kind === 'system' ? LOCAL_HOST : source.hostId
    const paths = source.kind === 'system' ? source.paths : outermost(source.paths)
    if (from === host.id) {
      const owner = source.kind === 'tree' ? { taskId: source.taskId, repoId: source.repoId } : null
      const move = source.kind === 'tree' && source.cut && !forceCopy
      if (move && owner && hasDirty(paths, owner)) {
        fail(new Error(t('Save or close unsaved files in these items before moving them.')))
        return false
      }
      setBusy(true)
      try {
        const done = await invoke(
          'files.import',
          taskId,
          binding.repoId,
          dir,
          source.kind === 'system' ? paths : paths.map((path) => `${cwdOf(source)}/${path}`),
        )
        if (move && owner) {
          const affected = viewsWithin(paths, owner)
          for (const path of paths) await invoke('files.delete', owner.taskId, owner.repoId, path)
          ws.closeViews(
            owner.taskId,
            affected.map((view) => view.id),
          )
        }
        await placed(dir, done)
        return true
      } catch (reason) {
        fail(reason)
        await reloadAll()
        return false
      } finally {
        setBusy(false)
      }
    }
    // Between computers a cut still copies: removing the originals on the other host is left to the person.
    try {
      const done = await withTransferToast<string[]>(
        {
          running: t('Copying to {0}…', { 0: hostName(host.id) }),
          done: (result) =>
            result.length === 1
              ? t('Copied {0} to {1}', { 0: baseName(result[0]!), 1: hostName(host.id) })
              : t('Copied {0} items to {1}', { 0: result.length, 1: hostName(host.id) }),
          ...(source.kind === 'tree' && source.cut
            ? { detail: t('The originals stay on {0}.', { 0: hostName(from) }) }
            : {}),
        },
        (signal, onProgress) =>
          copyBetweenHosts({
            from,
            source: source.kind === 'system' ? { paths } : { taskId: source.taskId, repoId: source.repoId, paths },
            to: host.id,
            target: { taskId, repoId: binding.repoId, dir },
            signal,
            onProgress,
          }),
      )
      if (!done) return false
      await placed(dir, done)
      return true
    } catch (reason) {
      fail(reason)
      return false
    }
  }
  /** Copies items of this remote host into this computer's Downloads folder and shows them there. */
  const download = (entries: DirEntry[]) =>
    void withTransferToast<string[]>(
      {
        running: t('Downloading to this computer…'),
        done: (result) =>
          result.length === 1
            ? t('Saved {0} to Downloads', { 0: result[0]! })
            : t('Saved {0} items to Downloads', { 0: result.length }),
      },
      (signal, onProgress) =>
        copyBetweenHosts({
          from: host.id,
          source: { taskId, repoId: binding.repoId, paths: outermost(entries.map((entry) => entry.path)) },
          to: LOCAL_HOST,
          target: { downloads: true },
          signal,
          onProgress,
        }),
    ).catch(fail)
  // Hovering a closed folder while dragging opens it, so a drop can reach any depth.
  const springTimer = useRef<{ path: string; timer: number } | null>(null)
  const cancelSpring = () => {
    if (springTimer.current) window.clearTimeout(springTimer.current.timer)
    springTimer.current = null
  }
  useEffect(() => cancelSpring, [])
  const springOpen = (entry: DirEntry) => {
    if (entry.kind !== 'dir' || open.has(entry.path)) return cancelSpring()
    if (springTimer.current?.path === entry.path) return
    cancelSpring()
    springTimer.current = {
      path: entry.path,
      timer: window.setTimeout(() => {
        springTimer.current = null
        toggle(entry.path)
      }, 700),
    }
  }
  const acceptsDrop = (event: DragEvent) =>
    !busy && (!!explorerClipboard.dragging || event.dataTransfer.types.includes('Files'))
  const dragOver = (event: DragEvent, dir: string) => {
    if (!acceptsDrop(event)) return
    event.preventDefault()
    event.stopPropagation()
    const dragging = explorerClipboard.dragging
    event.dataTransfer.dropEffect = dragging && sameCheckout(dragging) && !event.altKey ? 'move' : 'copy'
    setDropDir(dir)
  }
  const dropInto = (event: DragEvent, dir: string) => {
    cancelSpring()
    if (!acceptsDrop(event)) return
    event.preventDefault()
    event.stopPropagation()
    setDropDir(null)
    const dragging = explorerClipboard.dragging
    explorerClipboard.dragging = null
    // Within one checkout a drag moves (Option copies); from anywhere else it copies, leaving the originals.
    if (dragging) {
      void placeInto(dir, { kind: 'tree', ...dragging, cut: sameCheckout(dragging) && !event.altKey })
      return
    }
    const paths = [...event.dataTransfer.files].map((file) => ramu.pathForFile(file)).filter(Boolean)
    if (!paths.length) {
      fail(new Error(t('Could not read the dropped file paths.')))
      return
    }
    void placeInto(dir, { kind: 'system', paths })
  }
  const dirOfTarget = (entry: DirEntry) => (entry.kind === 'dir' ? entry.path : parentOf(entry.path))
  const selectRow = (entry: DirEntry, event: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }): boolean => {
    shared.lastRepo = binding.repoId
    setShowFolderSelection(true)
    if (event.metaKey || event.ctrlKey) {
      setPicked((current) =>
        current.includes(entry.path) ? current.filter((path) => path !== entry.path) : [...current, entry.path],
      )
      anchor.current = entry.path
      return true
    }
    if (event.shiftKey && anchor.current) {
      const order = visible('').map((item) => item.path),
        a = order.indexOf(anchor.current),
        b = order.indexOf(entry.path)
      if (a >= 0 && b >= 0) {
        setPicked(order.slice(Math.min(a, b), Math.max(a, b) + 1))
        return true
      }
    }
    // Keep the folder as the target for file commands without showing expansion as selection.
    setShowFolderSelection(entry.kind !== 'dir')
    setPicked([entry.path])
    anchor.current = entry.path
    return false
  }
  const moveFocus = (path: string) =>
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(`.repo-tree [data-path="${CSS.escape(`${binding.repoId}:${path}`)}"]`)
        ?.focus(),
    )
  const onTreeKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest('input, textarea')) return
    const mod = event.metaKey || event.ctrlKey,
      key = event.key.toLowerCase()
    if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(event.key) || (mod && key === 'a'))
      setShowFolderSelection(true)
    if (mod && key === 'c' && picked.length) {
      event.preventDefault()
      setClip(picked, false)
    } else if (mod && key === 'x' && picked.length) {
      event.preventDefault()
      setClip(picked, true)
    } else if (mod && key === 'v') {
      event.preventDefault()
      const entry = pickedEntries[0]
      void paste(entry ? dirOfTarget(entry) : '')
    } else if (mod && key === 'a') {
      event.preventDefault()
      setPicked(visible('').map((entry) => entry.path))
    } else if (event.key === 'Delete' || (event.metaKey && event.key === 'Backspace')) {
      event.preventDefault()
      deletePicked()
    } else if (event.key === 'F2' && pickedEntries.length === 1) {
      event.preventDefault()
      begin({ type: 'rename', entry: pickedEntries[0]! })
    } else if (event.key === 'Escape' && picked.length > 1) setPicked(picked.slice(-1))
    else if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault()
      const order = visible('').map((entry) => entry.path),
        current = order.indexOf(picked.at(-1) ?? ''),
        next = order[Math.max(0, Math.min(order.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1)))]
      if (!next) return
      if (event.shiftKey && anchor.current) {
        const a = order.indexOf(anchor.current),
          b = order.indexOf(next)
        setPicked(order.slice(Math.min(a, b), Math.max(a, b) + 1))
      } else {
        setPicked([next])
        anchor.current = next
      }
      moveFocus(next)
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      const entry = pickedEntries.at(-1)
      if (!entry) return
      event.preventDefault()
      if (entry.kind === 'dir' && (event.key === 'ArrowRight') !== open.has(entry.path)) toggle(entry.path)
      else if (event.key === 'ArrowLeft' && parentOf(entry.path)) {
        setPicked([parentOf(entry.path)])
        anchor.current = parentOf(entry.path)
        moveFocus(parentOf(entry.path))
      }
    }
  }
  // "New file" and "New folder" in the panel header go to the tree used last, inside the selected folder.
  useEffect(() => {
    const create = (event: Event) => {
      if (shared.lastRepo ? shared.lastRepo !== binding.repoId : !primary) return
      const entry = pickedEntries[0]
      begin({
        type: 'create',
        parent: entry ? dirOfTarget(entry) : '',
        kind: (event as CustomEvent<'file' | 'dir'>).detail,
      })
    }
    window.addEventListener('ramu:explorer-new', create)
    return () => window.removeEventListener('ramu:explorer-new', create)
  })
  const copy = async (path: string) => {
    try {
      await copyText(path)
    } catch (reason) {
      notifyError(errorText(reason), 'Files')
    }
  }
  const begin = (next: NonNullable<typeof action>) => {
    setError(null)
    setName(next.type === 'rename' ? next.entry.name : '')
    setAction(next)
    // The new name is typed inside the folder it goes in, so that folder opens.
    if (next.type === 'create' && !open.has(next.parent)) toggle(next.parent)
  }
  const multi = picked.length > 1 && picked.includes(target.path)
  const targets = multi ? pickedEntries : [target]
  const pasteDir = dirOfTarget(target)
  const context = useContextMenu(
    'File actions',
    explorerMenuEntries({
      hostId: host.id,
      isLocal: host.isLocal,
      ws,
      taskId,
      viewTaskId,
      terminalTitle,
      binding,
      target,
      targets,
      multi,
      busy,
      pasteDir,
      setClip,
      begin,
      deletePicked,
      placeInto,
      paste,
      download,
      systemFiles,
      copy,
      fail,
    }),
  )
  const confirmAction = async () => {
    if (!action) return
    setBusy(true)
    setError(null)
    try {
      if (action.type === 'create') {
        if (!isValidEntryName(name)) throw new Error(t('Enter a file or folder name without slashes.'))
        const path = action.parent ? `${action.parent}/${name}` : name
        await invoke('files.create', taskId, binding.repoId, path, action.kind)
        setOpen((current) => new Set([...current, action.parent, ...(action.kind === 'dir' ? [path] : [])]))
        await load(action.parent)
        if (action.kind === 'file') openFile(path, false)
        else await load(path)
      } else if (action.type === 'delete') {
        const inside = (view: { path: string }) => action.entries.some((entry) => isWithin(view.path, entry.path))
        const affected = (ws.taskUi[ws.workspaceOf(taskId)]?.views ?? []).filter(
          (view) =>
            (view.kind === 'file' || (view.kind === 'diff' && !view.oid)) &&
            view.repoId === binding.repoId &&
            inside(view),
        )
        if (affected.some((view) => ws.dirty[view.id]))
          throw new Error(t('Save or close unsaved files in these items before continuing.'))
        for (const entry of action.entries) await invoke('files.delete', taskId, binding.repoId, entry.path)
        // A pinned one stays, and says the file is gone.
        const pinnedIn = ws.taskUi[ws.workspaceOf(taskId)]
        ws.closeViews(
          taskId,
          affected.map((view) => view.id).filter((id) => !isPinned(pinnedIn, id)),
        )
        setPicked([])
        await Promise.all([...new Set(action.entries.map((entry) => parentOf(entry.path)))].map(load))
      } else {
        const affected = (ws.taskUi[ws.workspaceOf(taskId)]?.views ?? []).filter(
          (view) =>
            (view.kind === 'file' || (view.kind === 'diff' && !view.oid)) &&
            view.repoId === binding.repoId &&
            isWithin(view.path, action.entry.path),
        )
        if (affected.some((view) => ws.dirty[view.id]))
          throw new Error(t('Save or close unsaved files in this item before continuing.'))
        const parent = parentOf(action.entry.path)
        if (!isValidEntryName(name)) throw new Error(t('Enter a file or folder name without slashes.'))
        const destination = joinPath(parent, name)
        if (destination !== action.entry.path) {
          await invoke('files.rename', taskId, binding.repoId, action.entry.path, destination)
          ws.renameFileViews(taskId, binding.repoId, action.entry.path, destination)
          const expanded = new Set(
            [...open].map((path) =>
              isWithin(path, action.entry.path) ? destination + path.slice(action.entry.path.length) : path,
            ),
          )
          setOpen(expanded)
          setPicked([destination])
          await Promise.all([...expanded].map(load))
        }
      }
      setAction(null)
      window.dispatchEvent(new Event('ramu:git-updated'))
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }

  const handlers: TreeRowHandlers = {
    onContextMenu: (event, e) => {
      setShowFolderSelection(true)
      shared.lastRepo = binding.repoId
      if (!picked.includes(e.path)) {
        setPicked([e.path])
        anchor.current = e.path
      }
      setTarget(e)
      void readSystemFiles()
      context.onContextMenu(event)
    },
    onContextKey: (event, e) => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        setTarget(e)
        void readSystemFiles()
        context.onKeyDown(event)
      }
    },
    onDragOver: (event, e) => {
      dragOver(event, dirOfTarget(e))
      if (acceptsDrop(event)) springOpen(e)
    },
    onDragLeave: () => {
      cancelSpring()
      setDropDir(null)
    },
    onDrop: (event, e) => dropInto(event, dirOfTarget(e)),
    onDragEnd: () => {
      endPinDrag()
      explorerClipboard.dragging = null
      cancelSpring()
      setDropDir(null)
    },
    onDragStart: (event, e) => {
      setShowFolderSelection(true)
      // Dragging a selected row takes the whole selection; any other row is dragged alone.
      const group = picked.includes(e.path) && pickedEntries.length > 1 ? pickedEntries : [e]
      if (group.length === 1) {
        setPicked([e.path])
        anchor.current = e.path
      }
      explorerClipboard.dragging = { ...here, paths: group.map((entry) => entry.path) }
      event.dataTransfer.setData(
        FILE_DRAG_TYPE,
        JSON.stringify({
          repoId: binding.repoId,
          path: e.path,
          kind: e.kind,
          items: group.map((entry) => ({ path: entry.path, kind: entry.kind })),
        }),
      )
      if (group.length === 1 && e.kind === 'file')
        startPinDrag(event, {
          kind: 'file',
          repoId: binding.repoId,
          path: e.path,
          ...(viewTaskId !== taskId ? { taskId } : {}),
        })
      event.dataTransfer.effectAllowed = 'copyMove'
    },
    onOpenPinned: (e) => {
      if (e.kind === 'file') openFile(e.path, false)
    },
    onClick: (event, e) => {
      if (selectRow(e, event)) return
      if (e.kind === 'dir') toggle(e.path)
      else openFile(e.path, true)
    },
  }

  const markOf = (entry: DirEntry) => gitMarkOf(marks, entry)
  /** Files deleted from the working tree keep a row in their folder until committed; it opens their diff in Changes. */
  const deletedRows = (dir: string, listed: DirEntry[]) =>
    marks.deleted
      .filter((path) => parentOf(path) === dir && !listed.some((entry) => entry.path === path))
      .map((path) => (
        <TreeRow
          key={`deleted:${path}`}
          entry={{ name: baseName(path), path, kind: 'file' }}
          depth={depthOf(path)}
          repoId={binding.repoId}
          isOpen={false}
          isSelected={false}
          isPicked={false}
          isDropTarget={false}
          mark={marks.files.get(path)}
          handlers={deletedHandlers}
        />
      ))
  const top = rootless ? 0 : 1
  const depthOf = (path: string) => path.split('/').length - 1 + top
  const deletedHandlers: Partial<TreeRowHandlers> = {
    ...handlers,
    onContextMenu: (event) => event.preventDefault(),
    onContextKey: () => {},
    onDragStart: (event) => event.preventDefault(),
    onOpenPinned: undefined,
    onClick: (_event, e) => {
      chooseChanges(changesKey(host.id, ws.workspaceOf(taskId)), {
        repoId: binding.repoId,
        scope: 'uncommitted',
        commit: null,
        file: { path: e.path, staged: 'all' },
      })
      ws.openView(viewTaskId, { kind: 'scm' })
    },
  }
  const newField = (dir: string, depth: number) =>
    action?.type === 'create' && action.parent === dir ? (
      <NewEntryField
        kind={action.kind}
        depth={depth}
        name={name}
        setName={setName}
        nameInput={nameInput}
        busy={busy}
        error={error}
        onCancel={() => {
          if (!busy) setAction(null)
        }}
        onConfirm={() => void confirmAction()}
      />
    ) : null

  // A folder of thousands draws its first rows, and as far as the row the person is on or the file that is open.
  const needed = [picked.at(-1), selectedPath].filter((path): path is string => !!path)
  const needsRow = (entry: DirEntry) =>
    needed.some((path) => path === entry.path || (entry.kind === 'dir' && path.startsWith(`${entry.path}/`)))
  const render = (dir: string, depth: number) =>
    children[dir] === undefined ? (
      <TreeLoading depth={depth} />
    ) : (
      <>
        {newField(dir, depth)}
        <GrowingRows items={children[dir]} itemKey={(e) => e.path} reach={needsRow}>
          {(e) => {
            const isFile = e.kind !== 'dir'
            return (
              <div>
                <TreeRow
                  entry={e}
                  depth={depth}
                  repoId={binding.repoId}
                  isOpen={open.has(e.path)}
                  isSelected={isFile && e.path === selectedPath}
                  isPicked={picked.includes(e.path) && (isFile || showFolderSelection)}
                  isDropTarget={dropDir === e.path}
                  mark={markOf(e)}
                  rowRef={isFile && e.path === selectedPath ? selectedRow : undefined}
                  handlers={handlers}
                />
                {e.kind === 'dir' && open.has(e.path) && (
                  <div
                    className={TREE_CHILDREN_CLASS}
                    style={{ '--tree-guide-left': `${14 + depth * 12}px` } as CSSProperties}
                  >
                    {render(e.path, depth + 1)}
                  </div>
                )}
              </div>
            )
          }}
        </GrowingRows>
        {deletedRows(dir, children[dir])}
        {rootless && !dir && !children[dir].length && !marks.deleted.length && !action && (
          <p className="m-0 flex h-7 items-center px-2 text-control text-muted-foreground">{t('No files yet')}</p>
        )}
      </>
    )

  const targetRoot = () => setTarget({ name: binding.repoName, path: '', kind: 'dir' })
  return (
    <div
      className={`${REPO_TREE_CLASS}${rootless ? ' pb-7' : ''}${rootless && dropDir === '' ? ' drop-target' : ''}`}
      // Rows open their own menu and stop there, so this is the room below them.
      onContextMenu={
        rootless
          ? (event) => {
              targetRoot()
              void readSystemFiles()
              context.onContextMenu(event)
            }
          : undefined
      }
      onDragOver={(event) => dragOver(event, '')}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropDir(null)
      }}
      onDrop={(event) => dropInto(event, '')}
      onKeyDown={onTreeKey}
      onFocusCapture={() => {
        shared.lastRepo = binding.repoId
      }}
    >
      {context.menu}
      {action && action.type !== 'create' && (
        <ActionDialog
          action={action}
          repoName={binding.repoName}
          name={name}
          setName={setName}
          nameInput={nameInput}
          busy={busy}
          error={error}
          onCancel={() => {
            if (!busy) setAction(null)
          }}
          onConfirm={() => void confirmAction()}
        />
      )}
      {!rootless && (
        <Button
          variant="tree"
          className={`${TREE_ROOT_CLASS}${dropDir === '' ? ' drop-target' : ''}`}
          onDragOver={(event) => dragOver(event, '')}
          onDragLeave={() => setDropDir(null)}
          onDrop={(event) => dropInto(event, '')}
          onContextMenu={(event) => {
            targetRoot()
            void readSystemFiles()
            context.onContextMenu(event)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
              targetRoot()
              context.onKeyDown(event)
            }
          }}
          onClick={() => toggle('')}
          title={binding.cwd}
        >
          <TreeCaret open={open.has('')} />
          <span className="strong flex-none font-semibold text-foreground">
            {named.own ? t(named.name) : named.name}
          </span>
          <span className="muted min-w-0 truncate text-caption text-(--text-3)">
            {[
              computers ? hostName(host.id) : null,
              binding.folderOnly ? t('folder') : binding.mode === 'worktree' ? binding.taskBranch : t('checkout'),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </Button>
      )}
      {(rootless || open.has('')) && (
        <div className={TREE_CHILDREN_CLASS} style={{ '--tree-guide-left': '14px' } as CSSProperties}>
          {render('', top)}
        </div>
      )}
    </div>
  )
}
