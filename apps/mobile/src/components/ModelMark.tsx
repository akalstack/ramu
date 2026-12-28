import { useWindowDimensions, View } from 'react-native'
import { runsOnText, type RunsOn } from '@ramu/shared/chat/threadCard'
import { font, space, TEXT_SCALE, useTheme } from '../theme'
import { ProviderIcon } from './Logos'
import { T } from './ui'

/** What a card runs on, as on the desktop: the provider's small mark, then the model and effort. */
export function ModelMark({ runs, dot = false }: { runs: RunsOn; dot?: boolean }) {
  return (
    <View
      accessible
      accessibilityLabel={runsOnText(runs)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}
    >
      {dot ? (
        <T size={font.caption} tone="text2">
          ·
        </T>
      ) : null}
      {runs.provider ? <ProviderIcon provider={runs.provider} size={12} /> : null}
      <T size={font.caption} tone="text2" numberOfLines={1}>
        {runs.words}
      </T>
    </View>
  )
}

/**
 * The mark at the end of a row's line, whole or not at all: it gives way before anything else on the line, and where it
 * doesn't fit it wraps under the one line this shows. The row's own label says it to a screen reader either way.
 */
export function ModelPart({ runs, dot = false }: { runs: RunsOn; dot?: boolean }) {
  const { textSize } = useTheme()
  const { fontScale } = useWindowDimensions()
  const height = Math.ceil(font.caption * 1.35 * TEXT_SCALE[textSize] * Math.max(1, fontScale))
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignContent: 'flex-start',
        // So much more than the words beside it, because even a fraction of a pixel off those would cut their end.
        flexShrink: 999_999,
        minWidth: 0,
        height,
        overflow: 'hidden',
      }}
    >
      <View style={{ width: 1, height }} />
      <View style={{ height, flexShrink: 0, justifyContent: 'center' }}>
        <ModelMark runs={runs} dot={dot} />
      </View>
    </View>
  )
}
