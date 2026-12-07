import { cn } from 'cn'
import type { StatusKind } from '@ramu/shared/tokens'
import { t, useLanguage } from '../i18n'

/**
 * The one status language (DIRECTION.md): every thread, check, run and notification shows its state with this glyph.
 *
 * `<StatusGlyph status="running" | "needs-you" | "failed" | "done" | "idle" size? label? className? />`
 *
 * - running: a violet open ring, the only looping animation; Reduce Motion stills it.
 * - needs-you: an amber dot with a halo. failed: a red dot. done: a green check. idle: a hollow grey circle.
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
}: {
  status: StatusKind
  size?: number
  label?: string | null
  className?: string
}) {
  useLanguage()
  const name = label === undefined ? t(STATUS_LABELS[status]) : label
  return (
    <span
      className={cn('status-glyph inline-grid flex-none place-items-center', className)}
      data-status={status}
      style={{ width: size, height: size }}
      {...(name ? { role: 'img', 'aria-label': name, title: name } : { 'aria-hidden': true })}
    >
      <svg viewBox="0 0 14 14" width={size} height={size} aria-hidden="true" focusable="false">
        {status === 'running' ? (
          <g className="status-glyph-spin">
            <circle cx="7" cy="7" r="4.6" fill="none" stroke="var(--run)" strokeOpacity="0.25" strokeWidth="1.75" />
            <path
              d="M7 2.4a4.6 4.6 0 0 1 4.6 4.6"
              fill="none"
              stroke="var(--run)"
              strokeWidth="1.75"
              strokeLinecap="round"
            />
          </g>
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
        ) : (
          <circle cx="7" cy="7" r="3.6" fill="none" stroke="var(--text-3)" strokeWidth="1.5" />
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
