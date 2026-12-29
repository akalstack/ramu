import { useLayoutEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { radius, font, useTheme } from '../theme'
import { T, tap } from './ui'

/**
 * A quiet button beside a line of the agent's work: muted words with no underline, fill or border at rest, and the soft
 * fill and brighter words while pressed. The press area is padded past 44pt without making the line taller. A press that
 * takes a moment (`busyLabel`) says so in the same place until it answers, at the width of the wider words. `onShown`
 * runs while it is drawn, and what it returns once it is gone; it stays the same function.
 */
export function QuietLink({
  label,
  busyLabel,
  hint,
  onPress,
  onShown,
}: {
  label: string
  busyLabel?: string
  hint?: string
  onPress: () => void | Promise<void>
  onShown?: () => () => void
}) {
  const { c } = useTheme()
  const [busy, setBusy] = useState(false)
  useLayoutEffect(() => onShown?.(), [onShown])
  const words = busy && busyLabel ? busyLabel : label
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={words}
      accessibilityHint={hint}
      accessibilityState={{ busy }}
      disabled={busy}
      hitSlop={{ top: 14, bottom: 14, left: 10, right: 10 }}
      onPress={() => {
        tap()
        if (!busyLabel) return void onPress()
        setBusy(true)
        void Promise.resolve(onPress()).finally(() => setBusy(false))
      }}
      style={({ pressed }) => ({
        flexShrink: 0,
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: radius.s,
        backgroundColor: pressed ? c.pressed : undefined,
      })}
    >
      {({ pressed }) => (
        <>
          <T size={font.caption} tone={pressed ? undefined : 'text2'} numberOfLines={1}>
            {words}
          </T>
          {busyLabel ? (
            // The other words, unseen and without height, hold the width.
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{ height: 0, overflow: 'hidden', opacity: 0 }}
            >
              <T size={font.caption} numberOfLines={1}>
                {busy ? label : busyLabel}
              </T>
            </View>
          ) : null}
        </>
      )}
    </Pressable>
  )
}
