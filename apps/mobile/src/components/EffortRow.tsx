import { useRef } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import { effortName } from '@ramu/shared/providers/providers'
import { useSay } from '../i18n'
import { seekTarget } from '../runtime/mediaScrub'
import { TEXT_SCALE, TOUCH_TARGET, font, radius, space, useTheme } from '../theme'
import { T, tap } from './ui'

const TRACK = 20
const THUMB = 24
/** The slider's width beside its words, with 24pt from stop to stop on a model with six levels. */
const SLIDER_WIDTH = 144
/** Room for the longest words, "Effort Extra High · bawaan", at the usual text size. */
const WORDS_WIDTH = 170

/**
 * The chosen model's effort: the level's name and a slider with a stop for every level, all of them in sight. An empty
 * level is the choice to leave it to the provider, which comes first and is named Default. A ring marks the stop a model
 * starts at. With large text or on a narrow phone the slider takes a line of its own; which of the two never depends on
 * the level, so nothing moves under the finger.
 */
export function EffortRow({
  efforts,
  value,
  defaultEffort,
  onChange,
}: {
  efforts: readonly string[]
  value: string
  /** The level the model starts at, or empty for one that leaves it to its provider. */
  defaultEffort: string
  onChange: (effort: string) => void
}) {
  const { c, textSize } = useTheme()
  const say = useSay()
  const window = useWindowDimensions()
  const width = useRef(SLIDER_WIDTH)
  const index = efforts.indexOf(value)
  // Several touches can arrive before the next draw, and each stop is felt once.
  const at = useRef(index)
  at.current = index
  const choose = (next: number) => {
    const effort = efforts[next]
    if (effort === undefined || next === at.current) return
    at.current = next
    tap()
    onChange(effort)
  }
  const last = efforts.length - 1
  const follow = ({ x }: { x: number }) => choose(Math.round(seekTarget(x - THUMB / 2, width.current - THUMB, last)))
  // It takes the touch from its first point, so a drag that drifts down never becomes the sheet's own.
  const drag = Gesture.Pan().runOnJS(true).minDistance(0).maxPointers(1).onBegin(follow).onUpdate(follow)
  const name = value ? say(effortName(value)) : say('Default')
  const isDefault = value !== '' && value === defaultEffort
  const stacked =
    window.width - 2 * space.l - space.m - SLIDER_WIDTH < WORDS_WIDTH * window.fontScale * TEXT_SCALE[textSize]
  // Where the thumb starts at a stop, in the room it moves in: the slider less one thumb.
  const place = (stop: number) => `${(stop / last) * 100}%` as const
  const filled = value !== '' && index >= 0
  return (
    // A sheet is a window of its own, where a gesture needs its own root.
    <GestureHandlerRootView
      style={{
        flexDirection: stacked ? 'column' : 'row',
        alignItems: stacked ? 'stretch' : 'center',
        paddingHorizontal: space.l,
        columnGap: space.m,
      }}
    >
      {/* The slider reads out both the label and the level. */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s, ...(stacked ? {} : { flex: 1 }) }}
      >
        <T size={font.control} tone="text2">
          {say('Effort')}
        </T>
        <T size={font.control} numberOfLines={1} style={{ flexShrink: 1 }}>
          {name}
          {isDefault ? (
            <T size={font.control} tone="text2">
              {` · ${say('default')}`}
            </T>
          ) : null}
        </T>
      </View>
      <GestureDetector gesture={drag}>
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={say('Reasoning effort level')}
          accessibilityValue={{ text: isDefault ? `${name}, ${say('default')}` : name }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={({ nativeEvent }) =>
            choose(Math.max(0, index + (nativeEvent.actionName === 'increment' ? 1 : -1)))
          }
          onLayout={(event) => (width.current = event.nativeEvent.layout.width)}
          style={{ height: TOUCH_TARGET, justifyContent: 'center', ...(stacked ? {} : { width: SLIDER_WIDTH }) }}
        >
          <View
            style={{
              flexDirection: 'row',
              height: TRACK,
              borderRadius: radius.full,
              backgroundColor: c.line2,
              overflow: 'hidden',
            }}
          >
            {/* Both parts hold half a thumb and share the rest by the level, so the fill ends under the thumb's middle. */}
            <View
              style={{
                flexGrow: Math.max(0, index),
                flexBasis: THUMB / 2,
                backgroundColor: filled ? c.primary : 'transparent',
              }}
            />
            <View style={{ flexGrow: last - index, flexBasis: THUMB / 2 }} />
          </View>
          <View
            pointerEvents="none"
            style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: THUMB, justifyContent: 'center' }}
          >
            {efforts.map((effort, stop) => {
              const ring = effort === defaultEffort
              const size = ring ? 8 : 4
              const color = stop < index && filled ? c.primaryInk : c.text3
              return (
                <View
                  key={effort}
                  style={{
                    position: 'absolute',
                    start: place(stop),
                    marginStart: (THUMB - size) / 2,
                    width: size,
                    height: size,
                    borderRadius: radius.full,
                    opacity: 0.7,
                    ...(ring ? { borderWidth: 1.5, borderColor: color } : { backgroundColor: color }),
                  }}
                />
              )
            })}
            {index >= 0 ? (
              <View
                style={{
                  position: 'absolute',
                  start: place(index),
                  width: THUMB,
                  height: THUMB,
                  borderRadius: radius.full,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: c.line2,
                  backgroundColor: c.primaryInk,
                }}
              />
            ) : null}
          </View>
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  )
}
