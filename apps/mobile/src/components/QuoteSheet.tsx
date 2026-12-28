import { View } from 'react-native'
import { Search, X } from '../icons'
import { useSay } from '../i18n'
import { TEXT_SCALE, font, space, useTheme } from '../theme'
import { SheetGroup, SheetOption } from './SheetOptions'
import { SelectableText } from './SelectableText'
import { Sheet } from './ui'

/** A quote in full, from the message box or a sent message, with the way back to where it was said. */
export function QuoteSheet({
  quote,
  onClose,
  onFind,
  onRemove,
}: {
  /** Closed while there is none. */
  quote: string | undefined
  onClose: () => void
  /** Absent where there is no conversation to look in. */
  onFind?: (quote: string) => void
  onRemove?: () => void
}) {
  const { c, textSize } = useTheme()
  const scale = TEXT_SCALE[textSize]
  const say = useSay()
  return (
    <Sheet open={quote !== undefined} onClose={onClose} title={say('Quote')}>
      {quote !== undefined ? (
        <View style={{ paddingHorizontal: space.l, paddingTop: space.s, gap: space.m }}>
          <View style={{ borderLeftWidth: 2, borderLeftColor: c.line2, paddingLeft: space.m }}>
            <SelectableText style={{ color: c.text2, fontSize: font.body * scale, lineHeight: Math.round(21 * scale) }}>
              {quote}
            </SelectableText>
          </View>
        </View>
      ) : null}
      {onFind || onRemove ? (
        <SheetGroup>
          {onFind ? (
            <SheetOption
              icon={Search}
              title={say('Show in conversation')}
              onPress={() => {
                onClose()
                if (quote !== undefined) onFind(quote)
              }}
            />
          ) : null}
          {onRemove ? (
            <SheetOption
              icon={X}
              title={say('Remove')}
              onPress={() => {
                onRemove()
                onClose()
              }}
            />
          ) : null}
        </SheetGroup>
      ) : null}
    </Sheet>
  )
}
