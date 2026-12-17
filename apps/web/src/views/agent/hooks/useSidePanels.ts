import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { AgentTask } from '@ramu/shared/types'
import { animatePanelChange } from '../../../workspace/panelMotion'
import { useHandler } from '../../../lib/steadyProps'

/**
 * The sub-agent panel beside a chat, and the command that opens it (the Agents button, ⌘⌥A and `ramu:chat-panel`).
 * The aside is a tab of the workspace panel instead (useAsideTab).
 */
export function useSidePanels({ root, tasks }: { root: RefObject<HTMLDivElement | null>; tasks: AgentTask[] }) {
  // The sub-agent panel: one agent's transcript, or '*' for the list of all of them.
  const [openAgent, setOpenAgentState] = useState<string | null>(null)
  // The dock lands in one step; the panel inside fades and slides in (motion.css).
  // It holds whole transcripts that would otherwise reflow on every frame of a width animation.
  const dock = useRef<HTMLDivElement>(null)
  // Every turn is given this, so it stays the same function.
  const setOpenAgent = useHandler((value: string | null | ((current: string | null) => string | null)) =>
    animatePanelChange(
      () => setOpenAgentState(value),
      'chat',
      typeof value === 'function' ? () => value(openAgent) !== null : value !== null,
    ),
  )
  useEffect(() => {
    const openPanel = (event: Event) => {
      if (!root.current?.checkVisibility()) return
      const panel = (event as CustomEvent<{ panel: string }>).detail.panel
      if (panel === 'agents' && tasks.length) setOpenAgent(openAgent === '*' ? null : '*')
    }
    window.addEventListener('ramu:chat-panel', openPanel)
    return () => window.removeEventListener('ramu:chat-panel', openPanel)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [openAgent, tasks] by design; the values it reads beyond these are current as of that run
  }, [openAgent, tasks])
  return { dock, openAgent, panelOpen: openAgent !== null, setOpenAgent }
}
