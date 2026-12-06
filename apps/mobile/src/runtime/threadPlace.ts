import { useStore } from './store'
import { STANDALONE } from './types'

/** Where a thread lives, for a row about it: its project, and its host once there are several. */
export function useThreadPlace() {
  const store = useStore()
  const multi = store.computers.length > 1
  return (chat: { computerId: string; projectId: string }) =>
    [
      chat.projectId === STANDALONE
        ? undefined
        : store.projects.find((p) => p.computerId === chat.computerId && p.id === chat.projectId)?.name,
      multi ? store.computers.find((pc) => pc.id === chat.computerId)?.name : undefined,
    ]
      .filter(Boolean)
      .join(' · ')
}
