import { Pressable } from 'react-native'
import { ChevronDown, type Folder } from '../icons'
import { control, radius, slopFor, space, useTheme } from '../theme'
import { T, tap } from './ui'

/** A picker above a start screen's message box: what is chosen, and a tap to change it. */
export function TrayButton({
  icon: I,
  label,
  onPress,
  prompt,
}: {
  icon: typeof Folder
  label: string
  onPress: () => void
  prompt?: boolean
}) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={slopFor(control.height.sm)}
      onPress={() => {
        tap()
        onPress()
      }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        minHeight: control.height.sm,
        paddingHorizontal: space.s + 2,
        // Pills, like everything in and around the composer, as on the desktop.
        borderRadius: radius.full,
        backgroundColor: pressed ? c.pressed : prompt ? c.accentWash : 'transparent',
      })}
    >
      <I size={control.icon.sm} color={prompt ? c.accent : c.text2} strokeWidth={1.8} />
      <T size={control.label.sm} weight="500" tone={prompt ? 'accent' : 'text2'} numberOfLines={1}>
        {label}
      </T>
      <ChevronDown size={13} color={c.text2} />
    </Pressable>
  )
}
