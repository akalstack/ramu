import type { ReactNode } from 'react'
import { TextInput, View, type StyleProp, type ViewStyle } from 'react-native'
import { Search, X } from '../icons'
import { font, radius, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { IconButton } from './ui'

/** Every drawn search field's height: level with the 32pt chips that filter beside it. */
export const SEARCH_HEIGHT = 36

/**
 * The app's one drawn search field (lists, sheets, the web's stand-in for the native bar): a filled pill with no
 * border, 36pt tall, 15pt words and a 16pt mark, the same on every screen.
 */
export function ListSearch({
  value,
  onChangeText,
  label,
  placeholder = label,
  onSubmit,
  autoFocus,
  trailing,
  style,
}: {
  value: string
  onChangeText: (text: string) => void
  /** What it searches, as the accessible name and, unless `placeholder` is given, the placeholder. */
  label: string
  placeholder?: string
  onSubmit?: () => void
  autoFocus?: boolean
  /** Shown before the clear button, such as a spinner while results load. */
  trailing?: ReactNode
  /** Where it sits; by default inset from the page's edges below what is above it. */
  style?: StyleProp<ViewStyle>
}) {
  const { c } = useTheme()
  const say = useSay()
  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s,
          marginHorizontal: space.l,
          marginTop: space.m,
          height: SEARCH_HEIGHT,
          paddingLeft: space.m,
          paddingRight: value ? 2 : space.m,
          borderRadius: radius.full,
          backgroundColor: c.fill,
        },
        style,
      ]}
    >
      <Search size={16} color={c.text2} />
      <TextInput
        accessibilityLabel={label}
        placeholder={placeholder}
        placeholderTextColor={c.text3}
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        autoFocus={autoFocus}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        style={{ flex: 1, minWidth: 0, alignSelf: 'stretch', padding: 0, color: c.text, fontSize: font.body }}
      />
      {trailing}
      {value ? (
        <IconButton icon={X} label={say('Clear search')} size={32} tone="text2" onPress={() => onChangeText('')} />
      ) : null}
    </View>
  )
}
