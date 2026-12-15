import type { Task } from '@ramu/shared/types'
import { providerStack } from '@ramu/shared/chat/threadProviders'
import { providerName } from '@ramu/shared/providers/providers'
import { ProviderIcon } from '../../models/ProviderIcon'

/*
 * The marks sit bare, with no chip behind them, tucked tightly together: each next 12px mark starts 7px after the one
 * before. Instead of a ring painted in the row's colour, each covered mark has a circle cut out under the next one (its
 * 6px radius plus a 1px gap), so the gap shows whatever is behind the row: the sidebar, a hover or selected fill.
 */
const MARK = 'inline-grid size-3 flex-none place-items-center'
const COVERED = '-mr-[5px] [mask-image:radial-gradient(circle_at_13px_50%,transparent_7px,#000_7.5px)]'

/**
 * The agents that have worked in a thread as an overlapping stack, oldest first, with the one leading now last: on top,
 * whole and in its colours, the earlier ones (a handoff, a helper on another provider) grey and tucked behind it. Agents beyond the
 * stack's room show as "+N"; the label and tooltip name all of them. The marks are softened, so a white mark does not
 * outshine the thread's title.
 */
export function AgentStack({ task, leadOnly = false }: { task: Task; leadOnly?: boolean }) {
  const all = task.providers ?? []
  const agents = leadOnly ? all.slice(-1) : providerStack(all)
  if (!agents.length) return null
  const names = all.map((provider) => providerName(provider)).join(', ')
  const hidden = all.length - agents.length
  return (
    <span className="agent-stack inline-flex flex-none items-center" role="img" aria-label={names} title={names}>
      {hidden > 0 && <span className="mr-0.5 text-[10px] leading-3 text-muted-foreground tabular-nums">+{hidden}</span>}
      {agents.map((provider, index) =>
        index < agents.length - 1 ? (
          <span key={provider} className={`${MARK} ${COVERED}`}>
            <ProviderIcon provider={provider} size={12} className="opacity-35 grayscale" />
          </span>
        ) : (
          <span key={provider} className={MARK}>
            <ProviderIcon provider={provider} size={12} className="opacity-70" />
          </span>
        ),
      )}
    </span>
  )
}

/**
 * The thread's leading agent as one quiet mark for a header; the tooltip and label name every agent that worked in it.
 * Nothing while the host sent no providers (an older host), so the header never guesses.
 */
export function ThreadAgentMark({ task }: { task: Task | undefined }) {
  if (!task?.providers?.length) return null
  return (
    <span className="header-fit flex-none opacity-80">
      <AgentStack task={task} leadOnly />
    </span>
  )
}
