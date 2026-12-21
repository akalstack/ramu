import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { ROW_FONT_LIMIT, font, radius, space, useTheme } from '../theme'
import { trayChip } from '@ramu/shared/chat/trayChip'
import { badgeText } from '@ramu/shared/countBadges'
import { useSay } from '../i18n'
import type { ChipPlace } from '../runtime/chipRow'
import { StatusGlyph } from './StatusGlyph'
import { T, type Icon } from './ui'

/** The composer's chips: 28pt drawn, as phone-2-thread.html's. */
const CHIP_HEIGHT = 28

export interface ActivityPillProps {
  icon: Icon
  /** Drawn in the icon's place, such as the goal's status glyph. */
  lead?: ReactNode
  label: string
  /** How many it holds, after the name as "Name · 3"; left out while it is live or needs the person. */
  count?: number
  state?: 'live' | 'needs-you'
  accessibilityLabel?: string
  /** `attention` while the thread waits on something outside it (a recording, a limit); `off` while the host is unreachable. */
  tone?: 'quiet' | 'attention' | 'off'
  /** The thread's main activity right now. */
  emphasis?: boolean
  onPress?(): void
  /** A second action inside the pill, such as Stop; replaces the chevron. */
  trailing?: ReactNode
  /** A tool shortcut whose icon says enough; it keeps this shape so the row never jumps. Status pills keep words. */
  iconOnly?: boolean
}

/** A chip as the row above the composer takes it: in its place there, or as a row behind "N more" (see `chipRow`). */
export interface RowChip extends ActivityPillProps {
  key: string
  place: ChipPlace
  /** It waits on the person, so it never goes behind "N more". */
  needsYou?: boolean
  /** One line under its name behind "N more", where there is room to say what is in it. */
  detail?: string | null
}

/**
 * One chip in the row above the composer: computer, browser, terminal, the goal and every activity look and behave
 * alike, as the desktop's tray chips: 28pt pills with a quiet fill and no edge (a phone has no hover to show they can be
 * pressed, and an edge on each chip read heavier than the box under them), caption words and a 44pt target. The label
 * is the thing's fixed name and a tap opens the detail. Beside the name it follows the desktop's one rule
 * (`trayChip`): the amber badge alone, the green dot alone, or its count ("Running · 3"); the sheet it opens names the
 * thing without the count.
 */
export function ActivityPill({
  icon: I,
  lead,
  label,
  count,
  state,
  accessibilityLabel,
  tone = 'quiet',
  emphasis = false,
  onPress,
  trailing,
  iconOnly = false,
}: ActivityPillProps) {
  const { c } = useTheme()
  const say = useSay()
  const mark = trayChip({ count, live: state === 'live', needsYou: state === 'needs-you' })
  const shown = mark.count === null ? label : `${label} · ${mark.count}`
  const color = tone === 'attention' ? c.need : tone === 'off' ? c.text2 : c.text2
  return (
    // One pressable for the whole pill, trailing Stop included, so a press lights the chip edge to edge; Stop is its own
    // pressable inside and takes its own taps.
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${accessibilityLabel ?? shown}${mark.mark === 'needs-you' ? `, ${say('Needs you')}` : ''}`}
      disabled={!onPress}
      // 28pt drawn, 44pt to touch.
      hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        flexShrink: 0,
        gap: 6,
        height: CHIP_HEIGHT,
        minWidth: CHIP_HEIGHT,
        justifyContent: 'center',
        paddingLeft: iconOnly ? 7 : space.s + 2,
        paddingRight: trailing ? 0 : iconOnly ? 7 : space.s + 2,
        borderRadius: radius.full,
        backgroundColor: pressed && onPress ? c.pressed : c.fill,
        overflow: 'hidden',
      })}
    >
      {lead ?? <I size={13} color={color} />}
      {iconOnly ? null : (
        <T
          maxFontSizeMultiplier={ROW_FONT_LIMIT}
          size={font.caption}
          weight={emphasis ? '600' : '500'}
          tone={tone === 'off' ? 'text2' : 'text'}
          numberOfLines={1}
          style={{ maxWidth: 180, flexShrink: 1 }}
        >
          {label}
        </T>
      )}
      {/* Its own text, so a long translated name shortens without cutting the count off. */}
      {iconOnly || mark.count === null ? null : (
        <T
          maxFontSizeMultiplier={ROW_FONT_LIMIT}
          size={font.caption}
          weight={emphasis ? '600' : '500'}
          tone="text2"
          style={{ flexShrink: 0, marginLeft: -2, fontVariant: ['tabular-nums'] }}
        >
          {`· ${badgeText(mark.count)}`}
        </T>
      )}
      {mark.mark === 'needs-you' ? (
        <StatusGlyph status="needs-you" size={12} label={null} />
      ) : mark.mark === 'live' ? (
        // Still, as the desktop's: a chip that moves beside the message box pulls the eye from the conversation.
        <View
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.ok }}
        />
      ) : null}
      {trailing}
    </Pressable>
  )
}
