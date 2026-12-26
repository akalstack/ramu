// The routine editor's layout: cards of rows, each a name on the left and its control on the right, as in Settings.
import type { ReactNode } from 'react'
import { cn } from 'cn'
import { Switch } from '@/components/ui/switch'

/** Related choices in one card, a hairline between them. */
export function FormCard({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        'flex min-w-0 flex-col rounded-(--radius-m) bg-fill [&>*]:border-b [&>*]:border-line [&>*:last-child]:border-b-0',
        className,
      )}
    >
      {children}
    </div>
  )
}

/** The name of a choice, with what it means under it. */
function RowName({ label, hint }: { label: string; hint?: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-[1_1_120px] flex-col gap-0.5">
      <span className="text-control text-foreground">{label}</span>
      {hint && <span className="text-caption text-muted-foreground">{hint}</span>}
    </span>
  )
}

const ROW_CLASS =
  'flex min-h-11 min-w-0 items-center gap-x-4 gap-y-2 px-3.5 py-2 [&_.dropdown-trigger]:w-auto! [&_.dropdown-trigger]:max-w-full [&_input]:flex-none'

/** One choice. Its control moves under the name where the two don't fit side by side; it names itself for screen readers. */
export function FormRow({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className={cn(ROW_CLASS, 'flex-wrap')}>
      <RowName label={label} hint={hint} />
      <span className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">{children}</span>
    </div>
  )
}

/** A choice that is on or off; its whole row switches it. */
export function FormSwitch({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string
  hint?: ReactNode
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className={cn(ROW_CLASS, 'flex-row!')}>
      <RowName label={label} hint={hint} />
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </label>
  )
}

/** Fields that need the card's whole width, their names above them. */
export function FormBlock({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('grid min-w-0 gap-3 px-3.5 py-3 [&>*]:min-w-0', className)}>{children}</div>
}
