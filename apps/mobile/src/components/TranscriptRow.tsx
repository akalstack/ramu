import { useState, type ReactNode } from 'react'
import { Pressable, useWindowDimensions, View } from 'react-native'
import type { ReportTone } from '@ramu/shared/chat/threadReport'
import type { StatusKind } from '@ramu/shared/tokens'
import { ago } from '../i18n'
import { font, radius, space, TEXT_SCALE, TOUCH_TARGET, transcriptRow as ROW, useTheme } from '../theme'
import { Collapse, Disclosure } from './Motion'
import { useRememberedOpen } from './openRows'
import { StatusGlyph } from './StatusGlyph'
import { paletteTone, T, tap, type Tone } from './ui'

/** A report's tone as the phone's colour roles. */
export const cardTone = (tone: ReportTone): Tone => paletteTone(tone === 'good' ? 'ok' : tone)

/** The plain surface of what waits on the person, so a card in a transcript always means it needs them. */
function useAsksCard(asks: boolean) {
  const { c } = useTheme()
  return asks
    ? {
        backgroundColor: c.raised2,
        borderRadius: radius.card,
        paddingHorizontal: space.m,
        marginVertical: space.xs,
      }
    : undefined
}

/**
 * A row on the transcript's page: its pressed fill reaches `ROW.pad` past the mark and the words on both sides, which
 * stay on the transcript's own edges. Every bare pressable row in a transcript takes this, never a fill of its own.
 */
export const ROW_FILL = { marginHorizontal: -ROW.pad, paddingHorizontal: ROW.pad, borderRadius: radius.row } as const

/** The first line's height: for its words, and for what stands beside them, which the device's text size grows too. */
export function useFirstLine() {
  const { textSize } = useTheme()
  const { fontScale } = useWindowDimensions()
  const words = ROW.first * TEXT_SCALE[textSize]
  return { words, beside: words * Math.max(1, fontScale) }
}

/** What is centred on a row's first line, however many lines its title takes. */
function OnFirstLine({ width, children }: { width?: number; children: ReactNode }) {
  const { beside } = useFirstLine()
  return (
    <View style={{ width, height: beside, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      {children}
    </View>
  )
}

/** The room over and under a row's first line that makes a row of one line as tall as a finger needs. */
const TOUCH_PAD = (TOUCH_TARGET - ROW.first) / 2
const QUIET_PAD = (ROW.quiet - ROW.first) / 2

/**
 * The one compact row every card in a transcript is drawn as, laid out as a sub-agent's row is on the phone. The first
 * line has its status glyph (or the mark of what it is), what happened (`lead`) or how it stands (`state`), the title,
 * the time and its actions; what belongs to it (`aside`, `note`) is on a second line only when there is some.
 * Everything else is `children`, folded until the row is pressed. `line` is what must be read without opening it: a
 * question, why something failed, or the start of a message. The row has no surface of its own unless it `asks`; what
 * is still going reads at full strength, what has settled reads quieter. Without `children`, a press runs `onPress`.
 *
 * A row is one block: pressed, its fill covers the mark, the title, its line, its status and its buttons alike, with the
 * same room on every side. The mark, the time and the buttons stand on the title's first line, and every other line
 * starts under the title (see `transcriptRow` in the theme's scale, which tool calls and agents use too).
 */
export function TranscriptRow({
  label,
  glyph,
  icon,
  lead,
  state,
  title,
  titleLines = 1,
  note,
  aside,
  at,
  ongoing = false,
  asks = false,
  line,
  actions,
  below,
  status,
  children,
  memoryKey,
  startsOpen = false,
  onPress,
  hold,
  hint,
  alert = false,
}: {
  /** The row in words, for a screen reader. */
  label: string
  glyph?: StatusKind
  icon?: ReactNode
  /** What happened, before the title and quieter than it, so a long title never cuts it off; `state` then goes under. */
  lead?: string
  state?: { text: string; tone: ReportTone }
  /** Words, or what draws them when they carry a mark, such as a model with its provider's. */
  title: ReactNode
  /** How many lines the title may take: more than one only where the person has to read it whole. */
  titleLines?: number
  note?: string
  /** A project, pull request or counts, under the title. */
  aside?: ReactNode
  at?: number
  ongoing?: boolean
  /** It waits on the person, so it sits on a card until they decide. Inside a group that asks, the group is the card. */
  asks?: boolean
  /** One line under the row. A `preview` says the start of what the row opens to, so it gives way to it. */
  line?: { text: string; tone: ReportTone; preview?: boolean }
  actions?: ReactNode
  /** Always shown under the row: a form to answer, or a preview that is the point of the card. */
  below?: ReactNode
  /** Where the row itself stands, such as queued, with its actions: the block's last line, open or closed. */
  status?: ReactNode
  children?: ReactNode
  memoryKey?: string
  startsOpen?: boolean
  onPress?: () => void
  /** A rare action, offered when the row is held and named for a screen reader. It never shows on the row. */
  hold?: { label: string; run: () => void }
  hint?: string
  /** Something went wrong, so a screen reader says it at once. */
  alert?: boolean
}) {
  const { c } = useTheme()
  const [open, setOpen] = useRememberedOpen(memoryKey, startsOpen)
  const [pressed, setPressed] = useState(false)
  const card = useAsksCard(asks)
  const foldable = !!children
  const press = foldable ? () => setOpen(!open) : onPress
  const run = press
    ? () => {
        tap()
        press()
      }
    : undefined
  const preview = line && !(line.preview && foldable && open) ? line : undefined
  const stateWord = state ? (
    <T size={font.caption} weight="600" tone={cardTone(state.tone)}>
      {state.text}
    </T>
  ) : null
  const before = lead ? (
    <T size={font.caption} weight="400" tone="text3">
      {lead}
    </T>
  ) : (
    stateWord
  )
  const hasWords = typeof title === 'string'
  const first = useFirstLine()
  const second = !!note || !!aside || !!(lead && stateWord)
  const under = !!preview || !!below || !!status || (foldable && open)
  // Told by what the row has rather than what shows now, so opening it never moves its first line.
  const pad = second || line || below || status ? ROW.pad : press || hold || actions ? TOUCH_PAD : QUIET_PAD
  return (
    <View accessibilityRole={alert ? 'alert' : undefined} style={card}>
      <View
        style={{
          ...ROW_FILL,
          // Opened, or with a form in it, a fill over the whole block would turn it into a large card.
          backgroundColor: pressed && !below && !(foldable && open) ? c.pressed : undefined,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', zIndex: 1 }}>
          <Pressable
            accessibilityRole={press ? 'button' : undefined}
            accessibilityLabel={note && !label.includes(note) ? `${label}, ${note}` : label}
            accessibilityHint={hint}
            accessibilityState={foldable ? { expanded: open } : undefined}
            accessibilityActions={hold ? [{ name: 'hold', label: hold.label }] : undefined}
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === 'hold') hold?.run()
            }}
            disabled={!press && !hold}
            onLongPress={hold?.run}
            delayLongPress={350}
            onPressIn={() => setPressed(true)}
            onPressOut={() => setPressed(false)}
            onPress={run}
            style={{ flex: 1, minWidth: 0, gap: ROW.line, paddingTop: pad, paddingBottom: under ? 0 : pad }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: ROW.gap }}>
              <OnFirstLine width={ROW.mark}>{glyph ? <StatusGlyph status={glyph} label={null} /> : icon}</OnFirstLine>
              {hasWords ? (
                <T
                  size={font.cardTitle}
                  weight={ongoing ? '600' : '400'}
                  tone={ongoing ? 'text' : 'text2'}
                  numberOfLines={titleLines}
                  style={{ flexShrink: 1, lineHeight: first.words }}
                >
                  {before}
                  {before ? (
                    <T size={font.caption} weight="400" tone="text3">
                      {' · '}
                    </T>
                  ) : null}
                  {title}
                </T>
              ) : (
                <>
                  {before ? <OnFirstLine>{before}</OnFirstLine> : null}
                  <View style={{ flexShrink: 1, minWidth: 0, minHeight: first.beside, justifyContent: 'center' }}>
                    {title}
                  </View>
                </>
              )}
              {foldable ? (
                <OnFirstLine>
                  <Disclosure open={open} size={13} color={c.text3} />
                </OnFirstLine>
              ) : null}
              {at !== undefined ? (
                <View style={{ marginLeft: 'auto', flexShrink: 0 }}>
                  <OnFirstLine>
                    <RowTime at={at} />
                  </OnFirstLine>
                </View>
              ) : null}
            </View>
            {second ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: ROW.gap,
                  paddingLeft: ROW.indent,
                  overflow: 'hidden',
                }}
              >
                {lead ? stateWord : null}
                {aside}
                {note ? (
                  <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1, minWidth: 0 }}>
                    {note}
                  </T>
                ) : null}
              </View>
            ) : null}
          </Pressable>
          {actions ? (
            <View
              style={{
                flexDirection: 'row',
                flexShrink: 0,
                // Its buttons' words end on the transcript's edge, and what is under the title starts right under it.
                marginRight: -ROW.pad,
                marginTop: pad - TOUCH_PAD,
                marginBottom: under ? -TOUCH_PAD : 0,
              }}
            >
              {actions}
            </View>
          ) : null}
        </View>
        {preview ? (
          // The title above is the button a screen reader finds; a finger may press its words too.
          <Pressable
            accessible={false}
            disabled={!run}
            onPress={run}
            onPressIn={() => setPressed(true)}
            onPressOut={() => setPressed(false)}
            style={{ paddingLeft: ROW.indent, paddingTop: ROW.line }}
          >
            <T size={font.caption} tone={cardTone(preview.tone)} numberOfLines={1}>
              {preview.text}
            </T>
          </Pressable>
        ) : null}
        {below ? <View style={{ paddingLeft: ROW.indent, paddingTop: space.xs }}>{below}</View> : null}
        {foldable ? (
          <Collapse open={open}>
            <View style={{ gap: space.s, paddingLeft: ROW.indent, paddingTop: space.xs }}>{children}</View>
          </Collapse>
        ) : null}
        {/* Its own mark, such as a clock, stands in the marks' column. */}
        {status ? <View style={{ paddingTop: space.xs }}>{status}</View> : null}
        {under ? <View style={{ height: pad }} /> : null}
      </View>
    </View>
  )
}

function RowTime({ at }: { at: number }) {
  return (
    <T
      size={font.caption}
      tone="text3"
      accessibilityLabel={new Date(at).toLocaleString()}
      style={{ fontVariant: ['tabular-nums'], flexShrink: 0 }}
    >
      {ago(at)}
    </T>
  )
}

/**
 * Rows that came together, under one quiet line that says what they are, as on the desktop. With `memoryKey` that line
 * opens and closes them, closed at first and kept as the person left it.
 */
export function TranscriptRowGroup({
  title,
  icon,
  note,
  flags = [],
  asks = false,
  actions,
  memoryKey,
  children,
}: {
  title: string
  icon?: ReactNode
  note?: string
  /** What a closed group must still say, at the end of its line. */
  flags?: readonly { text: string; tone: ReportTone }[]
  /** Something in it waits on the person, so the group sits on one card. */
  asks?: boolean
  actions?: ReactNode
  memoryKey?: string
  children: ReactNode
}) {
  const { c } = useTheme()
  const card = useAsksCard(asks)
  const [open, setOpen] = useRememberedOpen(memoryKey)
  const first = useFirstLine()
  const rows = (
    // The line is under the middle of the group's mark, and the rows' marks are under its title.
    <View
      style={{
        marginLeft: ROW.mark / 2 - 1,
        paddingLeft: ROW.indent - ROW.mark / 2,
        borderLeftWidth: 1,
        borderLeftColor: c.line,
      }}
    >
      {children}
    </View>
  )
  if (memoryKey)
    return (
      <View style={card}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[title, ...flags.map((flag) => flag.text)].join(', ')}
          accessibilityState={{ expanded: open }}
          onPress={() => {
            tap()
            setOpen(!open)
          }}
          style={({ pressed }) => ({
            gap: ROW.line,
            paddingVertical: flags.length ? ROW.pad : TOUCH_PAD,
            ...ROW_FILL,
            backgroundColor: pressed ? c.pressed : undefined,
          })}
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: ROW.gap }}>
            <OnFirstLine width={ROW.mark}>{icon}</OnFirstLine>
            <T size={font.cardTitle} tone="text2" numberOfLines={2} style={{ flexShrink: 1, lineHeight: first.words }}>
              {title}
            </T>
            <OnFirstLine>
              <Disclosure open={open} size={13} color={c.text3} />
            </OnFirstLine>
          </View>
          {flags.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: ROW.gap, paddingLeft: ROW.indent }}>
              {flags.map((flag) => (
                <T key={flag.text} size={font.caption} weight="600" tone={cardTone(flag.tone)}>
                  {flag.text}
                </T>
              ))}
            </View>
          ) : null}
        </Pressable>
        <Collapse open={open}>{rows}</Collapse>
      </View>
    )
  const pad = note ? ROW.pad : TOUCH_PAD
  return (
    <View accessibilityLabel={title} style={card}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <View style={{ flex: 1, minWidth: 0, gap: ROW.line, paddingVertical: pad }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: ROW.gap }}>
            <OnFirstLine width={ROW.mark}>{icon}</OnFirstLine>
            <T
              size={font.cardTitle}
              tone="text2"
              numberOfLines={note ? 1 : 2}
              style={{ flexShrink: 1, lineHeight: first.words }}
            >
              {title}
            </T>
          </View>
          {note ? (
            <T size={font.caption} tone="text3" numberOfLines={1} style={{ paddingLeft: ROW.indent }}>
              {note}
            </T>
          ) : null}
        </View>
        {actions ? (
          <View style={{ flexDirection: 'row', marginRight: -ROW.pad, marginTop: pad - TOUCH_PAD }}>{actions}</View>
        ) : null}
      </View>
      {rows}
    </View>
  )
}

/** How far a filled button reaches over and under the line its words are on. */
const PRIMARY_REACH = 5

/** One of a row's actions: words alone, 44pt tall for a finger; `primary` is filled, for what is asked of the person. */
export function RowAction({
  label,
  spoken = label,
  onPress,
  hint,
  tone = 'text2',
  primary = false,
  quiet = false,
  busy = false,
  expanded,
}: {
  label: string
  /** What a screen reader says, where the words alone are too short. */
  spoken?: string
  onPress: () => void
  hint?: string
  tone?: 'text2' | 'need'
  primary?: boolean
  /** For what is there when wanted but asks for nothing, such as Undo. */
  quiet?: boolean
  busy?: boolean
  expanded?: boolean
}) {
  const { c } = useTheme()
  const { beside } = useFirstLine()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint={hint}
      accessibilityState={{ disabled: busy, ...(expanded === undefined ? {} : { expanded }) }}
      disabled={busy}
      onPress={() => {
        tap()
        onPress()
      }}
      style={{
        // 44pt tall, with its words on the first line of the row it is in.
        paddingVertical: TOUCH_PAD,
        paddingHorizontal: ROW.pad,
        opacity: busy ? 0.5 : 1,
      }}
    >
      <View
        style={{
          height: beside,
          justifyContent: 'center',
          ...(primary
            ? {
                height: beside + 2 * PRIMARY_REACH,
                marginVertical: -PRIMARY_REACH,
                paddingHorizontal: space.m,
                borderRadius: radius.control,
                backgroundColor: c.fill,
              }
            : null),
        }}
      >
        <T size={quiet ? font.caption : font.control} weight={primary ? '600' : quiet ? '400' : '500'} tone={tone}>
          {label}
        </T>
      </View>
    </Pressable>
  )
}

/** The choices a row asks for, under it: a phone's row has room beside its title for one or two, not a decision's. */
export function RowActions({ children }: { children: ReactNode }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        marginLeft: -space.s,
        marginVertical: -space.xs,
      }}
    >
      {children}
    </View>
  )
}

/** A plain line in what a row opens to. */
export function RowText({ children, tone = 'text2' }: { children: ReactNode; tone?: Tone }) {
  return (
    <T size={font.caption} tone={tone} selectable>
      {children}
    </T>
  )
}

/** A first line longer than this may be cut on the row, so the row opens to all of it. */
const ONE_LINE = 48

/** Words shown as a row's line and, when that cannot hold them, in full once opened. */
export function rowPreview(words: string) {
  const text = words.trim()
  const first = text.split('\n')[0] ?? ''
  return { first, more: text.includes('\n') || first.length > ONE_LINE }
}
