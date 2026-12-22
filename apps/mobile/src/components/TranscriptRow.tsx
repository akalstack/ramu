import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import type { ReportTone } from '@ramu/shared/chat/threadReport'
import type { StatusKind } from '@ramu/shared/tokens'
import { ago } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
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
        paddingVertical: space.xs,
        marginVertical: space.xs,
      }
    : undefined
}

/** Where the words under a row's title start: past its mark. */
const INDENT = 16 + space.s

/**
 * The one compact row every card in a transcript is drawn as, laid out as a sub-agent's row is on the phone: its status
 * glyph (or the mark of what it is), a one-line title and its actions on the first line; the state word and what
 * belongs to it on the second. Everything else is `children`, folded until the row is pressed. `line` is what must be
 * read without opening it: a question, or why something failed. The row has no surface of its own unless it
 * `asks`; what is still going reads at full strength, what has settled reads quieter. Without `children`, a press runs `onPress`.
 */
export function TranscriptRow({
  label,
  glyph,
  icon,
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
  state?: { text: string; tone: ReportTone }
  /** Words, or what draws them when they carry a mark, such as a model with its provider's. */
  title: ReactNode
  /** How many lines the title may take: more than one only for what the person has to read to answer. */
  titleLines?: number
  note?: string
  /** A pull request or counts, beside the state. */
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
  const card = useAsksCard(asks)
  const foldable = !!children
  const press = foldable ? () => setOpen(!open) : onPress
  const second = !!state || !!note || !!aside || at !== undefined
  return (
    <View accessibilityRole={alert ? 'alert' : undefined} style={card}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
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
          onPress={() => {
            if (!press) return
            tap()
            press()
          }}
          style={({ pressed }) => ({
            flex: 1,
            minWidth: 0,
            // A notice with nothing to press takes only its words' height.
            minHeight: press || hold ? 44 : 32,
            justifyContent: 'center',
            gap: 2,
            paddingVertical: space.xs,
            borderRadius: radius.row,
            backgroundColor: pressed ? c.pressed : undefined,
          })}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <View style={{ width: 16, height: 16, alignItems: 'center', justifyContent: 'center' }}>
              {glyph ? <StatusGlyph status={glyph} label={null} /> : icon}
            </View>
            {typeof title === 'string' ? (
              <T
                size={font.cardTitle}
                weight={ongoing ? '600' : '400'}
                tone={ongoing ? 'text' : 'text2'}
                numberOfLines={titleLines}
                style={{ flexShrink: 1 }}
              >
                {title}
              </T>
            ) : (
              <View style={{ flexShrink: 1, minWidth: 0 }}>{title}</View>
            )}
            {foldable ? <Disclosure open={open} size={13} color={c.text3} /> : null}
          </View>
          {second ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.s,
                paddingLeft: INDENT,
                overflow: 'hidden',
              }}
            >
              {state ? (
                <T size={font.caption} weight="600" tone={cardTone(state.tone)} numberOfLines={1}>
                  {state.text}
                </T>
              ) : null}
              {aside}
              {note ? (
                <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1, minWidth: 0 }}>
                  {note}
                </T>
              ) : null}
              {at !== undefined ? <RowTime at={at} /> : null}
            </View>
          ) : null}
        </Pressable>
        {actions ? <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 0 }}>{actions}</View> : null}
      </View>
      {line && !(line.preview && foldable && open) ? (
        <T
          size={font.caption}
          tone={cardTone(line.tone)}
          numberOfLines={1}
          style={{ paddingLeft: INDENT, paddingBottom: space.xs }}
        >
          {line.text}
        </T>
      ) : null}
      {below ? <View style={{ paddingLeft: INDENT, paddingBottom: space.s }}>{below}</View> : null}
      {foldable ? (
        <Collapse open={open}>
          <View style={{ gap: space.s, paddingLeft: INDENT, paddingTop: space.xs, paddingBottom: space.m }}>
            {children}
          </View>
        </Collapse>
      ) : null}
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

/** Rows that came together, under one quiet line that says what they are, as on the desktop. */
export function TranscriptRowGroup({
  title,
  icon,
  note,
  asks = false,
  actions,
  children,
}: {
  title: string
  icon?: ReactNode
  note?: string
  /** Something in it waits on the person, so the group sits on one card. */
  asks?: boolean
  actions?: ReactNode
  children: ReactNode
}) {
  const { c } = useTheme()
  const card = useAsksCard(asks)
  return (
    <View accessibilityLabel={title} style={card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44 }}>
        <View style={{ width: 16, alignItems: 'center' }}>{icon}</View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T size={font.control} tone="text2" numberOfLines={note ? 1 : 2}>
            {title}
          </T>
          {note ? (
            <T size={font.caption} tone="text3" numberOfLines={1}>
              {note}
            </T>
          ) : null}
        </View>
        {actions}
      </View>
      <View style={{ marginLeft: 7, paddingLeft: space.m, borderLeftWidth: 1, borderLeftColor: c.line }}>
        {children}
      </View>
    </View>
  )
}

/** One of a row's actions: words alone, 44pt tall for a finger; `primary` is filled, for what is asked of the person. */
export function RowAction({
  label,
  spoken = label,
  onPress,
  hint,
  tone = 'text2',
  primary = false,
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
  busy?: boolean
  expanded?: boolean
}) {
  const { c } = useTheme()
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
        minHeight: 44,
        justifyContent: 'center',
        paddingHorizontal: primary ? space.xs : space.s,
        opacity: busy ? 0.5 : 1,
      }}
    >
      <View
        style={
          primary
            ? {
                minHeight: 30,
                justifyContent: 'center',
                paddingHorizontal: space.m,
                borderRadius: radius.control,
                backgroundColor: c.fill,
              }
            : undefined
        }
      >
        <T size={font.control} weight={primary ? '600' : '500'} tone={tone}>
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
