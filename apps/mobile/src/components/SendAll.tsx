import { useRef } from 'react'
import { Platform, View } from 'react-native'
import { MenuView } from '@react-native-menu/menu'
import type { SendAllChoice, SendAllKind } from '@ramu/shared/chat/queueActions'
import { ChevronDown } from '../icons'
import { useSay } from '../i18n'
import { space, useTheme } from '../theme'
import { Button, tap } from './ui'

/** What the menu's place takes, kept while there is no menu so the button never moves. */
const MENU = { width: 44, height: 36 }

/**
 * Sends every message waiting in this conversation, above their rows. What it does follows the turn (`sendAllChoice`),
 * so a press does what the label said when it began.
 */
export function SendAll({ choice, onSend }: { choice: SendAllChoice; onSend: (kind: SendAllKind) => void }) {
  const say = useSay()
  const { c } = useTheme()
  const pressed = useRef<SendAllKind | null>(null)
  const { more } = choice
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', minHeight: MENU.height }}>
      <Button
        kind="ghost"
        size="sm"
        title={say(choice.label)}
        accessibilityHint={say(choice.hint)}
        style={{ minHeight: MENU.height, paddingVertical: 0, paddingHorizontal: space.s }}
        onPressIn={() => {
          pressed.current = choice.kind
        }}
        onPress={() => {
          const kind = pressed.current ?? choice.kind
          pressed.current = null
          onSend(kind)
        }}
      />
      {more ? (
        <MenuView
          actions={[
            { id: more.kind, title: say(more.label), ...(Platform.OS === 'ios' ? { image: 'paperplane' } : {}) },
          ]}
          onPressAction={() => {
            tap()
            onSend(more.kind)
          }}
        >
          <View
            accessible
            accessibilityRole="button"
            accessibilityLabel={say('More ways to send')}
            style={{ ...MENU, alignItems: 'center', justifyContent: 'center' }}
          >
            <ChevronDown size={16} color={c.text2} />
          </View>
        </MenuView>
      ) : (
        <View style={{ width: MENU.width }} />
      )}
    </View>
  )
}
