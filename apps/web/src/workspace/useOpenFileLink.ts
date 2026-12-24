import { HOST_FILES_REPO } from '@ramu/shared/workspace/fileLinks'
import { useCallback } from 'react'
import { localFileLink } from '@ramu/shared/workspace/fileLinks'
import type { FileLinkMatch } from '@ramu/shared/workspace/fileLinkChecks'
import { t } from '../i18n'
import { notifyError } from '../chat/Notifications'
import { invokeUncachedOn } from '../ipc'
import { ipcQueryKeyOn, queryClient } from '../dataQueries'
import { useHost } from './HostProvider'
import { errorText } from '../lib/errors'
import { setSavedPanelTarget } from './panelTarget'
import { useWorkspace } from './workspace'
import { showInExplorer } from '../sidebar/explorer/explorerReveal'

/** Called with every place a path names when it names more than one, so the person picks the one they meant. */
type ChooseFileMatch = (matches: FileLinkMatch[]) => void

/** Opens one place a path names: a file in the editor at its line, a folder in the Explorer. */
export function useOpenFileMatch(taskId: string | undefined) {
  const ws = useWorkspace()
  const { id: hostId, isLocal, invoke } = useHost()
  return useCallback(
    (file: FileLinkMatch) => {
      if (!taskId) return
      const showInFiles = () => {
        // A chat's Files may be on another project; the link names one of the chat's own folders.
        setSavedPanelTarget(hostId, taskId, null)
        showInExplorer(ws.setSidebar, {
          hostId,
          workspace: ws.workspaceOf(taskId),
          repoId: file.repoId,
          path: file.path,
        })
      }
      // A folder outside this thread's folders, such as a repository the agent just cloned: its project opens when
      // Ramu has it. Otherwise Finder shows one on this computer, and Files one on another host, whose disk Finder
      // cannot show.
      if (file.kind === 'folder' && file.repoId === HOST_FILES_REPO) {
        const project = ws.projects.find((entry) => entry.root?.replace(/\/+$/, '') === `/${file.path}`)
        if (project) return ws.openProject(project.id)
        if (!isLocal) return showInFiles()
        return void invoke('files.reveal', taskId, HOST_FILES_REPO, file.path).catch((error) =>
          notifyError(errorText(error), t('Couldn’t open {0}', { '0': file.path })),
        )
      }
      if (file.kind === 'folder') return showInFiles()
      ws.openView(taskId, {
        kind: 'file',
        repoId: file.repoId,
        path: file.path,
        ...(file.line
          ? {
              selection: {
                line: file.line,
                column: file.column ?? 1,
                endColumn: file.column ?? 1,
                requestId: crypto.randomUUID(),
              },
            }
          : {}),
      })
    },
    [taskId, ws, hostId, isLocal, invoke],
  )
}

/**
 * Opens a path as written in chat, the composer or a Markdown file (`src/a.ts:12`, `repo/docs/`, `file:///…`). A path
 * that names several places asks `choose`; without it, the person is told it does.
 */
export function useOpenFileLink(taskId: string | undefined) {
  const ws = useWorkspace()
  const { id: host, invoke } = useHost()
  const openMatch = useOpenFileMatch(taskId)
  return useCallback(
    (href: string, choose?: ChooseFileMatch) => {
      const local = localFileLink(href)
      if (!taskId || !local) return
      // Composer mentions carry a repository name; resolve that prefix to the checkout first.
      const binding = (ws.bindings[ws.workspaceOf(taskId)] ?? ws.bindings[taskId] ?? []).find((entry) =>
        local.path.startsWith(`${entry.repoName}/`),
      )
      const target = binding
        ? `${binding.cwd}/${local.path.slice(binding.repoName.length + 1)}${local.line ? `:${local.line}:${local.column ?? 1}` : ''}`
        : href
      const failed = t('Couldn’t open {0}', { '0': local.path })
      // Asked again on a click: the file may have gone since the reply was drawn. A host without the batch check
      // still answers the single one.
      void invokeUncachedOn(host, 'files.resolveLinks', taskId, [target], { folders: true })
        .then(
          (found) => found[0] ?? [],
          () => invoke('files.resolveLink', taskId, target, { folders: true }).then((file) => (file ? [file] : [])),
        )
        .then((matches) => {
          // A path drawn as a link reads as what it is now, so one that has gone stops looking like a link.
          queryClient.setQueryData(ipcQueryKeyOn(host, 'files.resolveLinks', taskId, href), matches)
          const [only] = matches
          if (!only)
            return notifyError(failed, t('It isn’t in this thread’s folders. It may have been moved or deleted.'))
          if (matches.length === 1) return openMatch(only)
          if (choose) return choose(matches)
          notifyError(failed, t('It matches more than one file in this thread’s folders.'))
        })
        .catch((error) => notifyError(failed, errorText(error)))
    },
    [taskId, ws, host, invoke, openMatch],
  )
}
