import { Slider as SliderPrimitive } from '@base-ui/react/slider'
import { cn } from 'cn'
import { useEffect, useState } from 'react'

/**
 * A one-thumb slider over whole steps, with an accessible name and spoken value for the thumb.
 * Same parts and classes as shadcn's Slider; the thumb only animates once it has measured itself. `compact` is for a few
 * named steps in a row of other controls: a slim track with a dot on every step, inside a taller area to press.
 */
function StepSlider({
  className,
  compact = false,
  value,
  thumbLabel,
  valueText,
  ...props
}: Omit<SliderPrimitive.Root.Props<number>, 'value' | 'defaultValue'> & {
  value: number
  compact?: boolean
  thumbLabel: string
  valueText?: string
}) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setReady(true))
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  const { min = 0, max = 100, step = 1 } = props
  return (
    <SliderPrimitive.Root
      data-slot="slider"
      data-slider-ready={ready ? '' : undefined}
      className={cn('data-horizontal:w-full', className)}
      value={value}
      thumbAlignment="edge"
      {...props}
    >
      <SliderPrimitive.Control
        className={cn(
          'relative flex w-full touch-none items-center select-none data-disabled:opacity-50',
          compact && 'h-8',
        )}
      >
        <SliderPrimitive.Track
          data-slot="slider-track"
          className={cn(
            'relative grow flex-1 min-w-0 text-left overflow-hidden rounded-full select-none data-horizontal:w-full',
            compact ? 'bg-(--line-2) data-horizontal:h-[18px]' : 'bg-muted data-horizontal:h-1',
          )}
        >
          <SliderPrimitive.Indicator
            data-slot="slider-range"
            className="bg-primary select-none data-horizontal:h-full"
          />
          {compact && (
            // Half a thumb in from each end, less half a dot, so every dot is where the thumb's middle stops.
            <span aria-hidden="true" className="absolute inset-x-2 inset-y-0 flex items-center justify-between">
              {Array.from({ length: Math.floor((max - min) / step) + 1 }, (_, index) => (
                <span
                  key={index}
                  data-slot="slider-stop"
                  className={cn(
                    'size-1 rounded-full',
                    min + index * step < value ? 'bg-primary-foreground/60' : 'bg-muted-foreground/60',
                  )}
                />
              ))}
            </span>
          )}
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          data-slot="slider-thumb"
          aria-label={thumbLabel}
          getAriaValueText={valueText ? () => valueText : undefined}
          className={cn(
            'relative block block shrink-0 rounded-full bg-white ring-ring/50 select-none after:absolute after:-inset-2 focus-visible:ring-3 focus-visible:outline-hidden',
            compact
              ? 'size-5 border border-(--line-2) shadow-sm'
              : 'size-3 border border-ring hover:ring-3 active:ring-3',
          )}
        />
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
}

export { StepSlider }
