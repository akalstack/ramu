import { useState } from 'react'
import { TOOL_MOTION } from '@ramu/shared/chat/presentation'

/**
 * A label still at work, as on the phone: the label in its own (muted) color crossfades with a copy in the text color
 * over it, so it pulses lighter rather than dimming. The two opacities always add up to one copy: stacked at full
 * opacity, their antialiased edges would add up too and the label would look bold at each peak. Only opacity changes,
 * which the compositor draws without repainting the text. Every label shares one phase, set by the clock, so a new
 * label (the next command) or a re-render continues the pulse instead of restarting it.
 */
export function WorkingText({ children }: { children: React.ReactNode }) {
  const [phase] = useState(() => -(performance.now() % TOOL_MOTION.sweepMs))
  // Never wider than its row: a long command's label is cut with an ellipsis here.
  const line = 'block max-w-full overflow-hidden text-ellipsis whitespace-nowrap'
  const timing = `${TOOL_MOTION.sweepMs}ms ease-in-out ${phase}ms infinite`
  return (
    <span className="relative inline-block max-w-full align-bottom">
      <span className={`${line} motion-reduce:!animate-none`} style={{ animation: `working-fade ${timing}` }}>
        {children}
      </span>
      <span
        aria-hidden="true"
        className={`${line} pointer-events-none absolute inset-0 text-foreground opacity-0 motion-reduce:hidden`}
        style={{ animation: `working-glow ${timing}` }}
      >
        {children}
      </span>
    </span>
  )
}
