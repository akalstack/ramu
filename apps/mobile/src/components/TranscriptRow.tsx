import { useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import type { ReportTone } from '@ramu/shared/chat/threadReport'
import type { StatusKind } from '@ramu/shared/tokens'
import { ago } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
import { Collapse, Disclosure } from './Motion'
import { StatusGlyph } from './StatusGlyph'
import { cardTone } from './TranscriptCard'
import { T, tap } from './ui'

/** Rows the person opened or closed, so the choice outlasts the row being recycled. It lasts while the app runs. */
const chosenOpen = new Map<string, boolean>()

/** Where the words under a row's title start: past its mark. */
const INDENT = 16 + space.s

/**
 * The one compact row every card in a transcript is drawn as, laid out as a sub-agent's row is on the phone: its status
 * glyph (or the mark of what it is), a one-line title and its actions on the first line; the state word and what
 * belongs to it on the second. Everything else is `children`, folded until the row is pressed. `line` is what must be
 * read without opening it: a question, or why something failed. The row has no surface of its own; what is still going
 * reads at full strength, what has settled reads quieter. Without `children`, a press runs `onPress`.
 */
export function TranscriptRow({
  label,
  glyph,
  icon,
  state,
  title,
  note,
  aside,
  at,
  ongoing = false,
  line,
  actions,
  below,
  children,
  memoryKey,
  startsOpen = false,
  onPress,
  onLongPress,
  hint,
  alert = false,
}: {
  /** The row in words, for a screen reader. */
  label: string
  glyph?: StatusKind
  icon?: ReactNode
  state?: { text: string; tone: ReportTone }
  title: string
  note?: string
  /** A pull request or counts, beside the state. */
  aside?: ReactNode
  at?: number
  ongoing?: boolean
  line?: { text: string; tone: ReportTone }
  actions?: ReactNode
  /** Always shown under the row: a form to answer, or a preview that is the point of the card. */
  below?: ReactNode
  children?: ReactNode
  memoryKey?: string
  startsOpen?: boolean
  onPress?: () => void
  onLongPress?: () => void
  hint?: string
  /** Something went wrong, so a screen reader says it at once. */
  alert?: boolean
}) {
  const { c } = useTheme()
  // The list reuses a row for another item, which brings that item's own choice with it.
  const remembered = (memoryKey ? chosenOpen.get(memoryKey) : undefined) ?? startsOpen
  const [chosen, setChosen] = useState({ key: memoryKey, open: remembered })
  const open = chosen.key === memoryKey ? chosen.open : remembered
  const foldable = !!children
  const press = foldable
    ? () => {
        if (memoryKey) chosenOpen.set(memoryKey, !open)
        setChosen({ key: memoryKey, open: !open })
      }
    : onPress
  const second = !!state || !!note || !!aside || at !== undefined
  return (
    <View accessibilityRole={alert ? 'alert' : undefined}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Pressable
          accessibilityRole={press ? 'button' : undefined}
          accessibilityLabel={label}
          accessibilityHint={hint}
          accessibilityState={foldable ? { expanded: open } : undefined}
          disabled={!press && !onLongPress}
          onLongPress={onLongPress}
          delayLongPress={350}
          onPress={() => {
            if (!press) return
            tap()
            press()
          }}
          style={({ pressed }) => ({
            flex: 1,
            minWidth: 0,
            minHeight: 44,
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
            <T
              size={font.cardTitle}
              weight={ongoing ? '600' : '400'}
              tone={ongoing ? 'text' : 'text2'}
              numberOfLines={1}
              style={{ flexShrink: 1 }}
            >
              {title}
            </T>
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
      {line ? (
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
  actions,
  children,
}: {
  title: string
  icon?: ReactNode
  note?: string
  actions?: ReactNode
  children: ReactNode
}) {
  const { c } = useTheme()
  return (
    <View accessibilityLabel={title}>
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
  onPress,
  hint,
  tone = 'text2',
  primary = false,
  busy = false,
  expanded,
}: {
  label: string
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
      accessibilityLabel={label}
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
