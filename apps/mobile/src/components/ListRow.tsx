/**
 * ListRow: the phone's one list row, the same grammar as the desktop's `Row`.
 *
 *   <ListRow
 *     lead="🧭"                 // emoji avatar, or a line icon element
 *     badge="needs-you"         // optional StatusGlyph on the avatar's corner
 *     title="Orchestration and autonomy"
 *     word="Approval"           // the state word, coloured by wordTone, before the reason
 *     wordTone="need"
 *     reason="Allow command?"
 *     meta="now"
 *     onPress={open}
 *   />
 *
 * A 60pt row (scaled with the in-app text size) that never grows: the title is 15.5pt and the reason 13.5pt, each one
 * line with an ellipsis, and the meta sits right-aligned in tabular numbers. A state change swaps the badge in place,
 * so the row never moves.
 */
import { FONT_WEIGHTS, ROW_HEIGHT, type StatusKind } from '@ramu/shared/tokens'
import type { ReactNode } from 'react'
import { Pressable, View, type PressableProps } from 'react-native'
import { TEXT_SCALE, font, radius, space, useTheme } from '../theme'
import { StatusGlyph } from './StatusGlyph'
import { T, type Tone } from './ui'

const AVATAR = 36

export function ListRow({
  lead,
  badge,
  title,
  word,
  wordTone,
  reason,
  meta,
  onPress,
  ...rest
}: Omit<PressableProps, 'children' | 'style'> & {
  lead: ReactNode
  badge?: StatusKind
  title: string
  word?: string
  wordTone?: Tone
  reason?: string
  meta?: ReactNode
}) {
  const { c, textSize } = useTheme()
  const scale = TEXT_SCALE[textSize]
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      {...rest}
      onPress={onPress}
      style={({ pressed }) => ({
        height: ROW_HEIGHT.phone * scale,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.m,
        paddingHorizontal: space.l,
        backgroundColor: pressed && onPress ? c.pressed : 'transparent',
      })}
    >
      <View
        style={{
          width: AVATAR,
          height: AVATAR,
          borderRadius: radius.row + 2,
          backgroundColor: c.raised2,
          borderWidth: 1,
          borderColor: c.line,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {typeof lead === 'string' ? <T size={18}>{lead}</T> : lead}
        {badge ? (
          <View
            style={{
              position: 'absolute',
              right: -4,
              bottom: -4,
              borderRadius: radius.full,
              borderWidth: 2,
              // The list's own background, so the badge reads as cut out of the avatar's corner.
              borderColor: c.page,
              backgroundColor: c.page,
            }}
          >
            <StatusGlyph status={badge} size={14} />
          </View>
        ) : null}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <T size={font.rowTitle} weight={FONT_WEIGHTS.medium} numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
            {title}
          </T>
          {typeof meta === 'string' ? (
            <T size={font.control} tone="text3" numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
              {meta}
            </T>
          ) : (
            meta
          )}
        </View>
        {/* Always drawn, so a row keeps its height while its state is loading or says nothing. */}
        <T size={font.rowSecondary} tone="text2" numberOfLines={1}>
          {word ? <T size={font.rowSecondary} tone={wordTone ?? 'text2'}>{`${word}${reason ? ' ' : ''}`}</T> : null}
          {reason ?? ''}
        </T>
      </View>
    </Pressable>
  )
}
