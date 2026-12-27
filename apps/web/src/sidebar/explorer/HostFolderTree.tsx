import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useQueries } from '@tanstack/react-query'
import { ArrowUp, Copy, FolderOpen } from '@/icons'
import { TreeLoading } from './TreeLoading'
import { Button } from '@/components/desktop-button'
import { HOST_FILES_REPO } from '@ramu/shared/workspace/fileLinks'
import type { DirEntry } from '@ramu/shared/types'
import { t, useLanguage } from '../../i18n'
import { copyText } from '../../ipc'
import { useContextMenu } from '../../Menu'
import { notifyError } from '../../chat/Notifications'
import { errorText } from '../../workspace/TaskPane'
import { useHost } from '../../workspace/HostProvider'
import { useWorkspace } from '../../workspace/workspace'
import { useListPicked } from '../../lib/listDetail'
import { ipcQueryKeyOn } from '../../dataQueries'
import { queryInvokerFor } from '../../git/hostQuery'
import { ICON_BUTTON_CLASS, REPO_TREE_CLASS, TREE_CHILDREN_CLASS, TREE_ROOT_CLASS } from './constants'
import { isWithin, parentOf } from './paths'
import { TreeCaret } from './TreeCaret'
import { TreeRow, type TreeRowHandlers } from './TreeRow'
import { useKeptState } from '../../lib/folds'
import { useExplorerReveal } from './explorerReveal'
import { GrowingRows } from '@/components/growing-rows'

const absolute = (path: string) => `/${path}`
const ignore = () => {}

/** Opens `dir` and every folder above it. */
const withParents = (current: Set<string>, dir: string) => {
  const next = new Set(current)
  for (let parent = dir; ; parent = parentOf(parent)) {
    next.add(parent)
    if (!parent) break
  }
  return next
}

/**
 * The host's disk around a place outside the thread's folders: a file the thread opened, such as a report an agent
 * wrote to a temp folder, or a folder shown in Files, such as a repository an agent cloned on another host. It starts
 * at that place's folder and can step up toward `/`; it only browses, since changes to files outside the thread's
 * folders go through the editor.
 */
export function HostFolderTree({
  taskId,
  filePath,
  folder,
}: {
  taskId: string
  filePath: string | null
  /** The folder last shown in Files here, when there is one. */
  folder: string | null
}) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  // The tree is drawn again for each tab; its place, its folders and the file they last opened for are kept.
  const treeKey = `${host.id}:${taskId}`
  const [root, setRoot] = useKeptState(`host-tree-root:${treeKey}`, () => parentOf(filePath ?? folder ?? ''))
  const [open, setOpen] = useKeptState<Set<string>>(
    `host-tree:${treeKey}`,
    () => new Set([parentOf(filePath ?? folder ?? '')]),
  )
  const [opened, setOpened] = useKeptState<string | null>(`host-tree-file:${treeKey}`, null)
  const [target, setTarget] = useState<DirEntry | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const selectedRow = useRef<HTMLButtonElement>(null)
  const pickedRow = useRef<HTMLButtonElement>(null)
  const scrollToPicked = useRef(false)

  // Another outside file moves the tree to its folder, unless the folder in view already holds it.
  // Once for each file: a folder closed after that stays closed.
  useEffect(() => {
    if (filePath === opened) return
    setOpened(filePath)
    if (filePath === null) return
    const dir = parentOf(filePath)
    setRoot((current) => (current === '' || isWithin(dir, current) ? current : dir))
    setOpen((current) => withParents(current, dir))
  }, [filePath, opened, setOpened, setRoot, setOpen])
  // A folder shown in Files opens here, selected, with the folder above it as the root unless the view holds it.
  useExplorerReveal(host.id, ws.workspaceOf(taskId), HOST_FILES_REPO, (path) => {
    setRoot((current) => (current === '' || (path !== current && isWithin(path, current)) ? current : parentOf(path)))
    setOpen((current) => withParents(current, path))
    setPicked(path)
    scrollToPicked.current = true
  })
  const directories = [...open].filter((dir) => root === '' || isWithin(dir, root))
  const listings = useQueries({
    queries: directories.map((dir) => ({
      queryKey: ipcQueryKeyOn(host.id, 'files.browse', taskId, HOST_FILES_REPO, dir),
      queryFn: () => queryInvokerFor(host.id)('files.browse', taskId, HOST_FILES_REPO, dir),
      retry: false,
    })),
  })
  const children: Record<string, { entries: DirEntry[]; truncated: boolean } | Error> = {}
  directories.forEach((dir, index) => {
    const listing = listings[index]
    if (listing?.data) children[dir] = listing.data
    else if (listing?.error) children[dir] = listing.error
  })
  // Scroll the opened file into view once its row has rendered, then leave scrolling to the person.
  const revealed = useRef<string | null>(null)
  useEffect(() => {
    if (revealed.current === filePath || !selectedRow.current) return
    selectedRow.current.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    revealed.current = filePath
  })
  useEffect(() => {
    if (!scrollToPicked.current || !pickedRow.current) return
    pickedRow.current.scrollIntoView({ block: 'center', inline: 'nearest' })
    scrollToPicked.current = false
  })
  useEffect(() => {
    const refresh = () => listings.forEach((listing) => void listing.refetch())
    window.addEventListener('ramu:refresh-explorer', refresh)
    return () => window.removeEventListener('ramu:refresh-explorer', refresh)
  })

  const toggle = (dir: string) =>
    setOpen((current) => {
      const next = new Set(current)
      if (next.has(dir)) next.delete(dir)
      else next.add(dir)
      return next
    })
  const listPicked = useListPicked()
  const openFile = (path: string, preview: boolean) => {
    ws.openView(taskId, { kind: 'file', repoId: HOST_FILES_REPO, path, preview })
    listPicked()
  }
  const copy = (path: string) =>
    void copyText(absolute(path)).catch((reason) => notifyError(errorText(reason), 'Files'))
  const context = useContextMenu('File actions', [
    // Finder shows only this computer's disk; another host's entry is already shown here, in its files.
    ...(host.isLocal
      ? [
          {
            key: 'reveal',
            disabled: !target,
            label: (
              <>
                <FolderOpen size={14} />
                {t('Reveal in Finder')}
              </>
            ),
            onSelect: () => {
              if (target)
                void host
                  .invoke('files.reveal', taskId, HOST_FILES_REPO, target.path)
                  .catch((reason: unknown) => notifyError(errorText(reason), 'Files'))
            },
          },
        ]
      : []),
    {
      key: 'copy-path',
      label: (
        <>
          <Copy size={14} />
          {t('Copy path')}
        </>
      ),
      onSelect: () => target && copy(target.path),
    },
  ])
  const handlers: TreeRowHandlers = {
    onContextMenu: (event, entry) => {
      setTarget(entry)
      context.onContextMenu(event)
    },
    onContextKey: (event, entry) => {
      setTarget(entry)
      context.onKeyDown(event)
    },
    onDragOver: ignore,
    onDragLeave: ignore,
    onDrop: ignore,
    onDragEnd: ignore,
    onDragStart: (event) => event.preventDefault(),
    onOpenPinned: (entry) => {
      if (entry.kind === 'file') openFile(entry.path, false)
    },
    onClick: (_event, entry) => {
      setPicked(entry.kind === 'dir' ? entry.path : null)
      if (entry.kind === 'dir') toggle(entry.path)
      else openFile(entry.path, true)
    },
  }

  const needed = [picked, filePath].filter((path): path is string => !!path)
  const needsRow = (entry: DirEntry) =>
    needed.some((path) => path === entry.path || (entry.kind === 'dir' && path.startsWith(`${entry.path}/`)))
  const render = (dir: string, depth: number) => {
    const listing = children[dir]
    if (listing === undefined) return <TreeLoading depth={depth} />
    if (listing instanceof Error)
      return (
        <p className="muted text-muted-foreground text-caption py-1" style={{ paddingLeft: 8 + depth * 12 }}>
          {errorText(listing)}
        </p>
      )
    return (
      <>
        <GrowingRows items={listing.entries} itemKey={(entry) => entry.path} reach={needsRow}>
          {(entry) => {
            const isFile = entry.kind !== 'dir'
            return (
              <div>
                <TreeRow
                  entry={entry}
                  depth={depth}
                  repoId={HOST_FILES_REPO}
                  isOpen={open.has(entry.path)}
                  isSelected={isFile && entry.path === filePath}
                  isPicked={entry.path === picked}
                  isDropTarget={false}
                  rowRef={
                    isFile && entry.path === filePath ? selectedRow : entry.path === picked ? pickedRow : undefined
                  }
                  handlers={handlers}
                />
                {entry.kind === 'dir' && open.has(entry.path) && (
                  <div
                    className={TREE_CHILDREN_CLASS}
                    style={{ '--tree-guide-left': `${14 + depth * 12}px` } as CSSProperties}
                  >
                    {render(entry.path, depth + 1)}
                  </div>
                )}
              </div>
            )
          }}
        </GrowingRows>
        {listing.truncated && (
          <p className="muted text-muted-foreground text-caption py-1" style={{ paddingLeft: 8 + depth * 12 }}>
            {t('Showing the first {0} items.', { '0': listing.entries.length.toLocaleString() })}
          </p>
        )}
      </>
    )
  }

  return (
    <div className={REPO_TREE_CLASS}>
      {context.menu}
      <div className="flex items-center gap-0.5">
        <Button
          variant="tree"
          className={`${TREE_ROOT_CLASS} min-w-0 flex-1`}
          onClick={() => toggle(root)}
          onContextMenu={(event) => {
            setTarget({ name: absolute(root), path: root, kind: 'dir' })
            context.onContextMenu(event)
          }}
          title={absolute(root)}
        >
          <TreeCaret open={open.has(root)} />
          <span className="strong font-semibold text-foreground">{t('Outside the repository')}</span>
          <span className="muted text-muted-foreground small text-caption min-w-0 overflow-hidden text-ellipsis">
            {absolute(root)}
          </span>
        </Button>
        {root !== '' && (
          <Button
            variant="ghost"
            className={ICON_BUTTON_CLASS}
            aria-label={t('Parent folder')}
            title={t('Parent folder')}
            onClick={() => {
              const parent = parentOf(root)
              setRoot(parent)
              setOpen((current) => new Set([...current, parent]))
            }}
          >
            <ArrowUp size={14} />
          </Button>
        )}
      </div>
      {open.has(root) && (
        <div className={TREE_CHILDREN_CLASS} style={{ '--tree-guide-left': '14px' } as CSSProperties}>
          {render(root, 1)}
        </div>
      )}
    </div>
  )
}
