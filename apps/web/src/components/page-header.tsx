import type { ReactNode } from 'react'

/**
 * The top row of a page (Ramu, Work, Needs you): its title and then its tabs at the left, as Pull requests, Issues and
 * Routines lay theirs out, and its actions at the right, across the page's whole width.
 */
export function PageHeader({ title, tabs, actions }: { title?: ReactNode; tabs?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex h-(--pane-bar-h,44px) flex-none border-b border-(--line)">
      {/* With the sidebar hidden, a margin keeps this drag area off the title bar's buttons: it comes later in the
          document, so padding would let it swallow their clicks. */}
      <div className="flex min-w-0 flex-1 items-center gap-3 px-6 in-[.no-sidebar]:ml-(--collapsed-lead) in-[.no-sidebar]:pl-0 [-webkit-app-region:drag] [&_button]:[-webkit-app-region:no-drag] [&_input]:[-webkit-app-region:no-drag] [&_a]:[-webkit-app-region:no-drag] [&_[role=tab]]:[-webkit-app-region:no-drag]">
        <div className="flex min-w-0 items-center gap-2">{title}</div>
        {tabs && <div className="flex h-full flex-none items-center">{tabs}</div>}
        <div className="ml-auto flex min-w-0 items-center justify-end gap-1">{actions}</div>
      </div>
    </div>
  )
}
