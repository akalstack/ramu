import type { ReactNode } from 'react'
import { cn } from 'cn'
import { Kbd } from '@/components/ui/kbd'

/**
 * The choices of one question as one list, parted by hairlines, so they read as one thing to answer. A few short ones
 * (`row`) stand side by side where the card is wide enough.
 */
export function OptionList({ children, row = false }: { children: ReactNode; row?: boolean }) {
  return (
    <div className="@container min-w-0">
      <div
        className={cn(
          'flex min-w-0 flex-col overflow-hidden rounded-(--radius-s) border border-(--line-2) [&>*+*]:border-t [&>*+*]:border-(--line)',
          row && '@md:flex-row @md:[&>*]:flex-auto @md:[&>*+*]:border-t-0 @md:[&>*+*]:border-l',
        )}
        data-option-list={row ? 'row' : ''}
      >
        {children}
      </div>
    </div>
  )
}

/**
 * One choice of an `OptionList`: its radio or checkbox beside the label, and its description under them across the row.
 * A press anywhere picks it, and `hotkey` shows the number that does.
 */
export function OptionRow({
  multi,
  name,
  checked,
  onChange,
  hotkey,
  description,
  children,
}: {
  multi: boolean
  name: string
  checked: boolean
  onChange: () => void
  hotkey?: number
  description?: ReactNode
  children: ReactNode
}) {
  return (
    <label className="option grid min-h-9 grid-cols-[auto_minmax(0,1fr)_auto] content-center items-start gap-x-2 gap-y-0.5 px-2.5 py-2 leading-5 wrap-anywhere hover:bg-hover has-checked:bg-(--accent-wash) has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-(--accent) in-[fieldset:disabled]:opacity-50">
      <input
        type={multi ? 'checkbox' : 'radio'}
        name={name}
        checked={checked}
        onChange={onChange}
        className="m-0 mt-0.5 size-4 flex-none outline-none"
      />
      <span className="min-w-0 font-medium">{children}</span>
      {hotkey !== undefined && (
        <Kbd
          className="question-option-key inline-grid h-5 min-w-5 place-items-center rounded-(--radius-xs) bg-transparent [font:500_11px_var(--mono)] text-(--text-3)"
          aria-hidden="true"
        >
          {hotkey}
        </Kbd>
      )}
      {description && <div className="col-span-full min-w-0">{description}</div>}
    </label>
  )
}
