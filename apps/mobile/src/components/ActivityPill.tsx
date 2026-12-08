import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { ROW_FONT_LIMIT, font, radius, space, useTheme } from '../theme'
import { T, type Icon } from './ui'

/** The composer's chips: 28pt drawn, as phone-2-thread.html's. */
const CHIP_HEIGHT = 28

/**
 * One chip in the row above the composer: computer, browser, terminal, the goal and every activity look and behave
 * alike, as the desktop's tray chips: 28pt pills with a quiet fill and no edge (a phone has no hover to show they can be
 * pressed, and an edge on each chip read heavier than the box under them), caption words and a 44pt target. The icon
 * carries the state (`attention` for something the person or the agent is doing right now), the label stays short, and
 * a tap opens the detail.
 */
export function ActivityPill({
  icon: I,
  lead,
  label,
  accessibilityLabel,
  tone = 'quiet',
  emphasis = false,
  onPress,
  trailing,
  iconOnly = false,
}: {
  icon: Icon
  /** Drawn in the icon's place, such as the goal's status glyph. */
  lead?: ReactNode
  label: string
  accessibilityLabel?: string
  /** `attention` while the agent acts or the person must answer; `off` while the host is unreachable. */
  tone?: 'quiet' | 'attention' | 'off'
  /** The thread's main activity right now. */
  emphasis?: boolean
  onPress?(): void
  /** A second action inside the pill, such as Stop; replaces the chevron. */
  trailing?: ReactNode
  /** A tool shortcut whose icon says enough; it keeps this shape so the row never jumps. Status pills keep words. */
  iconOnly?: boolean
}) {
  const { c } = useTheme()
  const color = tone === 'attention' ? c.need : tone === 'off' ? c.text2 : c.text2
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        flexShrink: 0,
        height: CHIP_HEIGHT,
        borderRadius: radius.chip,
        backgroundColor: c.fill,
        overflow: 'hidden',
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        disabled={!onPress}
        // 28pt drawn, 44pt to touch.
        hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
        onPress={onPress}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          height: CHIP_HEIGHT,
          minWidth: CHIP_HEIGHT,
          justifyContent: 'center',
          paddingLeft: iconOnly ? 7 : space.s + 2,
          paddingRight: trailing ? 0 : iconOnly ? 7 : space.s + 2,
          backgroundColor: pressed ? c.pressed : 'transparent',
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
            style={{ maxWidth: 180 }}
          >
            {label}
          </T>
        )}
      </Pressable>
      {trailing}
    </View>
  )
}
