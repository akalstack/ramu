import { SidebarDisclosureButton } from '@/components/sidebar-disclosure-button'
import { ChevronDown, type LucideIcon } from '@/icons'
import { CountBadge } from '@/components/count-badge'

/** A compact section landmark with a persistent disclosure cue and optional item count. */
export function SectionHead({
  title,
  icon: Icon,
  count,
  open,
  current,
  onToggle,
  controls,
  children,
}: {
  title: string
  icon?: LucideIcon
  count?: number
  open: boolean
  /** Closed with the item on screen inside, which the heading says. */
  current?: boolean
  onToggle: () => void
  controls: string
  children?: React.ReactNode
}) {
  return (
    <div className="section-head group/head flex min-h-8 items-center pb-1 pt-3 first:pt-1 text-caption font-medium text-(--text-3)">
      <div className="row-fill flex min-w-0 flex-1 items-center justify-between gap-2 rounded-(--radius-row) pl-2">
        <SidebarDisclosureButton
          className="row-main -ml-1 h-6 w-auto min-w-0 shrink overflow-hidden gap-1.5 px-1 py-0 text-[length:var(--font-caption)] aria-[current=true]:text-foreground"
          aria-expanded={open}
          aria-current={current || undefined}
          aria-controls={controls}
          onClick={onToggle}
        >
          {Icon && <Icon size={13} className="flex-none" aria-hidden="true" />}
          <span className="truncate" title={title}>
            {title}
          </span>
          <CountBadge count={count} showZero />
          <ChevronDown
            size={12}
            aria-hidden="true"
            className={`flex-none transition-[rotate] duration-(--enter-duration) ease-(--ease) ${open ? 'opacity-0 group-has-focus-visible/head:opacity-100 group-hover/head:opacity-100' : '-rotate-90'}`}
          />
        </SidebarDisclosureButton>
        {/* Actions show on hover and keyboard focus; a status mark beside them always does. */}
        {/* Icon buttons here take the size and right edge of the sidebar's other trailing icons (the title bar's
          sidebar toggle, search), so they share one centre line down the sidebar. */}
        {children && (
          <span className="ml-auto flex flex-none items-center gap-0.5 [&>button]:opacity-0 [&>button:focus-visible]:opacity-100 [&>button[aria-expanded='true']]:opacity-100 group-has-focus-visible/head:[&>button]:opacity-100 group-hover/head:[&>button]:opacity-100 [&>button.small-icon]:size-(--action-size)">
            {children}
          </span>
        )}
      </div>
    </div>
  )
}
