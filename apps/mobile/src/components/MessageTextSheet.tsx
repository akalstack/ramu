import { useMemo } from 'react'
import { View } from 'react-native'
import { Copy } from '../icons'
import { useSay } from '../i18n'
import { copyText } from '../runtime/feedback'
import { messageText } from '../runtime/messageText'
import { font, space, TEXT_SCALE, useTheme } from '../theme'
import { SelectableText } from './SelectableText'
import { Button, Sheet, SheetScrollView } from './ui'

/** A whole message as one plain text, so a selection can run across its paragraphs, tables and code. */
export function MessageTextSheet({ text, onClose }: { text: string | null; onClose: () => void }) {
  const { c, textSize } = useTheme()
  const say = useSay()
  const plain = useMemo(() => (text === null ? '' : messageText(text)), [text])
  const size = font.body * TEXT_SCALE[textSize]
  return (
    <Sheet open={text !== null} onClose={onClose} title={say('Select text')}>
      <SheetScrollView contentContainerStyle={{ paddingHorizontal: space.l }}>
        <SelectableText style={{ color: c.text, fontSize: size, lineHeight: Math.round(size * 1.45) }}>
          {plain}
        </SelectableText>
      </SheetScrollView>
      <View style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
        <Button kind="secondary" icon={Copy} title={say('Copy all')} onPress={() => void copyText(plain)} />
      </View>
    </Sheet>
  )
}
