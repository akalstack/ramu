import { Text, View } from 'react-native'
import type { StartMark as Mark } from '@ramu/shared/startMark'
import { Folder, Hash } from '../icons'
import { radius, useTheme } from '../theme'
import { AnimatedMark } from './AnimatedMark'

/** A start screen's big mark (see `startMark`), as on the desktop: Ramu's logo, a project's initial or folder, or a topic's icon. */
export function StartMark({ mark, size = 48 }: { mark: Mark; size?: number }) {
  const { c } = useTheme()
  if (mark.kind === 'ramu') return <AnimatedMark size={size} />
  const glyph = Math.round(size * 0.44)
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: radius.m,
        backgroundColor: c.fill,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {mark.kind === 'initial' || (mark.kind === 'topic' && mark.icon) ? (
        <Text style={{ fontSize: glyph, fontWeight: '600', color: c.text2 }}>
          {mark.kind === 'initial' ? mark.letter : mark.icon}
        </Text>
      ) : mark.kind === 'folder' ? (
        <Folder size={glyph} color={c.text2} />
      ) : (
        <Hash size={glyph} color={c.text2} />
      )}
    </View>
  )
}
