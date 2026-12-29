import { createContext, useContext, useState, type ReactNode } from 'react'
import { Pressable, useWindowDimensions, View } from 'react-native'
import { runsOnText, type RunsOn } from '@ramu/shared/chat/threadCard'
import type { ReportTone } from '@ramu/shared/chat/threadReport'
import type { StatusKind } from '@ramu/shared/tokens'
import { ago, useSay } from '../i18n'
import { ModelPart } from './ModelMark'
import { CutText } from './CutText'
import { font, radius, space, TEXT_SCALE, TOUCH_TARGET, transcriptRow as ROW, useTheme } from '../theme'
import { Collapse, Disclosure } from './Motion'
import { useRememberedOpen } from './openRows'
import { useAskOnScreen } from './useAskOnScreen'
import { StatusGlyph } from './StatusGlyph'
import { paletteTone, T, tap, type Tone } from './ui'

/** A report's tone as the phone's colour roles. */
export const cardTone = (tone: ReportTone): Tone => paletteTone(tone === 'good' ? 'ok' : tone)

/** The shape that says what a row is: a filled card waits on the person, a light border opens something, else a line. */
function useSurface(asks: boolean, card = false) {
  const { c } = useTheme()
  return asks || card
    ? {
        ...(asks ? { backgroundColor: c.raised2 } : {}),
        borderWidth: 1,
        borderColor: asks ? c.line2 : c.line,
        borderRadius: radius.card,
        marginVertical: space.xs,
      }
    : undefined
}

/** A quiet card around what draws itself, such as a sub-agent's row, on the surface every card has. */
export function QuietCard({ children }: { children: ReactNode }) {
  return <View style={[useSurface(false, true), { paddingHorizontal: CARD_FILL.paddingHorizontal }]}>{children}</View>
}

/** The room beside what is in a card, and the corners of its pressed fill: the card's own, inside its 1pt border. */
const CARD_FILL = { paddingHorizontal: space.m, borderRadius: radius.card - 1 } as const

/**
 * A row on the transcript's page: its pressed fill reaches `ROW.pad` past the mark and the words on both sides, which
 * stay on the transcript's own edges. Every bare pressable row in a transcript takes this, never a fill of its own; a
 * row that is a card takes `CARD_FILL`, which stops at the card's border.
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

/** Opens or folds the card around it, for what stands outside its fold. */
const RowDetails = createContext<() => void>(() => {})
export const useRowDetails = () => useContext(RowDetails)

/** The room over and under a row's first line that makes a row of one line as tall as a finger needs. */
const TOUCH_PAD = (TOUCH_TARGET - ROW.first) / 2
const QUIET_PAD = (ROW.quiet - ROW.first) / 2

/** The height of a small row, the step every one of them keeps, which the device's text size grows. */
export const useQuietRow = () => useFirstLine().beside + 2 * QUIET_PAD

/**
 * The one row everything in a transcript beside messages and tools is drawn as, and its shape says what it is, as on
 * the desktop: `asks` is a filled card with one main button that waits on the person, `card` is a quiet card with a
 * light border that a press anywhere opens (`onPress`), and neither is a small grey line about something that happened.
 *
 * A card has its title first and its state at the right, then a line that begins with what it is (`meta`), and its
 * actions in a row of their own under the words, so a narrow screen never cuts the title for them. One that `asks` has
 * its state first on that second line, and what it asks (`below`) takes the card's whole width. A line has what
 * happened (`lead`) or its state before the title and its actions beside it. `line` is what must be read without opening
 * it: a question, or why something failed. `children` is the rest, folded until opened: by a press, or on a card that
 * opens something by its own arrow. What is still going reads at full strength, what has settled reads quieter.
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
  asksFor,
  card = false,
  meta,
  runs,
  beside,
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
  /** The other thread it asks for (`askKey`), so Next does not point to it while it is on screen. */
  asksFor?: string
  /** It is something to open, on a quiet card. */
  card?: boolean
  /** A card's second line, beginning with what it is; the time and the note join it. Empty parts are left out. */
  meta?: readonly (string | false | null | undefined)[]
  /** What it runs on, at the end of that line: the first thing left out without room. */
  runs?: RunsOn | null
  /** Counts that belong to a card's title and stay whole beside it, such as changed lines. */
  beside?: ReactNode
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
  const say = useSay()
  const surface = useSurface(asks, card)
  const boxed = asks || card
  const foldable = !!children
  const toggle = () => {
    tap()
    setOpen(!open)
  }
  // A card that opens something keeps its press for that; its arrow unfolds the rest.
  const opens = !!onPress && boxed
  const press = foldable && !opens ? () => setOpen(!open) : onPress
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
  const words = boxed ? [...(meta ?? []), at !== undefined && ago(at), note].filter(Boolean).join(' · ') : note
  const spoken = [label, words && !label.includes(words) && words, runs && runsOnText(runs)].filter(Boolean).join(', ')
  const before = boxed ? null : lead ? (
    <T size={font.caption} weight="400" tone="text3">
      {lead}
    </T>
  ) : (
    stateWord
  )
  const hasWords = typeof title === 'string'
  const first = useFirstLine()
  // What asks gives its title the whole first line, so its state leads the second.
  const stateUnder = asks && !!stateWord
  useAskOnScreen(asks, { thread: asksFor, form: !!below })
  const second = stateUnder || !!words || !!runs || !!aside || (!boxed && !!(lead && stateWord))
  const under = !!preview || !!below || !!status || (foldable && open) || (boxed && !!actions)
  // Told by what the row has rather than what shows now, so opening it never moves its first line.
  const strong = asks || ongoing
  const pad = second || line || below || status ? ROW.pad : boxed ? TOUCH_PAD : QUIET_PAD
  return (
    <View accessibilityRole={alert ? 'alert' : undefined} style={surface}>
      <RowDetails.Provider value={toggle}>
        <View
          style={{
            ...(boxed ? CARD_FILL : ROW_FILL),
            // Opened, or with a form in it, a fill over the whole block would turn it into a large card.
            backgroundColor: pressed && !below && !(foldable && open) ? c.pressed : undefined,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', zIndex: 1 }}>
            <Pressable
              accessibilityRole={press ? 'button' : undefined}
              accessibilityLabel={spoken}
              accessibilityHint={hint}
              accessibilityState={foldable && !opens ? { expanded: open } : undefined}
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
                    weight={strong ? '600' : '400'}
                    tone={strong ? 'text' : 'text2'}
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
                {boxed && foldable && !opens ? (
                  <OnFirstLine>
                    <Disclosure open={open} size={13} color={c.text3} />
                  </OnFirstLine>
                ) : null}
                {boxed && beside ? <OnFirstLine>{beside}</OnFirstLine> : null}
                {boxed && stateWord && !stateUnder ? (
                  <View style={{ marginLeft: 'auto', flexShrink: 0 }}>
                    <OnFirstLine>{stateWord}</OnFirstLine>
                  </View>
                ) : null}
                {!boxed && (at !== undefined || (foldable && !opens)) ? (
                  // The arrow stands at the row's end, in one column with those of the tool calls.
                  <View style={{ marginLeft: 'auto', flexShrink: 0, flexDirection: 'row', gap: ROW.gap }}>
                    {at !== undefined ? (
                      <OnFirstLine>
                        <RowTime at={at} />
                      </OnFirstLine>
                    ) : null}
                    {foldable && !opens ? (
                      <OnFirstLine>
                        <Disclosure open={open} color={c.text2} />
                      </OnFirstLine>
                    ) : null}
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
                  {!boxed && lead ? stateWord : null}
                  {boxed ? null : aside}
                  {stateUnder ? (
                    <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1, minWidth: 0 }}>
                      {stateWord}
                      {words ? ` · ${words}` : null}
                    </T>
                  ) : words && !press && !hold ? (
                    <CutText size={font.caption} tone="text2">
                      {words}
                    </CutText>
                  ) : words ? (
                    <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1, minWidth: 0 }}>
                      {words}
                    </T>
                  ) : null}
                  {runs ? <ModelPart runs={runs} dot={!!words || stateUnder} /> : null}
                  {boxed ? aside : null}
                </View>
              ) : null}
            </Pressable>
            {opens && foldable ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={say('Details of {0}', { 0: hasWords ? (title as string) : label })}
                accessibilityState={{ expanded: open }}
                onPress={toggle}
                hitSlop={{ top: space.s, bottom: space.s, right: space.m }}
                style={{ paddingTop: pad, paddingLeft: space.m, alignSelf: 'stretch' }}
              >
                <OnFirstLine>
                  <Disclosure open={open} size={13} color={c.text3} />
                </OnFirstLine>
              </Pressable>
            ) : null}
            {actions && !boxed ? (
              <View
                style={{
                  flexDirection: 'row',
                  flexShrink: 0,
                  // Its buttons' words end on the transcript's edge, and what is under the title starts right under it.
                  marginRight: -ROW.pad,
                  marginTop: pad - TOUCH_PAD,
                  marginBottom: under ? -TOUCH_PAD : pad - TOUCH_PAD,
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
              {run ? (
                <T size={font.caption} tone={cardTone(preview.tone)} numberOfLines={asks ? 2 : 1}>
                  {preview.text}
                </T>
              ) : (
                <CutText size={font.caption} tone={cardTone(preview.tone)} lines={asks ? 2 : 1}>
                  {preview.text}
                </CutText>
              )}
            </Pressable>
          ) : null}
          {below ? (
            <View style={asks ? { paddingTop: space.s } : { paddingLeft: ROW.indent, paddingTop: space.xs }}>
              {below}
            </View>
          ) : null}
          {foldable ? (
            <Collapse open={open}>
              <View style={{ gap: space.s, paddingLeft: ROW.indent, paddingTop: space.xs }}>{children}</View>
            </Collapse>
          ) : null}
          {actions && boxed ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', marginRight: -ROW.pad }}>
              {actions}
            </View>
          ) : null}
          {/* Its own mark, such as a clock, stands in the marks' column. */}
          {status ? <View style={{ paddingTop: space.xs }}>{status}</View> : null}
          {under ? <View style={{ height: pad }} /> : null}
        </View>
      </RowDetails.Provider>
    </View>
  )
}

export function RowTime({ at }: { at: number }) {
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
  runs,
  flags = [],
  asks = false,
  cards = false,
  actions,
  memoryKey,
  children,
}: {
  title: string
  icon?: ReactNode
  note?: string
  /** What every row runs on, said here instead of on each. */
  runs?: RunsOn | null
  /** What a closed group must still say, at the end of its line. */
  flags?: readonly { text: string; tone: ReportTone }[]
  /** Something in it waits on the person, so the group sits on one card. */
  asks?: boolean
  /** Its rows are cards of their own. */
  cards?: boolean
  actions?: ReactNode
  memoryKey?: string
  children: ReactNode
}) {
  const { c } = useTheme()
  const surface = useSurface(asks)
  const card = surface && { ...surface, paddingHorizontal: CARD_FILL.paddingHorizontal }
  const [open, setOpen] = useRememberedOpen(memoryKey)
  const first = useFirstLine()
  const rows = cards ? (
    <View>{children}</View>
  ) : (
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
            paddingVertical: flags.length ? ROW.pad : asks ? TOUCH_PAD : QUIET_PAD,
            ...ROW_FILL,
            backgroundColor: pressed ? c.pressed : undefined,
          })}
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: ROW.gap }}>
            <OnFirstLine width={ROW.mark}>{icon}</OnFirstLine>
            <T size={font.cardTitle} tone="text2" numberOfLines={2} style={{ flexShrink: 1, lineHeight: first.words }}>
              {title}
            </T>
            <View style={{ marginLeft: 'auto' }}>
              <OnFirstLine>
                <Disclosure open={open} color={c.text2} />
              </OnFirstLine>
            </View>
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
  const under = !!note || !!runs
  const pad = under ? ROW.pad : asks ? TOUCH_PAD : QUIET_PAD
  return (
    <View accessibilityLabel={title} style={card}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <View style={{ flex: 1, minWidth: 0, gap: ROW.line, paddingVertical: pad }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: ROW.gap }}>
            <OnFirstLine width={ROW.mark}>{icon}</OnFirstLine>
            <T
              size={font.cardTitle}
              tone="text2"
              numberOfLines={under ? 1 : 2}
              style={{ flexShrink: 1, lineHeight: first.words }}
            >
              {title}
            </T>
          </View>
          {under ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingLeft: ROW.indent }}>
              {note ? (
                <T size={font.caption} tone="text3" numberOfLines={1} style={{ flexShrink: 1, minWidth: 0 }}>
                  {note}
                </T>
              ) : null}
              {runs ? <ModelPart runs={runs} dot={!!note} /> : null}
            </View>
          ) : null}
        </View>
        {actions ? (
          <View style={{ flexDirection: 'row', marginRight: -ROW.pad, marginVertical: pad - TOUCH_PAD }}>
            {actions}
          </View>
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
