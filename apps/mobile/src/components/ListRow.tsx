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
 *     end="Studio"              // optional quiet word ending the second line, under the meta: the row's host
 *     onPress={open}
 *   />
 *
 * A 68pt row (scaled with the in-app text size, and the OS text size up to 1.3) that never grows: the title is 15pt and the reason 13pt, each one
 * line with an ellipsis, and the meta sits right-aligned in tabular numbers. A state change swaps the badge in place,
 * so the row never moves.
 */
import { FONT_WEIGHTS, ROW_HEIGHT, type StatusKind, ROW_LINE_GAP } from '@ramu/shared/tokens'
import { useState, type ReactNode } from 'react'
import { Pressable, View, type PressableProps } from 'react-native'
import { ChevronRight, type LucideIcon } from '../icons'
import { ROW_FONT_LIMIT, font, radius, space, useRowHeight, useTheme } from '../theme'
import { StatusGlyph } from './StatusGlyph'
import { T, type Tone } from './ui'

const AVATAR = 36

export function ListRow({
  lead,
  badge,
  title,
  titleTone,
  word,
  wordTone,
  reason,
  detailRow,
  mark,
  meta,
  end,
  selected,
  onPress,
  ...rest
}: Omit<PressableProps, 'children' | 'style'> & {
  lead: ReactNode
  badge?: StatusKind
  title: string
  /** Optional tone for the title, such as dimming draft pull requests as on the desktop. */
  titleTone?: Tone
  word?: string
  wordTone?: Tone
  /** The quiet rest of the second line; parts of it may carry their own tone (a diff's added and removed lines). */
  reason?: ReactNode
  /** Custom second-line row when inline icons sit beside text without nesting views inside `<Text>`. */
  detailRow?: ReactNode
  /** How a thread's row stands, before its meta: its lead says only which thread it is. */
  mark?: ReactNode
  meta?: ReactNode
  /** A quiet word or compact trailing element that ends the second line under the meta and is never cut. */
  end?: ReactNode
  /** The row open beside the list on a wide window. */
  selected?: boolean
}) {
  const { c } = useTheme()
  const height = useRowHeight(ROW_HEIGHT.phone)
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      {...rest}
      onPress={onPress}
      style={({ pressed }) => ({
        height,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.m,
        paddingHorizontal: space.l,
        backgroundColor: pressed && onPress ? c.pressed : selected ? c.accentSoft : 'transparent',
      })}
    >
      <View
        style={{
          width: AVATAR,
          height: AVATAR,
          borderRadius: radius.m,
          backgroundColor: c.raised2,
          borderWidth: 1,
          borderColor: c.line,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {typeof lead === 'string' ? (
          <T maxFontSizeMultiplier={ROW_FONT_LIMIT} size={18}>
            {lead}
          </T>
        ) : (
          lead
        )}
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
      <View style={{ flex: 1, minWidth: 0, gap: ROW_LINE_GAP }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <T
            maxFontSizeMultiplier={ROW_FONT_LIMIT}
            size={font.rowTitle}
            weight={FONT_WEIGHTS.medium}
            tone={titleTone}
            numberOfLines={1}
            style={{ flex: 1, minWidth: 0 }}
          >
            {title}
          </T>
          {mark}
          {typeof meta === 'string' ? (
            <T
              maxFontSizeMultiplier={ROW_FONT_LIMIT}
              size={font.control}
              tone="text3"
              numberOfLines={1}
              style={{ fontVariant: ['tabular-nums'] }}
            >
              {meta}
            </T>
          ) : (
            meta
          )}
        </View>
        {/* Always drawn, so a row keeps its height while its state is loading or says nothing. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          {detailRow ? (
            detailRow
          ) : (
            <T
              maxFontSizeMultiplier={ROW_FONT_LIMIT}
              size={font.rowSecondary}
              tone="text2"
              numberOfLines={1}
              style={{ flex: 1, minWidth: 0 }}
            >
              {word ? (
                <T
                  maxFontSizeMultiplier={ROW_FONT_LIMIT}
                  size={font.rowSecondary}
                  tone={wordTone ?? 'text2'}
                >{`${word}${reason ? ' ' : ''}`}</T>
              ) : null}
              {reason ?? ''}
            </T>
          )}
          {typeof end === 'string' ? (
            <T
              maxFontSizeMultiplier={ROW_FONT_LIMIT}
              size={font.control}
              tone="text3"
              numberOfLines={1}
              style={{ flexShrink: 0, maxWidth: '40%' }}
            >
              {end}
            </T>
          ) : (
            end
          )}
        </View>
      </View>
    </Pressable>
  )
}

const TILE = 32

/**
 * A row of an `InsetGroup` (phone-lists.css): a 32pt icon tile, the title with an optional tag after it, a quiet
 * second line only where there is something to say, then what sits at its end and a chevron when it opens a page.
 * 60pt tall (scaled with the in-app text size) like every phone row. `action` is a sibling of the row's press, as a
 * row's own fix must be.
 */
export function GroupRow({
  icon: Icon,
  leading,
  tone,
  title,
  tag,
  detail,
  detailLines = 1,
  meta,
  action,
  onPress,
  ...rest
}: Omit<PressableProps, 'children' | 'style'> & {
  icon?: LucideIcon
  /** Drawn in the icon tile's place, at its size, with no fill of its own: a thread's repository icon. */
  leading?: ReactNode
  /** `need` tints the tile amber, for what waits on the person. */
  tone?: 'need'
  title: ReactNode
  tag?: ReactNode
  detail?: ReactNode
  detailLines?: number
  /** Non-interactive things at the row's end, before the chevron: a count. */
  meta?: ReactNode
  action?: ReactNode
}) {
  const { c } = useTheme()
  const [pressed, setPressed] = useState(false)
  const height = useRowHeight(ROW_HEIGHT.phone)
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: height,
        // The fill covers the row's own button too; a press on that button fills only the button.
        backgroundColor: pressed && onPress ? c.pressed : 'transparent',
      }}
    >
      <Pressable
        accessibilityRole={onPress ? 'button' : undefined}
        {...rest}
        onPress={onPress}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        style={{
          flex: 1,
          minHeight: height,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.m,
          // Room above and below text of several lines; one or two lines still fit the row's own height.
          paddingVertical: 10,
          paddingLeft: 14,
          paddingRight: action ? space.s : 14,
        }}
      >
        <View
          style={{
            width: TILE,
            height: TILE,
            borderRadius: radius.s,
            backgroundColor: Icon ? c.hover : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {Icon ? <Icon size={18} color={tone === 'need' ? c.need : c.text2} strokeWidth={1.7} /> : leading}
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: ROW_LINE_GAP }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <T
              maxFontSizeMultiplier={ROW_FONT_LIMIT}
              size={font.rowTitle}
              weight={FONT_WEIGHTS.medium}
              numberOfLines={1}
              style={{ flexShrink: 1 }}
            >
              {title}
            </T>
            {tag}
          </View>
          {detail ? (
            <T maxFontSizeMultiplier={ROW_FONT_LIMIT} size={font.rowSecondary} tone="text2" numberOfLines={detailLines}>
              {detail}
            </T>
          ) : null}
        </View>
        {meta}
        {onPress && !action ? <ChevronRight size={16} color={c.text3} /> : null}
      </Pressable>
      {action ? <View style={{ paddingRight: 14 }}>{action}</View> : null}
    </View>
  )
}
