import { Pressable } from 'react-native'
import { useSay } from '../i18n'
import { TOUCH_TARGET, useTheme } from '../theme'
import { Disclosure } from './Motion'
import { tap } from './ui'

const GLYPH = 16
/** The height it takes: the line of words it stands under. */
const LINE = 18
/** How far a finger's room reaches past that line; below, no further than a bubble's own padding. */
const BELOW = 10
const ABOVE = TOUCH_TARGET - LINE - BELOW

/**
 * Opens and closes a folded message, reason or other text in place: a small chevron under it that turns up while open.
 * It says nothing on screen, so it is only for words that go on; where a control gives a number ("Show all 171 lines")
 * or stands under a list, that keeps its words. Its touch target is full size but takes no room of its own.
 */
export function ShowMore({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const say = useSay()
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={open ? say('Show less') : say('Show more')}
      accessibilityState={{ expanded: open }}
      onPress={() => {
        tap()
        onToggle()
      }}
      style={{
        alignSelf: 'flex-start',
        alignItems: 'center',
        width: TOUCH_TARGET,
        height: TOUCH_TARGET,
        paddingTop: ABOVE + (LINE - GLYPH) / 2,
        marginTop: -ABOVE,
        marginBottom: -BELOW,
        // The chevron starts where the words do.
        marginHorizontal: (GLYPH - TOUCH_TARGET) / 2,
      }}
    >
      <Disclosure open={open} flip size={GLYPH} color={c.text2} />
    </Pressable>
  )
}
