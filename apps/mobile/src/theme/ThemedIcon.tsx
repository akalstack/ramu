import { forwardRef, useSyncExternalStore } from 'react'
import { Image } from 'react-native'
import { SvgXml } from 'react-native-svg'
import type { LucideIcon, LucideProps } from 'lucide-react-native'
import type { ThemeableIcon } from '@ramu/shared/themeIcons'
import { useThemeIfAny } from '.'
import { subscribeThemePictures, themePicture, themePicturesVersion } from './pictures'

const STROKE = { thin: 1.5, regular: 2, bold: 2.5 } as const

/**
 * An SVG that would load something from outside itself is not drawn: a theme's icon must not reach the network or read
 * files when it shows. Anything else in the document is used as the provider made it.
 */
const LOADS_SOMETHING = /(?:href|src)\s*=\s*["']\s*(?!#|data:)|url\(\s*["']?\s*(?!#|data:)/i

/**
 * Wraps a built-in icon so a theme can replace it and restyle it. A replacement SVG is drawn as native shapes, with the
 * surrounding color as its `currentColor`; a bitmap in `shape` mode is tinted to that color, so pressed, disabled and
 * status colors keep working. The theme's icon style sets line weight, corners and the quiet-icon tint.
 */
export function themed(name: ThemeableIcon, Base: LucideIcon): LucideIcon {
  // The built-in icons take no ref, so neither does the wrapper.
  const Icon = forwardRef<never, LucideProps>(function ThemedIcon(props, _ref) {
    const current = useThemeIfAny()
    useSyncExternalStore(subscribeThemePictures, themePicturesVersion)
    if (!current) return <Base {...props} />
    const { theme, c } = current
    const style = theme.style
    const color = style?.iconTint === 'accent' && props.color === c.muted ? c.accent : props.color
    const icon = theme.icons?.[name]
    const picture = icon && themePicture(icon.image)
    if (picture && !(picture.svg !== undefined && LOADS_SOMETHING.test(picture.svg))) {
      const size = Number(props.size ?? 24)
      if (picture.svg !== undefined)
        return (
          <SvgXml
            xml={picture.svg}
            width={size}
            height={size}
            color={color}
            style={props.style}
            accessibilityLabel={props.accessibilityLabel}
          />
        )
      return (
        <Image
          source={{ uri: picture.uri }}
          style={[{ width: size, height: size }, icon.mode === 'shape' && color ? { tintColor: String(color) } : null]}
          resizeMode="contain"
          accessibilityLabel={props.accessibilityLabel}
        />
      )
    }
    const sharp = style?.iconShape === 'sharp'
    return (
      <Base
        {...props}
        color={color}
        // Like the desktop, only icons drawn at the regular weight follow the theme; deliberate weights stay.
        strokeWidth={style?.iconWeight && (props.strokeWidth ?? 2) === 2 ? STROKE[style.iconWeight] : props.strokeWidth}
        {...(sharp && { strokeLinecap: 'square', strokeLinejoin: 'miter' })}
      />
    )
  })
  Icon.displayName = name
  return Icon as LucideIcon
}
