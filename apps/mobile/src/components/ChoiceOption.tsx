import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { Check } from '../icons'
import { font, radius, space, useTheme } from '../theme'
import { T, tap } from './ui'

/**
 * One choice in a question or a card: a radio or a checkbox row with an optional description, and a small `tag` after
 * the label such as "Recommended".
 */
export function Option({
  label,
  tag,
  description,
  selected,
  multi,
  onPress,
}: {
  label: string
  tag?: string
  /** Plain words, or a drawn block such as a picture. */
  description?: ReactNode
  selected: boolean
  multi: boolean
  onPress?: () => void
}) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole={multi ? 'checkbox' : 'radio'}
      accessibilityState={{ checked: selected, disabled: !onPress }}
      disabled={!onPress}
      onPress={() => {
        tap()
        onPress?.()
      }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        gap: space.m,
        padding: space.m,
        borderRadius: radius.s,
        backgroundColor: selected ? c.accentWash : pressed ? c.pressed : c.fill,
      })}
    >
      <View
        style={{
          width: 18,
          height: 18,
          marginTop: 1,
          borderRadius: multi ? radius.xs : radius.full,
          borderWidth: 1.5,
          borderColor: selected ? c.primary : c.line2,
          backgroundColor: selected ? c.primary : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {selected ? <Check size={11} color={c.primaryInk} strokeWidth={3} /> : null}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T size={font.body} weight="500">
          {label}
          {tag ? (
            <T size={font.caption} tone="text2" weight="400">
              {`  ${tag}`}
            </T>
          ) : null}
        </T>
        {typeof description === 'string' && description ? (
          <T size={font.control} tone="text2" style={{ lineHeight: 18 }}>
            {description}
          </T>
        ) : (
          description
        )}
      </View>
    </Pressable>
  )
}
