import { useState } from 'react'
import { WORKING_PULSE } from '@ramu/shared/tokens'
import { pulsePhase } from '@ramu/shared/pulse'

/**
 * A label still at work, as on the phone: the label in its own (muted) color crossfades with a copy in the text color
 * over it, so it pulses lighter rather than dimming. The two opacities always add up to one copy: stacked at full
 * opacity, their antialiased edges would add up too and the label would look bold at each peak. Only opacity changes,
 * which the compositor draws without repainting the text. The delay starts a new label (the next command) at
 * the wall clock's phase from its first frame, and `lib/pulseClock.ts` then holds it exactly there.
 */
export function WorkingText({ children }: { children: React.ReactNode }) {
  const [phase] = useState(() => -pulsePhase(Date.now(), WORKING_PULSE.periodMs) * WORKING_PULSE.periodMs)
  // Never wider than its row: a long command's label is cut with an ellipsis here.
  const line = 'block max-w-full overflow-hidden text-ellipsis whitespace-nowrap'
  const timing = `${WORKING_PULSE.periodMs}ms var(--working-ease) ${phase}ms infinite`
  return (
    <span className="working-text relative inline-block max-w-full align-bottom">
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
