import { useEffect, useState } from 'react'
import type { Project } from '@ramu/shared/types'
import { WorktreeManager } from './WorktreeManager'
import { useWorkspace } from './workspace'

const OPEN = 'ramu:manage-worktrees'

/** Lists a repository's worktrees over whatever is open, on the host this window shows. */
export const openWorktreeManager = (project: Project) =>
  window.dispatchEvent(new CustomEvent<Project>(OPEN, { detail: project }))

/**
 * Holds the worktree list apart from the thread or menu that opened it, so deleting the open thread, or the last
 * worktree, keeps the list on screen.
 */
export function WorktreeManagerHost() {
  const ws = useWorkspace()
  const [managing, setManaging] = useState<Project | null>(null)
  useEffect(() => {
    const open = (event: Event) => setManaging((event as CustomEvent<Project>).detail)
    window.addEventListener(OPEN, open)
    return () => window.removeEventListener(OPEN, open)
  }, [])
  if (!managing) return null
  return (
    <WorktreeManager
      project={ws.projects.find((entry) => entry.id === managing.id) ?? managing}
      onClose={() => setManaging(null)}
    />
  )
}
