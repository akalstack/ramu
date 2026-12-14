import { View } from 'react-native'
import { brandOf } from '@ramu/shared/brands'
import { radius, useTheme } from '../theme'
import { BrandIcon } from './Logos'
import { T, iconRowDivider } from './ui'

const EXTENSION_ICON = 32
/** The divider between rows with this tile: from the row's name, past the tile. */
export const EXTENSION_ROW_DIVIDER = iconRowDivider(EXTENSION_ICON)

/**
 * The square tile beside a service or server, as on the desktop: the brand's mark when Ramu has one, else its first
 * letter, so a list scans by shape and never shows a gap.
 */
export function ExtensionIcon({ name, size = EXTENSION_ICON }: { name: string; size?: number }) {
  const { c } = useTheme()
  const brand = brandOf(name)
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        // Beside the row's name, not centred on a description that runs to several lines.
        alignSelf: 'flex-start',
        borderRadius: radius.s,
        overflow: 'hidden',
        backgroundColor: c.fill,
        borderWidth: 1,
        borderColor: c.line,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {brand ? (
        <BrandIcon brand={brand} size={Math.round(size * 0.5)} />
      ) : (
        <T size={Math.round(size * 0.4)} tone="text2" weight="500">
          {name
            .replace(/[^a-z0-9]/gi, '')
            .slice(0, 1)
            .toUpperCase() || '?'}
        </T>
      )}
    </View>
  )
}
