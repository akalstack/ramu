import type { DragEvent } from 'react'
import type { DirEntry } from '@ramu/shared/types'
import { invoke as ownInvoke } from '../../ipc'
import { FILE_DRAG_TYPE } from '../../composer/ComposerSuggestions'
import { startPinDrag } from '../../workspace/pinned'
import { downloadToThisComputer } from './download'
import { fullPath, outermost } from './paths'
import { explorerClipboard, type Clip, type TreeItems } from './shared'

/** Where a tree's items are, without saying which. */
export type TreePlace = Omit<TreeItems, 'paths'>

/** Holds items of a tree for a paste, in any tree of the window or in the file manager of this computer. */
export function copyItems(place: TreePlace, isLocal: boolean, paths: string[], cut: boolean) {
  if (!paths.length) return
  const clip: Clip = { ...place, paths, cut }
  explorerClipboard.clip = clip
  // Copies of this computer's files also go to the system clipboard, so Finder can paste them too.
  const system = isLocal && !cut ? outermost(paths).map((path) => fullPath(place.cwd, path)) : null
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

/** Starts dragging rows of a tree: to another tree, the message box, a terminal, or a file alone to the tabs. */
export function dragItems(event: DragEvent, place: TreePlace, entry: DirEntry, group: DirEntry[], viewTaskId: string) {
  explorerClipboard.dragging = { ...place, paths: group.map((item) => item.path) }
  event.dataTransfer.setData(
    FILE_DRAG_TYPE,
    JSON.stringify({
      repoId: place.repoId,
      path: entry.path,
      kind: entry.kind,
      items: group.map((item) => ({ path: item.path, kind: item.kind })),
    }),
  )
  if (group.length === 1 && entry.kind === 'file')
    startPinDrag(event, {
      kind: 'file',
      repoId: place.repoId,
      path: entry.path,
      ...(viewTaskId !== place.taskId ? { taskId: place.taskId } : {}),
    })
  event.dataTransfer.effectAllowed = 'copyMove'
}

/** Saves items of a remote host to this computer's Downloads: one file on its own, others as one copy. */
export function downloadItems({ hostId, taskId, repoId }: TreePlace, entries: DirEntry[]): Promise<unknown> {
  const [only, ...others] = entries
  return only?.kind === 'file' && !others.length
    ? ownInvoke('hostDownloads.start', hostId, taskId, repoId, only.path)
    : downloadToThisComputer(hostId, taskId, repoId, outermost(entries.map((entry) => entry.path)))
}
