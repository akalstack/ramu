import { forwardRef, useId, useSyncExternalStore } from 'react'
import type { LucideIcon, LucideProps } from 'lucide-react'
import { cn } from 'cn'
import type { ThemeableIcon } from '@ramu/shared/themeIcons'
import { backdropImage, subscribeBackdropImages } from './backdrop'
import { effectiveTheme, subscribeTheme } from './themes'

/** The theme's picture for an icon as `mode data`, or undefined to draw the built-in icon. */
function picture(name: ThemeableIcon): string | undefined {
  const icon = effectiveTheme().icons?.[name]
  const data = icon && backdropImage(icon.image)
  return data ? `${icon.mode} ${data}` : undefined
}

function subscribe(listener: () => void) {
  const offTheme = subscribeTheme(listener)
  const offImages = subscribeBackdropImages(listener)
  return () => {
    offTheme()
    offImages()
  }
}

const kebab = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()

/**
 * Wraps a built-in icon so a theme can replace it. The replacement is an `<svg>` like the built-in one, so every size,
 * class and layout rule still applies, holding the theme's picture as an SVG `<image>`. A picture drawn that way runs
 * no script and loads nothing, whatever it contains. In `shape` mode only its outline is used, filled with the
 * surrounding text color, so hover, disabled and status colors keep working.
 */
export function themed(name: ThemeableIcon, Base: LucideIcon): LucideIcon {
  const Icon = forwardRef<SVGSVGElement, LucideProps>(function ThemedIcon(props, ref) {
    const snapshot = () => picture(name)
    const found = useSyncExternalStore(subscribe, snapshot, snapshot)
    const mask = `theme-icon-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`
    if (!found) return <Base ref={ref} {...props} />
    const {
      size = 24,
      className,
      color,
      children,
      strokeWidth: _stroke,
      absoluteStrokeWidth: _absolute,
      ...rest
    } = props
    const space = found.indexOf(' ')
    const mode = found.slice(0, space)
    const data = found.slice(space + 1)
    const labelled = !!(rest['aria-label'] || rest['aria-labelledby'] || rest.role)
    return (
      <svg
        ref={ref}
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden={labelled ? undefined : true}
        className={cn('lucide', `lucide-${kebab(name)}`, 'theme-icon', className)}
        {...(color && { color })}
        {...rest}
      >
        {mode === 'color' ? (
          <image href={data} width="24" height="24" preserveAspectRatio="xMidYMid meet" />
        ) : (
          <>
            <mask id={mask} style={{ maskType: 'alpha' }}>
              <image href={data} width="24" height="24" preserveAspectRatio="xMidYMid meet" />
            </mask>
            <rect width="24" height="24" fill="currentColor" mask={`url(#${mask})`} />
          </>
        )}
        {children}
      </svg>
    )
  })
  Icon.displayName = name
  return Icon as LucideIcon
}
