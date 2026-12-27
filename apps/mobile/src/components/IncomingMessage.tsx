import { useContext, useMemo, useState, type ReactNode } from 'react'
import { Pressable, useWindowDimensions, View } from 'react-native'
import { withoutSenderOpening } from '@ramu/shared/chat/eventMarks'
import { messagePreview } from '@ramu/shared/chat/messagePreview'
import { useSay } from '../i18n'
import { phoneProse } from '../runtime/prose'
import { markSource } from '../runtime/textMark'
import { font, radius, slopFor, space, TEXT_SCALE, useTheme } from '../theme'
import { Markdown } from './Markdown'
import { useRememberedOpen } from './openRows'
import { TextMarkContext } from './NativeMarkdown'
import { RowTime } from './TranscriptRow'
import { T, tap } from './ui'
import { useRowResize } from './useRowResize'

/** The lines a message shows before Show more. */
const LINES = 4

/**
 * What the agent was told by someone other than the person (another thread or project, a routine, a chat app, Ramu), as
 * on the desktop: the person's bubble in place, width and corners, but outlined and not filled, under a header that
 * always names who sent it. `follows` leaves that header to the message right above, from the same sender.
 */
export function IncomingMessage({
  label,
  icon,
  name,
  aside,
  steered = false,
  follows = false,
  at,
  text,
  read,
  status,
  onOpen,
  openHint,
}: {
  /** The sender in plain words, for a screen reader. */
  label: string
  icon: ReactNode
  /** Who sent it. */
  name: string
  /** The sending thread's repository, or the group a chat message was written in. */
  aside?: ReactNode
  /** It changed a turn that was already running. */
  steered?: boolean
  follows?: boolean
  at?: number
  text: string
  /** What the agent read, where `text` only says to the person what it was about. */
  read?: string
  /** Where the message stands while it waits, with its actions. */
  status?: ReactNode
  /** Opens whoever sent it. */
  onOpen?: () => void
  openHint?: string
}) {
  const say = useSay()
  const { c, textSize } = useTheme()
  const { fontScale } = useWindowDimensions()
  const marks = useContext(TextMarkContext)
  const words = withoutSenderOpening(text, name)
  const [asked, setAsked] = useRememberedOpen(at === undefined ? undefined : `message:${label}:${at}`)
  // Words a find or a quote led to show at once, or they would be highlighted out of sight.
  const reveal = useMemo(() => Boolean(marks?.length && markSource(words, marks) !== null), [marks, words])
  const open = asked || reveal
  const [height, setHeight] = useState(0)
  const limit = LINES * phoneProse('reply', TEXT_SCALE[textSize], font).lineHeight * Math.max(1, fontScale)
  // A line's rounding is no reason to offer more.
  const long = !!read || height > limit + 2
  useRowResize(`${open}:${long}`)
  // Past a few thousand points iOS leaves a text blank, so a closed one draws only its beginning.
  const shown = open ? words : (messagePreview(words) ?? words)
  const more = open ? say('Show less') : say('Show more')
  return (
    <View style={{ alignSelf: 'flex-end', maxWidth: '86%', alignItems: 'flex-end' }}>
      <View
        style={{
          borderWidth: 1,
          borderColor: c.line2,
          borderRadius: radius.m,
          borderBottomRightRadius: radius.xs,
          paddingHorizontal: space.m + 2,
          paddingVertical: space.s + 2,
          gap: space.xs,
          maxWidth: '100%',
        }}
      >
        {follows ? null : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <Pressable
              accessibilityRole={onOpen ? 'button' : 'text'}
              accessibilityLabel={label}
              accessibilityHint={onOpen ? openHint : undefined}
              disabled={!onOpen}
              hitSlop={slopFor(20)}
              onPress={() => {
                tap()
                onOpen?.()
              }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2, flexShrink: 1, minWidth: 0 }}
            >
              {icon}
              <T size={font.caption} weight="600" numberOfLines={1} style={{ flexShrink: 1 }}>
                {name}
              </T>
            </Pressable>
            {aside ? <View style={{ flexShrink: 4, minWidth: 0, overflow: 'hidden' }}>{aside}</View> : null}
            {steered ? (
              <T size={font.caption} tone="text2">
                {`· ${say('Steered')}`}
              </T>
            ) : null}
            {at === undefined ? null : (
              <View style={{ marginLeft: 'auto', paddingLeft: space.s }}>
                <RowTime at={at} />
              </View>
            )}
          </View>
        )}
        <View
          accessible={follows}
          accessibilityLabel={follows ? `${label}: ${words}` : undefined}
          style={open ? undefined : { maxHeight: limit, overflow: 'hidden' }}
        >
          <View
            onLayout={
              open
                ? undefined
                : (event) => {
                    setHeight(event.nativeEvent.layout.height)
                  }
            }
          >
            <Markdown text={shown} />
          </View>
        </View>
        {read && open ? <Markdown text={read} density="compact" muted /> : null}
        {long && !(reveal && !asked) ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            hitSlop={8}
            onPress={() => {
              tap()
              setAsked(!asked)
            }}
          >
            <T size={font.control} weight="500" style={{ color: c.accent }}>
              {more}
            </T>
          </Pressable>
        ) : null}
      </View>
      {status}
    </View>
  )
}
