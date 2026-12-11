import { useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import type { ReportTone } from '@ramu/shared/chat/threadReport'
import { ago, useSay } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
import { Disclosure } from './Motion'
import { Card, T, tap, paletteTone, type Tone } from './ui'
import { canMask, gradientStyle, MaskedView } from './OverflowRow'

/**
 * The phone's one card for every block in a transcript that is not a message, as on the desktop: the filled card
 * surface, a header with a 16pt mark, its title and the time, the card's lines, then its actions at the foot with Show
 * more at the end. Thread cards, reports, messages from elsewhere and started threads all use it.
 */
export function TranscriptCard({
  label,
  children,
  style,
}: {
  label?: string
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  return (
    <View accessibilityLabel={label} style={[{ marginVertical: space.s }, style]}>
      <Card style={{ paddingBottom: space.xs }}>{children}</Card>
    </View>
  )
}

/**
 * A card's header: the mark (an icon, or the status glyph the thread list draws), the title, the time at the far end,
 * and on a second line its meta (project, branch, host), since a phone's width holds only the title. Pressing it opens
 * what it names, where it names something.
 */
export function CardHeader({
  icon,
  title,
  meta,
  at,
  trailing,
  onPress,
  hint,
}: {
  icon: ReactNode
  title: ReactNode
  meta?: ReactNode
  at?: number
  trailing?: ReactNode
  onPress?: () => void
  hint?: string
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityHint={hint}
      style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.s, padding: space.m, paddingBottom: space.s }}
    >
      <View style={{ width: 16, height: 20, alignItems: 'center', justifyContent: 'center' }}>{icon}</View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.s }}>
          <T size={font.control} weight="600" numberOfLines={2} style={{ flexShrink: 1 }}>
            {title}
          </T>
          <View style={{ flex: 1 }} />
          {/* The state and time keep one line each; the title is what wraps. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, flexShrink: 0, marginTop: 2 }}>
            {trailing}
            {at !== undefined ? (
              <T
                size={font.caption}
                tone="text2"
                accessibilityLabel={new Date(at).toLocaleString()}
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {ago(at)}
              </T>
            ) : null}
          </View>
        </View>
        {meta ? (
          <T size={font.caption} tone="text2" numberOfLines={1}>
            {meta}
          </T>
        ) : null}
      </View>
    </Pressable>
  )
}

/** The card's lines, indented to the title so each mark sits in the header mark's column. */
export function CardBody({ children }: { children: ReactNode }) {
  return <View style={{ paddingHorizontal: space.m, paddingBottom: space.s, gap: space.xs }}>{children}</View>
}

/** A report's tone as the phone's colour roles. */
export const cardTone = (tone: ReportTone): Tone => paletteTone(tone === 'good' ? 'ok' : tone)

/** One fact on a card: a 13pt mark in the header mark's column, then the words in caption size. */
export function CardLine({ icon, tone = 'text2', children }: { icon?: ReactNode; tone?: Tone; children: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 20 }}>
      <View style={{ width: 16, alignItems: 'center' }}>{icon}</View>
      <T size={font.caption} tone={tone} numberOfLines={2} style={{ flex: 1, minWidth: 0 }}>
        {children}
      </T>
    </View>
  )
}

/** How far the fade at a folded card's foot reaches into its words. */
const FOLD_FADE = 40

/**
 * Words that fold to a few lines until the card's Show more opens them. The fold fades out at its foot, so a line
 * it reaches through reads as more to come rather than as words cut in half.
 */
export function CardFold({ folded, children }: { folded: boolean; children: ReactNode }) {
  if (!folded) return <View>{children}</View>
  const clipped = <View style={{ maxHeight: 96, overflow: 'hidden' }}>{children}</View>
  if (!canMask) return clipped
  return (
    <MaskedView
      maskElement={
        <View style={{ flex: 1 }}>
          <View style={{ flex: 1, backgroundColor: 'black' }} />
          <View style={[{ height: FOLD_FADE }, gradientStyle('linear-gradient(to bottom, black, transparent)')]} />
        </View>
      }
    >
      {clipped}
    </MaskedView>
  )
}

/** One action in a card's action row, 44pt tall for a finger; the first one is the next step. */
export function CardAction({
  label,
  onPress,
  tone = 'text2',
  busy = false,
}: {
  label: string
  onPress: () => void
  tone?: Tone
  busy?: boolean
}) {
  return (
    <Pressable
      onPress={() => {
        tap()
        onPress()
      }}
      disabled={busy}
      accessibilityRole="button"
      style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: space.s, opacity: busy ? 0.5 : 1 }}
    >
      <T size={font.control} weight={tone === 'text2' ? '500' : '600'} tone={tone}>
        {label}
      </T>
    </Pressable>
  )
}

/** The card's action row at its foot: the actions in order, then Show more at the far end. */
export function CardActions({
  children,
  more,
}: {
  children?: ReactNode
  more?: { open: boolean; onToggle: () => void; label?: string }
}) {
  const say = useSay()
  const { c } = useTheme()
  if (!children && !more) return null
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', paddingHorizontal: space.xs }}>
      {children}
      {more ? (
        <Pressable
          onPress={() => {
            tap()
            more.onToggle()
          }}
          accessibilityRole="button"
          accessibilityState={{ expanded: more.open }}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            minHeight: 44,
            paddingHorizontal: space.s,
            marginLeft: 'auto',
          }}
        >
          <T size={font.caption} tone="text2">
            {more.open ? say('Show less') : (more.label ?? say('Show more'))}
          </T>
          <Disclosure open={more.open} size={12} color={c.text2} flip />
        </Pressable>
      ) : null}
    </View>
  )
}

/** Words longer than this, or on more lines, fold to a few lines with Show more. */
export const isLongMessage = (text: string) => text.length > 600 || text.split('\n').length > 10

/**
 * User input the person did not type (another thread, a chat app, a routine, Ramu itself), as on the desktop: full
 * width on a quiet surface with a hairline border, under a sender line with its mark and name, so it never reads as
 * the person's own bubble. `lead` stays shown; `body` folds when `more` is `long`, or waits for Show more when `hidden`.
 */
export function IncomingCard({
  label,
  icon,
  sender,
  meta,
  at,
  lead,
  body,
  more,
  onPress,
  hint,
}: {
  label: string
  icon: ReactNode
  sender: string
  meta?: string
  at?: number
  lead?: ReactNode
  body?: ReactNode
  more?: 'long' | 'hidden'
  onPress?: () => void
  hint?: string
}) {
  const { c } = useTheme()
  const [open, setOpen] = useState(false)
  const showBody = !!body && (more !== 'hidden' || open)
  return (
    <View
      accessibilityLabel={label}
      style={{
        marginVertical: space.s,
        borderRadius: radius.card,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: c.line,
        backgroundColor: c.surface,
        paddingBottom: more && body ? 0 : space.s,
      }}
    >
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityHint={hint}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s,
          paddingHorizontal: space.m,
          paddingTop: space.s,
          paddingBottom: space.xs,
        }}
      >
        <View style={{ width: 16, alignItems: 'center' }}>{icon}</View>
        <T size={font.caption} weight="600" tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
          {sender}
        </T>
        {meta ? (
          <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
            {meta}
          </T>
        ) : null}
        <View style={{ flex: 1 }} />
        {at !== undefined ? (
          <T
            size={font.caption}
            tone="text2"
            accessibilityLabel={new Date(at).toLocaleString()}
            style={{ fontVariant: ['tabular-nums'] }}
          >
            {ago(at)}
          </T>
        ) : null}
      </Pressable>
      {lead || showBody ? (
        <View style={{ paddingLeft: space.m + 16 + space.s, paddingRight: space.m, gap: space.xs }}>
          {lead}
          {showBody ? <CardFold folded={more === 'long' && !open}>{body}</CardFold> : null}
        </View>
      ) : null}
      {more && body ? <CardActions more={{ open, onToggle: () => setOpen((value) => !value) }} /> : null}
    </View>
  )
}
