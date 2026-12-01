import { Pressable, StyleSheet, View } from 'react-native'
import { ChevronDown } from 'lucide-react-native'
import { font, radius, space, useTheme } from '../theme'
import { T, tap, type Icon } from './ui'

/**
 * One line above the message box for a thread that is held: what happened, the one fact that matters now and the usual
 * next step. Tapping the words opens the rest in a sheet, so the conversation keeps its room.
 */
export function ComposerNotice({
  icon: I,
  title,
  detail,
  warn = true,
  action,
  onOpen,
}: {
  icon: Icon
  title: string
  detail: string
  warn?: boolean
  action: { label: string; primary: boolean; disabled: boolean; onPress(): void }
  onOpen(): void
}) {
  const { c } = useTheme()
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.s,
        minHeight: 44,
        paddingHorizontal: space.m,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: c.lineStrong,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${detail}`}
        onPress={() => {
          tap()
          onOpen()
        }}
        style={{ flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space.s }}
      >
        <I size={15} color={warn ? c.warn : c.muted} strokeWidth={1.9} />
        <T size={font.caption} tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
          <T size={font.caption} weight="600" tone={warn ? 'warn' : 'text'}>
            {title}
          </T>
          {` · ${detail}`}
        </T>
        <ChevronDown size={12} color={c.muted} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={action.label}
        accessibilityState={{ disabled: action.disabled }}
        disabled={action.disabled}
        hitSlop={8}
        onPress={() => {
          tap()
          action.onPress()
        }}
        style={({ pressed }) => ({
          height: 30,
          paddingHorizontal: space.m,
          justifyContent: 'center',
          borderRadius: radius.full,
          backgroundColor: action.primary ? c.primary : pressed ? c.pressed : c.fill,
          opacity: action.disabled ? 0.5 : 1,
        })}
      >
        <T size={font.caption} weight="600" style={{ color: action.primary ? c.primaryInk : c.text }}>
          {action.label}
        </T>
      </Pressable>
    </View>
  )
}
