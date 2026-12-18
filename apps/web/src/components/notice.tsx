import type { ReactNode } from 'react'
import { cn } from 'cn'
import { CircleAlert, CircleCheck, Info, TriangleAlert } from '@/icons'
import { TONE_TEXT, type Tone } from './tone'

const WASH: Record<Tone, string> = {
  neutral: 'bg-fill',
  accent: 'bg-(--accent-wash)',
  ok: 'bg-(--ok-wash)',
  warn: 'bg-fill shadow-[inset_2px_0_0_var(--need)]',
  bad: 'bg-(--bad-wash)',
}
const ICON: Record<Tone, typeof Info> = {
  neutral: Info,
  accent: Info,
  ok: CircleCheck,
  warn: TriangleAlert,
  bad: CircleAlert,
}

/**
 * What the person should know before going on, on a tinted wash: it cannot be undone, it costs money, it failed. Only
 * the icon takes the tone's color, so the words read the same on every theme; actions sit under the text.
 */
export function Notice({
  tone = 'neutral',
  icon,
  title,
  children,
  actions,
  className,
  role,
}: {
  tone?: Tone
  /** Replaces the tone's own icon. */
  icon?: ReactNode
  title?: ReactNode
  children?: ReactNode
  actions?: ReactNode
  className?: string
  /** `alert` for a failure the person must hear about, `status` for one that updates quietly. */
  role?: 'alert' | 'status'
}) {
  const Icon = ICON[tone]
  return (
    <div
      role={role}
      className={cn('flex min-w-0 items-start gap-2 rounded-(--radius-s) px-2.5 py-2', WASH[tone], className)}
    >
      <span className={cn('mt-0.5 flex flex-none [&_svg]:size-3.5', TONE_TEXT[tone])} aria-hidden>
        {icon ?? <Icon />}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {title && <p className="m-0 text-control font-medium text-foreground [overflow-wrap:anywhere]">{title}</p>}
        {children && (
          <div className="min-w-0 text-caption text-muted-foreground [overflow-wrap:anywhere]">{children}</div>
        )}
        {actions && <div className="mt-1.5 flex flex-wrap items-center gap-1.5">{actions}</div>}
      </div>
    </div>
  )
}
