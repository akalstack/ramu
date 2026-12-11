import { useEffect, useState } from 'react'
import type { ProjectAction } from '@ramu/shared/types'
import { useHost } from './HostProvider'
import { useHostRuntime } from './workspace'

export const PROJECT_ACTIONS_EVENT = 'ramu:project-actions'

// Each host and project's last read list, so the window bar, which mounts again per thread and host, starts from it
// instead of blanking its buttons until the host answers.
const known = new Map<string, ProjectAction[]>()

/** The project's saved actions, refreshed whenever any window-bar control changes them. */
export function useProjectActions(projectId?: string) {
  const { id, invoke, status } = useHost()
  const runtime = useHostRuntime()
  const key = JSON.stringify([id, projectId])
  const [state, setState] = useState<{ key: string; actions: ProjectAction[] }>(() => ({
    key,
    actions: known.get(key) ?? [],
  }))
  useEffect(() => {
    let current = true
    let generation = 0
    const load = () => {
      const request = ++generation
      if (!projectId) return setState({ key, actions: [] })
      void invoke('projects.actions', projectId).then(
        (actions) => {
          known.set(key, actions)
          if (current && generation === request) setState({ key, actions })
        },
        () => {
          // A failed refresh, such as one during a reconnect, keeps the list it had rather than blanking it.
          if (current && generation === request)
            setState((previous) => (previous.key === key ? previous : { key, actions: [] }))
        },
      )
    }
    load()
    // A thread's own row changing never changes a project's actions.
    const off = runtime.on('workspace:changed', (change) => {
      if (change?.scope !== 'threads') load()
    })
    window.addEventListener(PROJECT_ACTIONS_EVENT, load)
    return () => {
      current = false
      off()
      window.removeEventListener(PROJECT_ACTIONS_EVENT, load)
    }
  }, [key, projectId, invoke, runtime, status])
  return state.key === key ? state.actions : (known.get(key) ?? [])
}
