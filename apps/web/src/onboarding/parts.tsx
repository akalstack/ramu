import type { ComponentProps, ReactNode } from 'react'
import { cn } from 'cn'
import { Switch } from '@/components/ui/switch'
import { RowButton } from '@/components/row-button'

/** Rows inside one group: a hairline drawn inside and hairlines between rows, on the dialog's own surface. */
export function Group({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'overflow-hidden rounded-(--radius-m) shadow-[inset_0_0_0_1px_var(--line)] [&>*+*]:border-t [&>*+*]:border-(--line)',
        className,
      )}
    >
      {children}
    </div>
  )
}

/**
 * One row of a group: the title, then either a quiet `reason` on the same line or `help` on a second line, and its
 * controls at the end. A row without help is 36px; with help it is 52px and grows only when the help wraps.
 */
export function Row({
  title,
  reason,
  help,
  tooltip,
  children,
}: {
  title: ReactNode
  reason?: ReactNode
  help?: ReactNode
  /** The fuller explanation when the row shows only a short reason. */
  tooltip?: string
  children?: ReactNode
}) {
  return (
    <div className={cn('flex items-center gap-2.5 px-3', help ? 'min-h-13 py-2' : 'min-h-9 py-1')} title={tooltip}>
      <span className="min-w-0 flex-1 leading-[1.3]">
        <span className="flex min-w-0 items-center gap-2 font-medium">
          {title}
          {reason && <span className="truncate text-caption font-normal text-(--text-3)">· {reason}</span>}
        </span>
        {help && <span className="mt-0.5 block text-caption text-(--text-3)">{help}</span>}
      </span>
      {children}
    </div>
  )
}

/** The neutral switch every setup row uses: ink when on, so violet stays for the primary action. */
export function SetupSwitch({ className, ...props }: ComponentProps<typeof Switch>) {
  return <Switch size="sm" className={cn('switch-ink', className)} {...props} />
}

/** A radio row: the ring first, then the choice and a short note, the chosen row on the hover fill. */
export function Choice({
  selected,
  title,
  note,
  meta,
  onSelect,
}: {
  selected: boolean
  title: ReactNode
  note?: ReactNode
  /** Quiet text at the row's end. */
  meta?: ReactNode
  onSelect(): void
}) {
  return (
    <RowButton
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'w-full gap-2.5 rounded-none px-3 text-foreground',
        note ? 'min-h-13 py-2' : 'min-h-9 py-1',
        selected && 'bg-hover',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'relative size-3.5 flex-none rounded-full',
          selected
            ? "shadow-[inset_0_0_0_1.5px_var(--text)] after:absolute after:inset-[3.5px] after:rounded-full after:bg-(--text) after:content-['']"
            : 'shadow-[inset_0_0_0_1.5px_var(--line-2)]',
        )}
      />
      <span className="min-w-0 flex-1 text-left leading-[1.3]">
        <span className="flex items-center gap-2 font-medium">{title}</span>
        {note && <span className="mt-0.5 block text-caption font-normal text-(--text-3)">{note}</span>}
      </span>
      {meta && <span className="flex-none text-caption text-(--text-3)">{meta}</span>}
    </RowButton>
  )
}
