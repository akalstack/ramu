import { useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'
import { overviewMarks, overviewThumb, type DiffChange } from '@ramu/shared/review/diffOverview'
import { tappedChange, type DiffRows } from '../runtime/diffStrip'
import { radius, useTheme } from '../theme'
import { useSay } from '../i18n'

/** Wide enough for a thumb; the track drawn inside it is narrow, like a scroll bar. */
const STRIP_WIDTH = 24
const TRACK_WIDTH = 6
/** How far from a thin mark a tap still lands on it. */
const SLOP = 10

/**
 * A narrow strip beside a diff showing where in the file its changes are and which part is on screen. Tapping a mark
 * goes to its change, tapping the empty track scrolls there; with a screen reader it steps through the changes.
 */
export function DiffOverviewStrip({
  changes,
  rowCount,
  rows,
  offset,
  viewport,
  onJump,
  onScrollTo,
  onStep,
}: {
  changes: readonly DiffChange[]
  rowCount: number
  rows: DiffRows
  /** The scroll view's offset and visible height. */
  offset: number
  viewport: number
  onJump: (index: number) => void
  /** Scrolls to show the given fraction of the rows in the middle of the view. */
  onScrollTo: (fraction: number) => void
  onStep: (direction: 'next' | 'previous') => void
}) {
  const { c } = useTheme()
  const say = useSay()
  const [height, setHeight] = useState(0)
  const marks = useMemo(() => overviewMarks(changes, rowCount, height, { minPx: 3 }), [changes, rowCount, height])
  const thumb = overviewThumb(offset - rows.top, viewport, rowCount * rows.rowHeight)
  const tone = { add: c.ok, remove: c.bad, modify: c.need }
  const bar = (top: number, bottom: number) => ({
    position: 'absolute' as const,
    top: top * height,
    height: Math.max(0, (bottom - top) * height),
    width: TRACK_WIDTH,
    borderRadius: radius.xs,
  })
  return (
    <Pressable
      accessibilityRole="adjustable"
      accessibilityLabel={say('Changes in this file')}
      accessibilityValue={{ text: say('{count} changes', { count: changes.length }) }}
      accessibilityHint={say('Tap a mark to go to that change')}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => onStep(event.nativeEvent.actionName === 'increment' ? 'next' : 'previous')}
      onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
      onPress={(event) => {
        if (!height) return
        const y = event.nativeEvent.locationY
        const index = tappedChange(marks, y, height, SLOP)
        if (index >= 0) onJump(index)
        else onScrollTo(y / height)
      }}
      style={{ width: STRIP_WIDTH, alignSelf: 'stretch' }}
    >
      {/* Drawn without touches of its own, so a tap's position is always measured against the whole strip. */}
      <View pointerEvents="none" style={{ flex: 1, alignItems: 'center' }}>
        <View style={{ ...bar(0, 1), backgroundColor: c.fill }} />
        <View style={{ ...bar(thumb.top, thumb.bottom), backgroundColor: c.selected }} />
        {marks.map((mark) => (
          <View key={mark.changes[0]} style={{ ...bar(mark.top, mark.bottom), backgroundColor: tone[mark.tone] }} />
        ))}
      </View>
    </Pressable>
  )
}
