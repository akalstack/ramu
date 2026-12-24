import { useViewOnly } from '../../composer/useViewOnly'
import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { useQueries } from '@tanstack/react-query'
import type { DirEntry, RepositoryBinding } from '@ramu/shared/types'
import { ipcQueryKeyOn } from '../../dataQueries'
import { useHost } from '../../workspace/HostProvider'
import { useHostRuntime } from '../../workspace/workspace'
import { queryInvokerFor } from '../../git/hostQuery'
import { useKeptState } from '../../lib/folds'
import { createFolderRefresh } from './folderRefresh'
import { parentOf } from './paths'

/** Expanded folders and their listings for one repository tree, kept fresh and revealing the selected file. */
export function useRepoListing(
  taskId: string,
  binding: RepositoryBinding,
  selectedPath: string | null,
  selectedRow: RefObject<HTMLButtonElement | null>,
  /** Folders shown as their own tree, left out of this one. */
  nested: Set<string>,
) {
  const host = useHost()
  const viewOnly = useViewOnly()
  const { invoke } = host
  const { on } = useHostRuntime()
  const treeKey = `${host.id}:${taskId}:${binding.repoId}`
  // The tree is drawn again for each tab and after a filter; its folders, and the file they last opened for, are kept.
  const [open, setOpen] = useKeptState<Set<string>>(`tree:${treeKey}`, () => new Set(['']))
  const [revealed, setRevealed] = useKeptState<string | null>(`tree-file:${treeKey}`, null)
  const directories = [...open]
  const listings = useQueries({
    queries: directories.map((dir) => ({
      enabled: !viewOnly,
      queryKey: ipcQueryKeyOn(host.id, 'files.list', taskId, binding.repoId, dir),
      queryFn: () => queryInvokerFor(host.id)('files.list', taskId, binding.repoId, dir),
    })),
  })
  // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on []> = {} directories.forEach((dir, index) => { const data = listings...] by design; the values it reads beyond these are current as of that run
  const children: Record<string, DirEntry[]> = {}
  directories.forEach((dir, index) => {
    const data = listings[index]?.data
    if (data) children[dir] = nested.size ? data.filter((entry) => !nested.has(entry.path)) : data
  })
  const pendingReveal = useRef<string | null>(null)

  const load = useCallback(
    async (dir: string) => {
      if (viewOnly) return
      await invoke('files.list', taskId, binding.repoId, dir).catch(() => [])
    },
    [invoke, taskId, binding.repoId, viewOnly],
  )

  useEffect(() => {
    if (!selectedPath) void load('')
  }, [load, selectedPath])

  // Reveal the active file once, without changing which activity sidebar the user chose: a folder closed after that
  // stays closed until another file, or a link, opens it.
  useEffect(() => {
    if (selectedPath === revealed) return
    setRevealed(selectedPath)
    if (!selectedPath) return
    pendingReveal.current = selectedPath
    const parts = selectedPath.split('/')
    const ancestors = ['', ...parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join('/'))]
    setOpen((current) => new Set([...current, ...ancestors]))
    void Promise.all(ancestors.map(load))
  }, [selectedPath, revealed, setRevealed, setOpen, load])

  useEffect(() => {
    if (!selectedPath || pendingReveal.current !== selectedPath || !selectedRow.current) return
    selectedRow.current.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    pendingReveal.current = null
  }, [children, open, selectedPath, selectedRow])

  // Re-list expanded directories when something inside them changes on disk.
  useEffect(() => {
    const refresh = createFolderRefresh((dir) => void load(dir))
    const off = on('fs:changed', ({ cwd, path }) => {
      if (cwd !== binding.cwd || path.startsWith('.git/')) return
      if (open.has(parentOf(path))) refresh.changed(parentOf(path))
    })
    return () => {
      off()
      // Opening a folder starts this again; a change still waiting is not lost with it.
      refresh.stop()
    }
  }, [on, binding.cwd, open, load])

  const toggle = (dir: string) => {
    setOpen((s) => {
      const next = new Set(s)
      if (next.has(dir)) next.delete(dir)
      else {
        next.add(dir)
        if (!children[dir]) void load(dir)
      }
      return next
    })
  }

  useEffect(() => {
    const refresh = () => {
      void Promise.all([...open].map(load))
    }
    const collapse = () => setOpen(new Set(['']))
    window.addEventListener('ramu:refresh-explorer', refresh)
    window.addEventListener('ramu:collapse-explorer', collapse)
    return () => {
      window.removeEventListener('ramu:refresh-explorer', refresh)
      window.removeEventListener('ramu:collapse-explorer', collapse)
    }
  }, [open, setOpen, load])

  // A folder link in chat opens that folder here, with its parents, and scrolls it into view; a file's folders open.
  const revealPath = useCallback(
    (path: string, isFile = false) => {
      const parts = path ? path.split('/') : []
      const folders = [
        '',
        ...parts.slice(0, isFile ? -1 : undefined).map((_, index) => parts.slice(0, index + 1).join('/')),
      ]
      setOpen((current) => new Set([...current, ...folders]))
      void Promise.all(folders.map(load)).then(() =>
        requestAnimationFrame(() =>
          document
            .querySelector(`[data-path="${CSS.escape(`${binding.repoId}:${path}`)}"]`)
            ?.scrollIntoView({ block: 'center', inline: 'nearest' }),
        ),
      )
    },
    [binding.repoId, setOpen, load],
  )
  useEffect(() => {
    const reveal = (event: Event) => {
      const { repoId, path } = (event as CustomEvent<{ repoId: string; path: string }>).detail
      if (repoId === binding.repoId) revealPath(path)
    }
    window.addEventListener('ramu:explorer-reveal', reveal)
    return () => window.removeEventListener('ramu:explorer-reveal', reveal)
  }, [binding.repoId, revealPath])

  const reloadAll = async () => {
    await Promise.all([...open].map(load))
  }
  return { open, setOpen, children, load, toggle, reloadAll, revealPath }
}
