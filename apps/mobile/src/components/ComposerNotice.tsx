import { Pressable, StyleSheet, View } from 'react-native'
import { ChevronDown } from '../icons'
import { font, radius, space, useTheme } from '../theme'
import { Button, T, tap, type Icon } from './ui'

/**
 * One line above the message box for a thread that is held: what happened, the one fact that matters now and the usual
 * next step. Tapping the words opens the rest in a sheet, so the conversation keeps its room.
 */
export function ComposerNotice({
  icon: I,
  title,
  detail,
  warn = true,
  lines = 1,
  action,
  onOpen,
}: {
  icon: Icon
  title: string
  detail: string
  warn?: boolean
  /** How many lines the words may take. */
  lines?: number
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
        borderBottomColor: c.line2,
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
        <I size={15} color={warn ? c.need : c.text2} strokeWidth={1.9} />
        <T size={font.caption} tone="text2" numberOfLines={lines} style={{ flexShrink: 1 }}>
          <T size={font.caption} weight="600" tone={warn ? 'need' : 'text'}>
            {title}
          </T>
          {` · ${detail}`}
        </T>
        <ChevronDown size={12} color={c.text2} />
      </Pressable>
      <Button
        kind={action.primary ? 'primary' : 'secondary'}
        size="sm"
        title={action.label}
        disabled={action.disabled}
        // A chip-like action in a one-line bar is a capsule; ordinary buttons keep the normal radius.
        style={{ borderRadius: radius.full }}
        onPress={() => {
          tap()
          action.onPress()
        }}
      />
    </View>
  )
}
