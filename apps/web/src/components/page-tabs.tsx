import { useId, type ReactNode } from 'react'
import { cn } from 'cn'
import { CountBadge } from '@/components/count-badge'
import { SelectionGlide } from '@/components/selection-glide'
import { TabsList, TabsTrigger } from '@/components/ui/tabs'
import { SEGMENT_ITEM_CLASS, SEGMENT_TRACK_CLASS, SegmentedControl, SegmentedItem } from './choice-group'
import { t, useLanguage } from '../i18n'

/** One tab of a page: its name, an optional icon, a plain count, and an amber badge for what waits on the person. */
export interface PageTab<V extends string = string> {
  value: V
  label: ReactNode
  icon?: ReactNode
  count?: number
  /** What waits on the person, in amber; when set it stands alone, without the plain count. */
  badge?: number
}

/** The chosen tab's raised surface, drawn on its own so it can glide from the last one. */
const SEGMENT_FILL_CLASS = 'bg-(--segment-on) shadow-(--segment-on-shadow)'

/** Every page's tab, in a list of filters or over panels alike: the mockup's segment, the chosen one raised. */
const PAGE_TAB_CLASS = cn(
  SEGMENT_ITEM_CLASS,
  'isolate flex-none data-active:bg-transparent data-active:text-foreground data-active:shadow-none dark:data-active:border-transparent dark:data-active:bg-transparent',
)

function TabInner({ tab }: { tab: PageTab }) {
  return (
    <>
      {tab.icon}
      {tab.label}
      {!!tab.badge && (
        <>
          <CountBadge count={tab.badge} need cap aria-hidden="true" />
          <span className="sr-only">{t('{0} need you', { 0: tab.badge })}</span>
        </>
      )}
      {/* Two numbers side by side read as one sum; what waits on the person is the one worth showing. */}
      {!!tab.count && !tab.badge && <CountBadge count={tab.count} cap />}
    </>
  )
}

/**
 * A page's tabs that filter one list (Pull requests' Open / Merged and closed, Issues', Routines'). Put it in
 * `PageHeader`'s `tabs`, so it sits beside the title the same way on every page.
 */
export function PageTabs<V extends string>({
  label,
  value,
  onChange,
  tabs,
  className,
}: {
  label: string
  value: V
  onChange: (value: V) => void
  tabs: PageTab<V>[]
  className?: string
}) {
  useLanguage()
  const group = useId()
  return (
    <SegmentedControl
      aria-label={label}
      className={cn('flex-none', className)}
      value={[value]}
      onValueChange={(values) => {
        const next = tabs.find((tab) => tab.value === values[0])
        if (next) onChange(next.value)
      }}
    >
      {tabs.map((tab) => (
        <SegmentedItem
          key={tab.value}
          value={tab.value}
          className="relative isolate flex-none aria-pressed:bg-transparent aria-pressed:shadow-none"
        >
          {tab.value === value && <SelectionGlide group={group} className={SEGMENT_FILL_CLASS} />}
          <TabInner tab={tab} />
        </SegmentedItem>
      ))}
    </SegmentedControl>
  )
}

/** The same tabs over panels, inside a `Tabs` root (a pull request's Overview / Files changed); `value` is the root's. */
export function PageTabsList({
  label,
  value,
  tabs,
  className,
}: {
  label?: string
  value: string
  tabs: PageTab[]
  className?: string
}) {
  useLanguage()
  const group = useId()
  return (
    <TabsList aria-label={label} className={cn(SEGMENT_TRACK_CLASS, 'h-auto! justify-start', className)}>
      {tabs.map((tab) => (
        <TabsTrigger key={tab.value} value={tab.value} className={PAGE_TAB_CLASS}>
          {tab.value === value && <SelectionGlide group={group} className={SEGMENT_FILL_CLASS} />}
          <TabInner tab={tab} />
        </TabsTrigger>
      ))}
    </TabsList>
  )
}

/**
 * A page's empty state (Needs you, Pull requests, Routines, Artifacts): it fills what is left of the pane and sits in
 * its middle, so every page's empty state is at the same height. Its scroll area is a flex column at least the pane's
 * height.
 */
export const PAGE_EMPTY_CLASS = 'flex-1 justify-center py-12'
