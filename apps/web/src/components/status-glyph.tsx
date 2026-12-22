import { useLayoutEffect, useRef } from 'react'
import { cn } from 'cn'
import type { StatusKind } from '@ramu/shared/tokens'
import { springFrom } from '../lib/spring'
import { t, useLanguage } from '../i18n'

/**
 * The one status language (docs/contributing/ui.md): every thread, check, run and notification shows its state with this glyph.
 *
 * `<StatusGlyph status="running" | "needs-you" | "failed" | "done" | "idle" size? label? className? />`
 *
 * - running: a violet dot with a slow breathing halo, the only looping animation; Reduce Motion stills the halo. Goal
 *   work rings the dot, the goal's target.
 * - needs-you: an amber dot with a halo. failed: a red dot. done: a green check. idle: a hollow grey circle.
 * - `waiting` on idle: three small dots, for a thread whose agent waits on threads at work, which is normal and
 *   asks nothing of the person.
 * - `held` on idle: the idle shapes in the running colour, for a thread that is not done but waits its turn.
 *
 * Colour always comes with shape. Every state draws in the same square box, so a row that changes state swaps the glyph
 * in place and nothing shifts. `label` replaces the state's own accessible name (a thread's fuller status, say); pass
 * `label={null}` when text beside the glyph already says it.
 */
export function StatusGlyph({
  status,
  size = 14,
  label,
  className,
  goal,
  waiting,
  held,
}: {
  status: StatusKind
  /** An idle mark for a thread that is not done (it waits its turn, or its threads work): the running colour, softened. */
  held?: boolean
  /** An idle thread whose agent waits on other threads at work: three small grey dots rather than the hollow circle. */
  waiting?: boolean
  /** A running thread that works toward a goal: a ring around the breathing dot, so goal work reads apart at a glance. */
  goal?: boolean
  size?: number
  label?: string | null
  className?: string
}) {
  useLanguage()
  const drawing = useRef<SVGSVGElement>(null)
  const drawn = useRef(status)
  // A state that changes in place pops in; a glyph that comes on screen with its state does not.
  useLayoutEffect(() => {
    if (drawn.current === status) return
    drawn.current = status
    if (drawing.current) springFrom(drawing.current, { opacity: 0, y: 3 })
  }, [status])
  const name = label === undefined ? t(STATUS_LABELS[status]) : label
  const idleColor = held ? 'var(--run)' : 'var(--text-3)'
  return (
    <span
      className={cn('status-glyph inline-grid flex-none place-items-center leading-none [&>svg]:block', className)}
      data-status={status}
      style={{ width: size, height: size }}
      {...(name ? { role: 'img', 'aria-label': name, title: name } : { 'aria-hidden': true })}
    >
      {/* The halo is an HTML element under the drawing, not an SVG circle: Chromium runs its transform and opacity on
          the compositor, where an SVG child's animation repaints the window every frame while any thread works. */}
      {status === 'running' ? <span className="status-glyph-halo" data-goal={goal ? '' : undefined} /> : null}
      {/* Its size inline: rows' and buttons' icon rules would otherwise size every svg to 16px, which overflows the box and
          draws the glyph below the centre of its row. */}
      <svg
        ref={drawing}
        viewBox="0 0 14 14"
        width={size}
        height={size}
        style={{ width: size, height: size }}
        aria-hidden="true"
        focusable="false"
      >
        {status === 'running' && goal ? (
          <>
            <circle cx="7" cy="7" r="6" fill="none" stroke="var(--run)" strokeWidth="1.4" />
            <circle cx="7" cy="7" r="2.2" fill="var(--run)" />
          </>
        ) : status === 'running' ? (
          // A steady violet dot that breathes, not a spinner: a thread at work is alive, not loading.
          <circle cx="7" cy="7" r="3.6" fill="var(--run)" />
        ) : status === 'needs-you' ? (
          <>
            <circle cx="7" cy="7" r="7" fill="var(--need-wash)" />
            <circle cx="7" cy="7" r="4" fill="var(--need)" />
          </>
        ) : status === 'failed' ? (
          <circle cx="7" cy="7" r="4" fill="var(--bad)" />
        ) : status === 'done' ? (
          <path
            d="M3.4 7.2 5.9 9.6 10.6 4.6"
            fill="none"
            stroke="var(--ok)"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : waiting ? (
          <>
            <circle cx="3" cy="7" r="1.4" fill={idleColor} />
            <circle cx="7" cy="7" r="1.4" fill={idleColor} />
            <circle cx="11" cy="7" r="1.4" fill={idleColor} />
          </>
        ) : (
          <circle cx="7" cy="7" r="3.6" fill="none" stroke={idleColor} strokeWidth="1.5" />
        )}
      </svg>
    </span>
  )
}

/** Each state's own name, for a glyph that stands alone. */
export const STATUS_LABELS: Record<StatusKind, string> = {
  running: 'Running',
  'needs-you': 'Needs you',
  failed: 'Failed',
  done: 'Done',
  idle: 'Idle',
}
