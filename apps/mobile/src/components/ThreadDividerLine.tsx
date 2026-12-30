import { Fragment, useState, type ReactNode } from 'react'
import { Pressable, useWindowDimensions, View } from 'react-native'
import { DIVIDER_SHARE, dividerFit, type DividerWord, type ThreadDivider } from '@ramu/shared/chat/threadDivider'
import { font, space, transcriptRow as ROW, useTheme } from '../theme'
import { Markdown } from './Markdown'
import { Collapse, Disclosure } from './Motion'
import { useRememberedOpen } from './openRows'
import { ProviderIcon } from './Logos'
import { T, tap } from './ui'

const MARK = 12
const CHEVRON = 11
const DOT = ' · '

function Words({ text }: { text: string }) {
  return (
    <T size={font.caption} tone="text2" numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
      {text}
    </T>
  )
}

/** One thing that happened. An earlier value gives way first and what it is now last, both cut in their middle. */
function Part({ words, whole }: { words: readonly DividerWord[]; whole?: boolean }) {
  return (
    <>
      {words.map((word, index) => {
        const shrink = whole || !word.cut ? 0 : word.cut === 'first' ? 1000 : 1
        return (
          <View
            key={index}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.xs,
              flexShrink: shrink,
              minWidth: word.cut === 'first' && !whole ? space.xl : 0,
            }}
          >
            {word.provider ? <ProviderIcon provider={word.provider} size={MARK} /> : null}
            <T
              size={font.caption}
              tone="text2"
              numberOfLines={1}
              ellipsizeMode="middle"
              style={{ flexShrink: shrink ? 1 : 0, fontVariant: ['tabular-nums'] }}
            >
              {word.text}
            </T>
          </View>
        )
      })}
    </>
  )
}

/** The line's parts laid out unseen and whole, once for each text and text size, to know how many of them fit. */
function Measure({ parts, onWidths }: { parts: readonly DividerWord[][]; onWidths: (widths: number[]) => void }) {
  const [widths] = useState(() => new Map<number, number>())
  const measured = (index: number, width: number) => {
    widths.set(index, width)
    if (widths.size === parts.length + 2) onWidths(Array.from({ length: widths.size }, (_, at) => widths.get(at)!))
  }
  return (
    <View
      style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View style={{ width: 10_000, alignItems: 'flex-start' }}>
        {[...parts, [{ text: DOT }], [{ text: '+9' }]].map((words, index) => (
          <View
            key={index}
            style={{ flexDirection: 'row' }}
            onLayout={(event) => measured(index, event.nativeEvent.layout.width)}
          >
            <Part words={words} whole />
          </View>
        ))}
      </View>
    </View>
  )
}

/**
 * Something that happened to the thread: a thin line across the conversation with a few quiet words in its middle, where
 * the agent's own work is a row with a mark. It is one line, with a piece of it left on both sides. A tap shows cut
 * words whole, what the line does not say, and the way back.
 */
export function ThreadDividerLine({
  divider,
  note,
  memoryKey,
  action,
  children,
}: {
  divider: ThreadDivider
  note?: string
  memoryKey: string
  /** The way back, shown by a tap. */
  action?: ReactNode
  /** Always under the line. */
  children?: ReactNode
}) {
  const { c } = useTheme()
  const { fontScale } = useWindowDimensions()
  const [open, setOpen] = useRememberedOpen(memoryKey)
  const [room, setRoom] = useState(0)
  const [measured, setMeasured] = useState<{ key: string; widths: number[] } | null>(null)
  const parts = note ? [...divider.parts, [{ text: note }]] : divider.parts
  const text = note ? `${divider.text}${DOT}${note}` : divider.text
  const key = `${fontScale}:${text}`
  const widths = measured?.key === key ? measured.widths : null
  const [dot = 0, plus = 0] = widths?.slice(parts.length) ?? []
  const { count, cut } =
    widths && room
      ? dividerFit(widths.slice(0, parts.length), room * DIVIDER_SHARE - CHEVRON - space.xs, dot, plus)
      : { count: parts.length, cut: false }
  const left = parts.length - count
  const more = left > 0 || divider.details.length > 0 || divider.errors.length > 0 || !!divider.summary
  // Words that are only cut show whole in their place, as every cut text does.
  const whole = cut && !more && open
  const opens = more || cut || !!action
  const rule = { height: 1, minWidth: space.m, flexGrow: 1, flexShrink: 0, flexBasis: 0, backgroundColor: c.line }
  const lines = [
    ...(more && (left || cut) ? parts.map((part) => part.map((word) => word.text).join('')) : []),
    ...divider.details,
    ...divider.errors,
  ]
  return (
    <View onLayout={(event) => setRoom(event.nativeEvent.layout.width)}>
      {widths ? null : <Measure key={key} parts={parts} onWidths={(next) => setMeasured({ key, widths: next })} />}
      <Pressable
        accessible
        accessibilityRole={opens ? 'button' : 'text'}
        accessibilityLabel={text}
        accessibilityState={opens ? { expanded: open } : undefined}
        disabled={!opens}
        onPress={() => {
          tap()
          setOpen(!open)
        }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: ROW.quiet }}
      >
        <View style={rule} />
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            flexShrink: 1,
            maxWidth: `${DIVIDER_SHARE * 100}%`,
            gap: space.xs,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1, overflow: 'hidden' }}>
            {whole ? (
              <T size={font.caption} tone="text2" style={{ flexShrink: 1, textAlign: 'center' }}>
                {text}
              </T>
            ) : (
              parts.slice(0, count).map((words, index) => (
                <Fragment key={index}>
                  {index ? <Words text={DOT} /> : null}
                  <Part words={words} />
                </Fragment>
              ))
            )}
            {left ? <Words text={`${DOT}+${left}`} /> : null}
          </View>
          {more ? <Disclosure open={open} size={CHEVRON} color={c.text3} /> : null}
        </View>
        <View style={rule} />
      </Pressable>
      {more || action ? (
        <Collapse open={open}>
          <View style={{ gap: space.s, alignItems: 'flex-start' }}>
            {lines.map((line) => (
              <T key={line} size={font.caption} tone="text2" selectable>
                {line}
              </T>
            ))}
            {divider.summary ? (
              <View style={{ alignSelf: 'stretch' }}>
                <Markdown text={divider.summary} />
              </View>
            ) : null}
            {action}
          </View>
        </Collapse>
      ) : null}
      {children}
    </View>
  )
}
