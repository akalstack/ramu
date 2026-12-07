import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { EMOJI_GROUPS } from '@ramu/shared/topicEmoji'
import { useSay } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
import { useSheetInputStyle } from './SheetOptions'
import { Button, T, tap } from './ui'

/**
 * Emoji for what the person names and owns (a topic, an artifact), as the desktop's picker offers them: a grid by
 * group, a field for any other emoji, and Remove when the thing can go without one.
 */
export function EmojiGrid({
  value,
  max = 8,
  onPick,
  onRemove,
}: {
  value: string | null
  max?: number
  onPick: (emoji: string) => void
  onRemove?: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const inputStyle = useSheetInputStyle()
  const [typed, setTyped] = useState('')
  const pick = (emoji: string) => {
    tap()
    setTyped('')
    onPick(emoji)
  }
  return (
    <View style={{ paddingHorizontal: space.l, gap: space.m, paddingBottom: space.l }}>
      {EMOJI_GROUPS.map((group) => (
        <View key={group.label} style={{ gap: space.xs }}>
          <T size={font.caption} tone="muted">
            {say(group.label)}
          </T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {group.emoji.map((emoji) => (
              <Pressable
                key={emoji}
                accessibilityRole="button"
                accessibilityLabel={emoji}
                accessibilityState={{ selected: emoji === value }}
                onPress={() => pick(emoji)}
                style={({ pressed }) => ({
                  width: '12.5%',
                  aspectRatio: 1,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: radius.m,
                  backgroundColor: emoji === value ? c.accentSoft : pressed ? c.pressed : 'transparent',
                })}
              >
                <Text style={{ fontSize: 24 }}>{emoji}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: space.s, alignItems: 'center' }}>
        <TextInput
          value={typed}
          onChangeText={setTyped}
          maxLength={max}
          placeholder={say('Type or paste an emoji')}
          placeholderTextColor={c.placeholder}
          accessibilityLabel={say('Type or paste an emoji')}
          returnKeyType="done"
          onSubmitEditing={() => typed.trim() && pick(typed.trim())}
          style={[inputStyle, { flex: 1 }]}
        />
        {typed.trim() ? (
          <Button kind="secondary" title={say('Use')} onPress={() => pick(typed.trim())} />
        ) : onRemove && value ? (
          <Button kind="ghost" title={say('Remove')} onPress={onRemove} />
        ) : null}
      </View>
    </View>
  )
}
