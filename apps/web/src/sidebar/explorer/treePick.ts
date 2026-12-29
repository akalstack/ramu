import { useCallback, useRef, useState, type KeyboardEvent } from 'react'
import type { DirEntry } from '@ramu/shared/types'
import { parentOf } from './paths'

type Keys = { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }

/**
 * Picking rows in a tree of files, with the mouse and the keyboard: ⇧ for a run of rows, ⌘ (Ctrl) to add one, the
 * arrows to move. `root` is the folder the tree's heading stands for, and `entriesOf` a folder's rows once listed.
 */
export function useTreePick({
  repoId,
  root,
  entriesOf,
  open,
  toggle,
}: {
  repoId: string
  root: string
  entriesOf: (dir: string) => DirEntry[] | undefined
  open: Set<string>
  toggle: (dir: string) => void
}) {
  const [picked, setPicked] = useState<string[]>([])
  const [showFolderSelection, setShowFolderSelection] = useState(true)
  const anchor = useRef<string | null>(null)
  const pick = useCallback((paths: string[]) => {
    setPicked(paths)
    anchor.current = paths[0] ?? null
  }, [])
  const visible = (dir: string): DirEntry[] =>
    (entriesOf(dir) ?? []).flatMap((entry) =>
      entry.kind === 'dir' && open.has(entry.path) ? [entry, ...visible(entry.path)] : [entry],
    )
  const pickedEntries = picked
    .map((path) => entriesOf(parentOf(path))?.find((entry) => entry.path === path))
    .filter((entry): entry is DirEntry => !!entry)
  /** Picks every row between the last one picked on its own and `path`; false when either is not shown. */
  const pickUpTo = (order: string[], path: string) => {
    const a = order.indexOf(anchor.current ?? ''),
      b = order.indexOf(path)
    if (a < 0 || b < 0) return false
    setPicked(order.slice(Math.min(a, b), Math.max(a, b) + 1))
    return true
  }
  /** A click on a row. True when it changed the picked rows, so the row itself does not open. */
  const pickRow = (entry: DirEntry, event: Keys): boolean => {
    setShowFolderSelection(true)
    if (event.metaKey || event.ctrlKey) {
      setPicked((current) =>
        current.includes(entry.path) ? current.filter((path) => path !== entry.path) : [...current, entry.path],
      )
      anchor.current = entry.path
      return true
    }
    if (event.shiftKey) {
      const order = visible(root).map((item) => item.path)
      if (pickUpTo(order, entry.path)) return true
    }
    // Keep the folder as the target for file commands without showing expansion as selection.
    setShowFolderSelection(entry.kind !== 'dir')
    pick([entry.path])
    return false
  }
  /** The row a menu opens for joins the picked ones, or is picked alone. */
  const pickForMenu = (entry: DirEntry) => {
    setShowFolderSelection(true)
    if (!picked.includes(entry.path)) pick([entry.path])
  }
  /** What a drag of this row takes along: the whole selection when it is part of it, or the row alone. */
  const pickForDrag = (entry: DirEntry): DirEntry[] => {
    setShowFolderSelection(true)
    if (picked.includes(entry.path) && pickedEntries.length > 1) return pickedEntries
    pick([entry.path])
    return [entry]
  }
  const moveFocus = (path: string) =>
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`.repo-tree [data-path="${CSS.escape(`${repoId}:${path}`)}"]`)?.focus(),
    )
  /** The keys that pick rows; true when the key was one of them. */
  const onPickKey = (event: KeyboardEvent): boolean => {
    const arrow = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(event.key),
      all = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a'
    if (arrow || all) setShowFolderSelection(true)
    if (all) {
      event.preventDefault()
      setPicked(visible(root).map((entry) => entry.path))
      return true
    }
    if (event.key === 'Escape' && picked.length > 1) {
      setPicked(picked.slice(-1))
      return true
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const order = visible(root).map((entry) => entry.path),
        current = order.indexOf(picked.at(-1) ?? ''),
        next = order[Math.max(0, Math.min(order.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1)))]
      if (!next) return true
      if (!event.shiftKey || !pickUpTo(order, next)) pick([next])
      moveFocus(next)
      return true
    }
    if (arrow) {
      const entry = pickedEntries.at(-1)
      if (!entry) return true
      event.preventDefault()
      const parent = parentOf(entry.path)
      if (entry.kind === 'dir' && (event.key === 'ArrowRight') !== open.has(entry.path)) toggle(entry.path)
      else if (event.key === 'ArrowLeft' && parent !== root) {
        pick([parent])
        moveFocus(parent)
      }
      return true
    }
    return false
  }
  return {
    picked,
    pickedEntries,
    showFolderSelection,
    setShowFolderSelection,
    pick,
    pickRow,
    pickForMenu,
    pickForDrag,
    onPickKey,
  }
}
