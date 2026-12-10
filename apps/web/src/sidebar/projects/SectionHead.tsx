import { SidebarDisclosureButton } from '@/components/sidebar-disclosure-button'
import { ChevronDown, type LucideIcon } from '@/icons'
import { formatCount } from '../../i18n'

/** A compact section landmark with a persistent disclosure cue and optional item count. */
export function SectionHead({
  title,
  icon: Icon,
  count,
  open,
  onToggle,
  controls,
  children,
}: {
  title: string
  icon?: LucideIcon
  count?: number
  open: boolean
  onToggle: () => void
  controls: string
  children?: React.ReactNode
}) {
  return (
    <div className="section-head group/head flex min-h-8 items-center justify-between gap-2 px-2 pb-1 pt-3 first:pt-1 text-caption font-medium text-muted-foreground">
      <SidebarDisclosureButton
        className="-ml-1 h-6 w-auto min-w-0 shrink overflow-hidden gap-1.5 px-1 py-0 text-[length:var(--font-caption)]"
        aria-expanded={open}
        aria-controls={controls}
        onClick={onToggle}
      >
        {Icon && <Icon size={13} className="flex-none" aria-hidden="true" />}
        <span className="truncate" title={title}>
          {title}
        </span>
        {count !== undefined && <span className="flex-none tabular-nums font-normal">{formatCount(count)}</span>}
        <ChevronDown
          size={12}
          aria-hidden="true"
          className={`flex-none transition-transform ${open ? '' : '-rotate-90'}`}
        />
      </SidebarDisclosureButton>
      {/* Icon buttons here take the size and right edge of the sidebar's other trailing icons (the title bar's
          sidebar toggle, search), so they share one centre line down the sidebar. */}
      {children && (
        <span className="-mr-2 ml-auto flex flex-none items-center gap-0.5 [&>button.small-icon]:size-(--action-size)">
          {children}
        </span>
      )}
    </div>
  )
}
