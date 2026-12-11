import { View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native'
import { useSay } from '../i18n'
import { radius, space, useTheme } from '../theme'
import { useSkeletonDelay } from '../runtime/useLoadState'

/** Bars in the field fill, so placeholders read as part of the surface they stand in for, as on the desktop. */
function Bar({ width, height = 12, style }: { width: DimensionValue; height?: number; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme()
  return <View style={[{ width, height, borderRadius: radius.s, backgroundColor: c.fill }, style]} />
}

const WIDTHS: DimensionValue[] = ['62%', '43%', '74%', '52%', '35%']
const TURN_WIDTHS: DimensionValue[] = ['38%', '28%', '44%']

/**
 * A true first load's placeholder under the one loading rule (`useLoadState`): rows the height of the list's own rows,
 * so nothing moves when they arrive. Nothing shows for `SKELETON_DELAY_MS`, so a quick load shows nothing before its
 * content. Never shown for a refresh, and never beside a spinner.
 */
export function ListSkeleton({
  rows = 4,
  rowHeight = 48,
  label,
  style,
}: {
  rows?: number
  rowHeight?: number
  label?: string
  style?: StyleProp<ViewStyle>
}) {
  const say = useSay()
  const shown = useSkeletonDelay(true)
  if (!shown) return null
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label ?? say('Loading…')}
      testID="list-skeleton"
      style={[{ paddingHorizontal: space.l }, style]}
    >
      {Array.from({ length: rows }, (_, index) => (
        <View
          key={index}
          style={{ height: rowHeight, flexDirection: 'row', alignItems: 'center', gap: space.m }}
          importantForAccessibility="no-hide-descendants"
        >
          <Bar width={16} height={16} />
          <Bar width={WIDTHS[index % WIDTHS.length]!} />
        </View>
      ))}
    </View>
  )
}

/** A conversation's first load: your message on the right, the reply as plain lines below it, as the desktop draws it. */
export function ChatSkeleton({ turns = 3, label }: { turns?: number; label?: string }) {
  const say = useSay()
  const shown = useSkeletonDelay(true)
  if (!shown) return null
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label ?? say('Loading conversation')}
      testID="chat-skeleton"
      style={{ padding: space.l, gap: space.l }}
    >
      {Array.from({ length: turns }, (_, index) => (
        <View key={index} style={{ gap: space.m }} importantForAccessibility="no-hide-descendants">
          <Bar width={TURN_WIDTHS[index % TURN_WIDTHS.length]!} height={32} style={{ alignSelf: 'flex-end' }} />
          <Bar width="92%" height={14} />
          <Bar width="78%" height={14} />
          <Bar width="54%" height={14} />
        </View>
      ))}
    </View>
  )
}
