import { Fragment, useState, type ReactNode } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { FITTING_GAP, fittingWords } from '../runtime/fittingWords'
import { font, useTheme } from '../theme'
import { BAR_TEXT_CAP } from './Screen'
import { T, type Tone } from './ui'

export interface FittingPart {
  /** The dot or icon that always shows, and how wide it is. */
  mark: ReactNode
  markWidth: number
  word: string
  tone?: Tone
  opacity?: number
  /** Who gets the room first, the lowest before the others. */
  rank: number
}

/** The widths of words already measured, so a header opened again has its words at once. */
const measured = new Map<string, number>()
const MOST = 200

/**
 * One line of marks with their words, as wide as the room it is given. A word that does not fit is left out, never cut
 * ("Nee…"), so its dot or icon stands for it; `label` says all of it to a screen reader.
 */
export function FittingLine({ parts, label }: { parts: readonly FittingPart[]; label: string }) {
  const { fontScale } = useWindowDimensions()
  const { textSize } = useTheme()
  const [room, setRoom] = useState<number | null>(null)
  const [, setCount] = useState(0)
  const keyOf = (word: string) => `${fontScale}:${textSize}:${word}`
  const widths = parts.map((part) => measured.get(keyOf(part.word)))
  const known = room !== null && widths.every((width) => width !== undefined)
  const shows = known
    ? fittingWords(
        parts.map((part, index) => ({ mark: part.markWidth, word: widths[index]!, rank: part.rank })),
        room,
      )
    : parts.map(() => false)
  return (
    <View
      accessible
      accessibilityLabel={label}
      onLayout={(event) => setRoom(event.nativeEvent.layout.width)}
      style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: FITTING_GAP, overflow: 'hidden' }}
    >
      {parts.map((part, index) => (
        <Fragment key={index}>
          {part.mark}
          {shows[index] ? (
            <T
              maxFontSizeMultiplier={BAR_TEXT_CAP}
              size={font.caption}
              tone={part.tone ?? 'text2'}
              numberOfLines={1}
              style={{ flexShrink: 0, opacity: part.opacity }}
            >
              {part.word}
            </T>
          ) : null}
        </Fragment>
      ))}
      {/* Laid out unseen and whole, once for each word and text size. */}
      {widths.every((width) => width !== undefined) ? null : (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ position: 'absolute', opacity: 0, width: 10_000, alignItems: 'flex-start' }}
        >
          {parts.map((part) => (
            <T
              key={keyOf(part.word)}
              maxFontSizeMultiplier={BAR_TEXT_CAP}
              size={font.caption}
              numberOfLines={1}
              onLayout={(event) => {
                if (measured.size >= MOST) measured.clear()
                measured.set(keyOf(part.word), event.nativeEvent.layout.width)
                setCount((count) => count + 1)
              }}
            >
              {part.word}
            </T>
          ))}
        </View>
      )}
    </View>
  )
}
