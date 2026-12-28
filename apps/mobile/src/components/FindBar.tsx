import type { ReactNode } from 'react'
import { TextInput } from 'react-native'
import { ChevronDown, ChevronUp, Search, X } from '../icons'
import { TEXT_SCALE, font, radius, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { Glass } from './Glass'
import { IconButton, T } from './ui'

/** The bar's height, so a match scrolled to lands just under it. */
export const FIND_BAR_HEIGHT = 44

/** Find in what is open: the words, which match is shown of how many, up and down between them, and Close. */
export function FindBar({
  label,
  query,
  onQuery,
  current,
  count,
  onStep,
  onSubmit,
  onClose,
  children,
}: {
  label: string
  query: string
  onQuery: (query: string) => void
  /** The match being shown, from 0. */
  current: number
  count: number
  onStep: (delta: number) => void
  onSubmit: () => void
  onClose: () => void
  /** A choice of this find's own, before the arrows. */
  children?: ReactNode
}) {
  const { c, textSize } = useTheme()
  const say = useSay()
  return (
    <Glass
      radius={radius.full}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: FIND_BAR_HEIGHT,
        paddingLeft: space.m,
        gap: 2,
      }}
    >
      <Search size={15} color={c.text2} />
      <TextInput
        autoFocus
        value={query}
        onChangeText={onQuery}
        placeholder={label}
        accessibilityLabel={label}
        placeholderTextColor={c.text3}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        onSubmitEditing={onSubmit}
        // The whole height of the bar with no padding of the platform's own, so the words and the cursor sit on the
        // icons' centre line; Android also adds room around its font and would sit them off it.
        style={{
          flex: 1,
          minWidth: 0,
          alignSelf: 'stretch',
          padding: 0,
          marginLeft: space.s,
          marginRight: space.xs,
          color: c.text,
          fontSize: font.control * TEXT_SCALE[textSize],
          textAlignVertical: 'center',
          includeFontPadding: false,
        }}
      />
      {query.trim() ? (
        <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }} accessibilityLiveRegion="polite">
          {count ? say('{0} of {1}', { 0: current + 1, 1: count }) : say('No matches')}
        </T>
      ) : null}
      {children}
      <IconButton
        icon={ChevronUp}
        label={say('Previous match')}
        tone="text2"
        disabled={count < 2}
        onPress={() => onStep(-1)}
      />
      <IconButton
        icon={ChevronDown}
        label={say('Next match')}
        tone="text2"
        disabled={count < 2}
        onPress={() => onStep(1)}
      />
      <IconButton icon={X} label={say('Close find')} tone="text2" onPress={onClose} />
    </Glass>
  )
}
