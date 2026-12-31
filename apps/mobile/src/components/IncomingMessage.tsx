import { useContext, useMemo, useState, type ReactNode } from 'react'
import { Pressable, useWindowDimensions, View } from 'react-native'
import { withoutSenderOpening } from '@ramu/shared/chat/eventMarks'
import { messagePreview } from '@ramu/shared/chat/messagePreview'
import { useSay } from '../i18n'
import { quoteLink, shortQuote } from '../runtime/nativeMarkdownSource'
import { phoneProse } from '../runtime/prose'
import { foldsText } from '../runtime/textClamp'
import { markSource } from '../runtime/textMark'
import { font, radius, slopFor, space, TEXT_SCALE, useTheme } from '../theme'
import { Markdown, ReferenceBadge, ReferenceContext } from './Markdown'
import { useRememberedOpen } from './openRows'
import { ShowMore } from './ShowMore'
import { clearOf, gradientStyle } from './OverflowRow'
import { TextMarkContext, nativeMarkdown } from './NativeMarkdown'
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
  quote,
  onOpenQuote,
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
  /** The message it answers, drawn as a chip before its words. */
  quote?: string | null
  /** Opens that message in full. */
  onOpenQuote?: () => void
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
  const said = withoutSenderOpening(text, name)
  // The words after it sit beside it, as in the person's own bubble.
  const words = quote && nativeMarkdown ? `${quoteLink(quote, 0)} ${said}` : said
  const actions = useContext(ReferenceContext)
  const quoteActions = useMemo(() => ({ ...actions, openQuote: () => onOpenQuote?.() }), [actions, onOpenQuote])
  const [asked, setAsked] = useRememberedOpen(at === undefined ? undefined : `message:${label}:${at}`)
  // Words a find or a quote led to show at once, or they would be highlighted out of sight.
  const reveal = useMemo(() => Boolean(marks?.length && markSource(words, marks) !== null), [marks, words])
  const open = asked || reveal
  const [height, setHeight] = useState<number | null>(null)
  const line = phoneProse('reply', TEXT_SCALE[textSize], font).lineHeight * Math.max(1, fontScale)
  const preview = useMemo(() => messagePreview(words), [words])
  const folds = preview !== null || foldsText(words, height, LINES, line)
  const long = !!read || folds
  const folded = folds && !open
  useRowResize(`${open}:${long}:${folds}`, open, 'foot')
  // Past a few thousand points iOS leaves a text blank, so a closed one draws only its beginning.
  const shown = open ? words : (preview ?? words)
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
          accessible={follows && !quote}
          accessibilityLabel={follows ? `${label}: ${said}` : undefined}
          // Both clip; with `hidden` iOS would also hold the words' own measured height to the limit, so a long message
          // never looked long.
          style={folded ? { maxHeight: LINES * line, overflow: 'scroll' } : undefined}
        >
          <View onLayout={(event) => setHeight(event.nativeEvent.layout.height)}>
            {quote ? (
              <ReferenceContext.Provider value={quoteActions}>
                {nativeMarkdown ? null : (
                  <ReferenceBadge
                    chip={{ kind: 'quote', label: shortQuote(quote), title: `${say('Quote')}: ${quote}` }}
                    onPress={() => onOpenQuote?.()}
                  />
                )}
                <Markdown text={shown} />
              </ReferenceContext.Provider>
            ) : (
              <Markdown text={shown} />
            )}
          </View>
          {folded ? (
            <View
              pointerEvents="none"
              style={[
                { position: 'absolute', left: 0, right: 0, bottom: 0, height: line * 1.2 },
                gradientStyle(`linear-gradient(to bottom, ${clearOf(c.window)}, ${c.window})`),
              ]}
            />
          ) : null}
        </View>
        {read && open ? <Markdown text={read} density="compact" muted /> : null}
        {long && !(reveal && !asked) ? <ShowMore open={open} onToggle={() => setAsked(!asked)} /> : null}
      </View>
      {status}
    </View>
  )
}
