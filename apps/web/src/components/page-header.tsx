import type { ReactNode } from 'react'

/**
 * The top row of a page (Ramu, Work, Needs you): its title at the left, its tabs centred and its actions at the right,
 * across the page's whole width, so it sits the same whether the page below is a centred list or a split view.
 */
export function PageHeader({ title, tabs, actions }: { title?: ReactNode; tabs?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="grid h-11 flex-none grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 border-b border-(--line) px-6">
      <div className="flex min-w-0 items-center gap-2">{title}</div>
      <div className="flex h-full min-w-0 items-center">{tabs}</div>
      <div className="flex min-w-0 items-center justify-end gap-1">{actions}</div>
    </div>
  )
}
