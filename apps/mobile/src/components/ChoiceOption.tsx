import { Children, Fragment, isValidElement, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { Check } from '../icons'
import { font, radius, space, TOUCH_TARGET, useTheme } from '../theme'
import { Divider, T, tap } from './ui'

/**
 * The choices of one question as one list, parted by hairlines, so they read as one thing to answer. A few short ones
 * (`row`) stand side by side.
 */
export function OptionGroup({
  children,
  radio = false,
  row: beside = false,
}: {
  children: ReactNode
  radio?: boolean
  row?: boolean
}) {
  const { c } = useTheme()
  return (
    <View
      accessibilityRole={radio ? 'radiogroup' : undefined}
      style={{
        borderWidth: 1,
        borderColor: c.line2,
        borderRadius: radius.control,
        overflow: 'hidden',
        ...(beside ? { flexDirection: 'row' } : null),
      }}
    >
      {Children.toArray(children).map((row, index) => (
        <Fragment key={isValidElement(row) && row.key !== null ? row.key : index}>
          {index && !beside ? <Divider /> : null}
          {index && beside ? <View style={{ width: StyleSheet.hairlineWidth, backgroundColor: c.line2 }} /> : null}
          {beside ? <View style={{ flexGrow: 1, flexShrink: 1 }}>{row}</View> : row}
        </Fragment>
      ))}
    </View>
  )
}

/**
 * One choice of an `OptionGroup`: its radio or checkbox beside the label, with a small `tag` such as "Recommended", and
 * its description under them across the row. A press anywhere picks it.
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
        minHeight: TOUCH_TARGET,
        justifyContent: 'center',
        gap: 2,
        paddingHorizontal: space.m,
        paddingVertical: space.s + 2,
        backgroundColor: selected ? c.accentWash : pressed ? c.pressed : undefined,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.s }}>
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
        <T size={font.body} weight="500" style={{ flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
          {label}
          {tag ? (
            <T size={font.caption} tone="text2" weight="400">
              {`  ${tag}`}
            </T>
          ) : null}
        </T>
      </View>
      {typeof description === 'string' && description ? (
        <T size={font.control} tone="text2" style={{ lineHeight: 18 }}>
          {description}
        </T>
      ) : (
        description
      )}
    </Pressable>
  )
}
