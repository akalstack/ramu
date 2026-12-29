import { Pressable, View } from 'react-native'
import { TOUCH_TARGET, space, useTheme } from '../theme'
import { Disclosure } from './Motion'
import { GroupLabel } from './ui'

/** A group's name and count in a chat's Threads list. With `onToggle` the whole line opens and closes the group. */
export function ThreadGroupHead({
  title,
  count,
  need,
  current,
  open,
  onToggle,
}: {
  title: string
  count: number
  need: boolean
  /** Folded with the open thread inside, which the heading says. */
  current?: boolean
  open?: boolean
  onToggle?: () => void
}) {
  const { c } = useTheme()
  const label = (
    <GroupLabel count={count} need={need} strong={current}>
      {title}
    </GroupLabel>
  )
  if (!onToggle) return label
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${count}`}
      accessibilityState={{ expanded: !!open, selected: !!current }}
      onPress={onToggle}
      style={({ pressed }) => ({
        minHeight: TOUCH_TARGET,
        flexDirection: 'row',
        alignItems: 'flex-end',
        opacity: pressed ? 0.6 : 1,
      })}
    >
      {label}
      {/* On the label's line, after its count, whose own side room it takes. */}
      <View style={{ marginLeft: space.xs - space.l, paddingBottom: 9 }}>
        <Disclosure open={!!open} size={12} color={c.text2} />
      </View>
    </Pressable>
  )
}
