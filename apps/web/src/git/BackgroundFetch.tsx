import { useCallback, useRef } from 'react'
import { useAppSettings } from '../settings/AppSettings'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { isGitBusy, useGitBusy, withGitBackground } from './gitBusy'
import { useAutoFetch } from './GitControls'

/**
 * Keeps the repository of the thread on screen up to date with its remote: fetches while it is in view, and pulls when
 * the person allows it and nothing is unsaved or under way. `paused` on the pages that belong to no thread. Renders
 * nothing.
 */
export function BackgroundFetch({ paused }: { paused: boolean }) {
  const ws = useWorkspace()
  const { invoke } = useHost()
  const taskId = paused ? undefined : ws.ui.activeTaskId
  const state = taskId ? ws.taskUi[taskId] : undefined
  const view = state?.views.find((v) => v.id === state.activeViewId)
  // A project folder that is not a repository (one holding several) has no remote, so this follows a repository: the
  // open tab's, else the first, never the folder before it.
  const gitBindings = taskId ? (ws.bindings[taskId] ?? []).filter((b) => !b.folderOnly) : []
  const openRepo = view && 'repoId' in view ? view.repoId : undefined
  const repoId = gitBindings.find((b) => b.repoId === openRepo)?.repoId ?? gitBindings[0]?.repoId
  const binding = taskId && repoId ? ws.binding(taskId, repoId) : undefined
  const busy = useGitBusy(taskId, binding?.repoId)
  const { preferences } = useAppSettings()
  const autoPullContext = useRef({ taskId, repoId, allowed: false })
  autoPullContext.current = {
    taskId,
    repoId,
    allowed: preferences.autoPull && !busy && !Object.values(ws.dirty).some(Boolean),
  }
  const autoFetch = useCallback(
    async (opening: boolean) => {
      if (!taskId || !binding || binding.setupState !== 'ready') return
      // Queued with user actions on this repo: skipped while one runs, and a user action that arrives waits for it.
      await withGitBackground(taskId, binding.repoId, async () => {
        const current = autoPullContext.current
        const mayPull =
          !opening &&
          current.allowed &&
          !isGitBusy(taskId, binding.repoId) &&
          current.taskId === taskId &&
          current.repoId === binding.repoId
        if (await invoke('git.refreshRemote', taskId, binding.repoId, mayPull))
          window.dispatchEvent(new Event('ramu:git-updated'))
      })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [taskId, binding?.repoId, binding?.setupState, invoke] by design; the values it reads beyond these are current as of that run
    [taskId, binding?.repoId, binding?.setupState, invoke],
  )
  useAutoFetch(binding?.setupState === 'ready' ? autoFetch : null)
  return null
}
