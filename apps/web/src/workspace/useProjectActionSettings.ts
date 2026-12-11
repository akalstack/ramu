import { useEffect, useState } from 'react'
import type { ProjectActionSettings } from '@ramu/shared/types'
import { useHost } from './HostProvider'
import { useHostRuntime } from './workspace'
import { PROJECT_ACTIONS_EVENT } from './useProjectActions'
import { errorText } from '../lib/errors'

const empty: ProjectActionSettings = { actions: [], hiddenIds: [], customOrder: false }

type State = ProjectActionSettings & { key: string; supported: boolean; loading: boolean; error: string }
// Each host and project's last read settings, so a control mounting again shows them while they are read again.
const known = new Map<string, State>()
const initial = (key: string): State => known.get(key) ?? { key, ...empty, supported: false, loading: true, error: '' }

/** Fetch management metadata only while its dialog is mounted; commands use the visible-only list. */
export function useProjectActionSettings(projectId: string) {
  const { id, invoke, status } = useHost()
  const runtime = useHostRuntime()
  const key = JSON.stringify([id, projectId])
  const [state, setState] = useState<State>(() => initial(key))
  useEffect(() => {
    let current = true
    let generation = 0
    const load = async () => {
      const request = ++generation
      try {
        const settings = await invoke('projects.actionSettings', projectId)
        const next = { key, ...settings, supported: true, loading: false, error: '' }
        known.set(key, next)
        if (current && generation === request) setState(next)
      } catch (reason) {
        if (!current || generation !== request) return
        setState({ key, ...empty, supported: false, loading: false, error: errorText(reason) })
      }
    }
    void load()
    // A thread's own row changing never changes a project's actions.
    const off = runtime.on('workspace:changed', (change) => {
      if (change?.scope !== 'threads') void load()
    })
    const changed = () => void load()
    window.addEventListener(PROJECT_ACTIONS_EVENT, changed)
    return () => {
      current = false
      off()
      window.removeEventListener(PROJECT_ACTIONS_EVENT, changed)
    }
  }, [key, projectId, invoke, runtime, status])
  return state.key === key ? state : initial(key)
}
