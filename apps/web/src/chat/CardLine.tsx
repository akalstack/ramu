import type { ReactNode } from 'react'
import { cn } from 'cn'

const LINE_TONE = {
  muted: 'text-muted-foreground',
  good: 'text-ok',
  warn: 'text-need',
  bad: 'text-bad',
  accent: 'text-[color:light-dark(var(--primary),var(--accent))]',
} as const

/** One fact under a row: a 13px mark in the row's icon column, then the words in caption size. */
export function CardLine({
  icon,
  tone = 'muted',
  title,
  children,
  ...data
}: {
  icon?: ReactNode
  tone?: keyof typeof LINE_TONE
  title?: string
  children: ReactNode
} & Record<`data-${string}`, string | undefined>) {
  return (
    <div
      className={cn('flex min-h-5 min-w-0 items-center gap-2 text-caption', LINE_TONE[tone])}
      title={title}
      {...data}
    >
      <span className="grid w-4 flex-none place-items-center [&>svg]:size-[13px]" aria-hidden="true">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate">{children}</span>
    </div>
  )
}
