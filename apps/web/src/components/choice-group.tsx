import type { ComponentProps } from 'react'
import { cn } from 'cn'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { CHIP_CLASS } from './button-classes'
import { useSettingsField } from '../settings/settingsField'

/*
 * Ramu marks controls by fill, not outline (`--color-input` is transparent), so a toggle group in shadcn's outline style
 * showed its unchosen options as bare text. These give every choice a visible surface in both themes.
 */

type GroupProps = Omit<ComponentProps<typeof ToggleGroup>, 'variant' | 'spacing'>
type ItemProps = Omit<ComponentProps<typeof ToggleGroupItem>, 'variant'>

/**
 * Two to four joined choices on one quiet track, the chosen one raised: Full access / View only. The mockup's segmented
 * control (docs/contributing/ui.md): a 2px track with an 8px corner, 24px items with a 6px corner; the chosen item is the raised
 * surface with the pane's ring in light, the selected fill in dark (`--segment-on`).
 */
export function SegmentedControl({ className, onValueChange, disabled, ...props }: GroupProps) {
  // In a Settings row it marks its setting edited and follows the row's view-only state, as a switch or select does.
  const field = useSettingsField()
  return (
    <ToggleGroup
      {...props}
      disabled={disabled || field?.disabled}
      onValueChange={(...args) => {
        field?.mark()
        onValueChange?.(...args)
      }}
      spacing={0}
      className={cn(SEGMENT_TRACK_CLASS, className)}
    />
  )
}

/** The track behind the segments; also behind tabs that read as a segmented control. */
export const SEGMENT_TRACK_CLASS = 'gap-0 rounded-(--radius-row) bg-hover p-0.5'

/** One segment, its corner the track's less the 2px padding so the corners nest; also used by tabs that read as a segmented control (Needs you's Waiting / Later / Learned). */
export const SEGMENT_ITEM_CLASS =
  'h-6 min-h-6 gap-1.5 rounded-[calc(var(--radius-row)-2px)]! border-0 bg-transparent px-2.5 text-[length:var(--font-control)] font-medium text-muted-foreground shadow-none hover:bg-transparent hover:text-foreground aria-pressed:bg-(--segment-on) aria-pressed:text-foreground aria-pressed:shadow-(--segment-on-shadow)'

export function SegmentedItem({ className, ...props }: ItemProps) {
  return <ToggleGroupItem {...props} className={cn(SEGMENT_ITEM_CLASS, className)} />
}

/** Separate choices that wrap, such as kinds to filter by: each a chip, the chosen one filled. */
export function ChoiceChips({ className, ...props }: GroupProps) {
  return <ToggleGroup {...props} spacing={2} className={cn('flex-wrap gap-1.5', className)} />
}

export function ChoiceChip({ className, ...props }: ItemProps) {
  return <ToggleGroupItem {...props} className={cn(CHIP_CLASS, className)} />
}
