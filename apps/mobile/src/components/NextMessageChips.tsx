import { View } from 'react-native'
import { Pressable } from 'react-native-gesture-handler'
import { CornerDownLeft, Sparkles } from 'lucide-react-native'
import { useSay } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Sheet, T, tap } from './ui'

/** How many characters fit across all the chips together. One no longer than its share keeps its own width. */
const LINE_CHARACTERS = 28

/**
 * Predicted next messages right above an empty message box, pressed with the system's own tap as Send is, drawn like
 * the box's other chips: the same height, fill, inset and spacing. They share one line, as on the desktop: a short one
 * keeps its own width, and a long one takes what is left and ends in "…". Tapping one puts it in the box to edit or send; touching and holding it shows it in full.
 */
export function NextMessageChips({
  messages,
  onUse,
  onPreview,
}: {
  messages: string[]
  onUse: (message: string) => void
  onPreview: (message: string) => void
}) {
  const { c } = useTheme()
  const say = useSay()
  return (
    <View
      accessibilityLabel={say('Suggested next messages')}
      style={{ flexDirection: 'row', gap: 6, paddingHorizontal: space.m, paddingTop: space.s }}
    >
      {messages.map((message) => (
        // The share of the line is the wrapper's: the gesture handler's Pressable does not shrink on its own.
        <View
          key={message}
          style={{ flexShrink: message.length <= LINE_CHARACTERS / messages.length ? 0 : 1, minWidth: 0 }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={message}
            accessibilityHint={say('Puts it in the message box. Touch and hold to read it in full.')}
            onPress={() => {
              tap()
              onUse(message)
            }}
            onLongPress={() => {
              tap()
              onPreview(message)
            }}
            delayLongPress={350}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 5,
              height: 26,
              paddingHorizontal: 10,
              borderRadius: radius.full,
              backgroundColor: c.fill,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <Sparkles size={12} color={c.accent} />
            <T
              size={font.caption + 1}
              weight="500"
              numberOfLines={1}
              ellipsizeMode="tail"
              style={{ flexShrink: 1, minWidth: 0 }}
            >
              {message}
            </T>
          </Pressable>
        </View>
      ))}
    </View>
  )
}

/**
 * A suggested message in full. The message box shows it rather than the suggestions, which go once one is used: the
 * sheet would go with them before it had closed.
 */
export function SuggestedMessageSheet({
  message,
  onClose,
  onUse,
}: {
  /** Closed while there is none. */
  message: string | undefined
  onClose: () => void
  onUse: (message: string) => void
}) {
  const say = useSay()
  return (
    <Sheet open={message !== undefined} onClose={onClose} title={say('Suggested message')}>
      <View style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
        <T selectable style={{ lineHeight: 22 }}>
          {message}
        </T>
      </View>
      <SheetGroup>
        <SheetOption
          icon={CornerDownLeft}
          title={say('Put in message box')}
          onPress={() => {
            onClose()
            if (message !== undefined) onUse(message)
          }}
        />
      </SheetGroup>
    </Sheet>
  )
}
