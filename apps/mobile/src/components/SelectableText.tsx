import type { ReactNode } from 'react'
import { Platform, Text, TextInput, type StyleProp, type TextStyle } from 'react-native'

/**
 * Text a long press selects word by word, with the system's handles. On an iPhone, React Native's own selectable Text
 * only offers to copy all of it, so there it is a text field that cannot be typed in, which selects as any text does.
 */
export function SelectableText({ style, children }: { style: StyleProp<TextStyle>; children: ReactNode }) {
  if (Platform.OS !== 'ios')
    return (
      <Text selectable style={style}>
        {children}
      </Text>
    )
  return (
    <TextInput
      multiline
      editable={false}
      scrollEnabled={false}
      accessibilityRole="text"
      style={[{ padding: 0, paddingTop: 0, margin: 0 }, style]}
    >
      {children}
    </TextInput>
  )
}
