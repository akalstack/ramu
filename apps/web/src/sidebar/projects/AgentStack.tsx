import type { Task } from '@ramu/shared/types'
import { providerStack } from '@ramu/shared/chat/threadProviders'
import { providerName } from '@ramu/shared/providers/providers'
import { ProviderIcon } from '../../models/ProviderIcon'

/*
 * Each mark sits on a 16px round chip, so the stack reads as one agent beside another rather than marks cut into each
 * other. The next chip starts 11px later and covers the right 5px of the one before; instead of a ring painted in the
 * row's colour, each covered chip has a circle cut out under the next one (its 8px radius plus a 1px gap), so the gap
 * shows whatever is behind the row: the sidebar, a hover or selected fill, in light and dark alike.
 */
const CHIP = 'inline-grid size-4 flex-none place-items-center rounded-full bg-raised'
const COVERED = '-mr-[5px] [mask-image:radial-gradient(circle_at_19px_50%,transparent_9px,#000_9.5px)]'

/**
 * The agents that have worked in a thread as an overlapping stack, oldest first, with the one leading now last: on top,
 * whole and in its colours, the earlier ones (a handoff, a helper on another provider) grey and tucked behind it. Agents beyond the
 * stack's room show as "+N"; the label and tooltip name all of them.
 */
export function AgentStack({ task }: { task: Task }) {
  const all = task.providers ?? []
  const agents = providerStack(all)
  if (!agents.length) return null
  const names = all.map((provider) => providerName(provider)).join(', ')
  const hidden = all.length - agents.length
  return (
    <span className="agent-stack inline-flex flex-none items-center" role="img" aria-label={names} title={names}>
      {hidden > 0 && <span className="mr-0.5 text-[10px] leading-3 text-muted-foreground tabular-nums">+{hidden}</span>}
      {agents.map((provider, index) =>
        index < agents.length - 1 ? (
          <span key={provider} className={`${CHIP} ${COVERED}`}>
            <ProviderIcon provider={provider} size={10} className="opacity-45 grayscale" />
          </span>
        ) : (
          <span key={provider} className={CHIP}>
            <ProviderIcon provider={provider} size={10} />
          </span>
        ),
      )}
    </span>
  )
}
