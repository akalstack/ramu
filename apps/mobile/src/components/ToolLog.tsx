import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { FlatList, Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import {
  lineCount,
  logRows,
  needsMoreThan,
  toolOutputLines,
  toolOutputText,
  type ToolOutput,
} from '@ramu/shared/chat/toolLog'
import { extractTerminalLinks, type TerminalLinkKind } from '@ramu/shared/workspace/terminalLinks'
import { useSay } from '../i18n'
import { copyText } from '../runtime/feedback'
import { setLogWrap, useLogWrap } from '../runtime/logWrap'
import { readToolLog } from '../runtime/toolLog'
import { font, radius, space, TEXT_SCALE, useTheme } from '../theme'
import { Segmented, Sheet, T, tap } from './ui'

export type LogTab = 'output' | 'input'

const INPUT_LINES = 3
const OUTPUT_LINES = 6
/** Enough text for any preview, so a long one is never laid out whole. */
const PREVIEW_CHARACTERS = 2_000

function LogPreview({
  label,
  text,
  count,
  lines,
  long,
  bad,
  onOpen,
}: {
  label: string
  text: string
  /** How many lines the whole has; absent when that is not known yet. */
  count: number | null
  lines: number
  /** More than fits here, so a tap opens the whole. */
  long: boolean
  bad?: boolean
  onOpen: () => void
}) {
  const say = useSay()
  return (
    <Pressable
      accessibilityRole={long ? 'button' : undefined}
      accessibilityLabel={long ? say('Show all of {0}', { 0: label }) : undefined}
      disabled={!long}
      onPress={() => {
        tap()
        onOpen()
      }}
      style={({ pressed }) => ({ padding: space.s + 2, gap: space.xs, opacity: pressed ? 0.6 : 1 })}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.m }}>
        <T size={font.caption} weight="600" tone="muted">
          {label}
        </T>
        {long && count ? (
          <T size={font.caption} tone="muted">
            {say(count === 1 ? '1 line' : '{0} lines', { 0: count })}
          </T>
        ) : null}
      </View>
      <T
        size={font.caption}
        mono
        tone={bad ? 'bad' : 'soft'}
        {...(long ? { numberOfLines: lines, ellipsizeMode: 'tail' as const } : { copyable: text })}
      >
        {long ? text.slice(0, PREVIEW_CHARACTERS) : text}
      </T>
    </Pressable>
  )
}

/** What a call was given and what it returned, each cut to a few lines. A cut one opens whole when tapped. */
export function ToolLogPreview({
  input,
  output,
  summary,
  failed,
  running,
  onOpen,
}: {
  input?: string
  output: ToolOutput
  /** A failure's own short text: its exit code and end, which say more than the start of a long log. */
  summary?: string
  failed: boolean
  running: boolean
  onOpen: (tab: LogTab) => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const whole = toolOutputText(output.parts)
  const shown = (failed && summary) || whole
  const more =
    output.shortened === true ||
    output.parts.some((part) => part.more) ||
    shown !== whole ||
    needsMoreThan(whole, OUTPUT_LINES)
  return (
    <View style={{ marginTop: 4, backgroundColor: c.code, borderRadius: radius.s }}>
      {input ? (
        <>
          <LogPreview
            label={say('Input')}
            text={input}
            count={lineCount(input)}
            lines={INPUT_LINES}
            long={needsMoreThan(input, INPUT_LINES)}
            onOpen={() => onOpen('input')}
          />
          <View style={{ height: 1, marginHorizontal: space.s + 2, backgroundColor: c.line }} />
        </>
      ) : null}
      <LogPreview
        label={say('Output')}
        text={shown || say(running ? 'Running…' : 'No output')}
        count={output.shortened ? null : toolOutputLines(output.parts)}
        lines={OUTPUT_LINES}
        long={!!shown && more}
        bad={failed}
        onOpen={() => onOpen('output')}
      />
    </View>
  )
}

/** The whole input and output of a call, one tab each, with what is left on the host read when it opens. */
export function ToolLogSheet({
  tab,
  onTab,
  onClose,
  title,
  input,
  output,
  failed,
  read,
}: {
  /** Closed while there is none. */
  tab: LogTab | null
  onTab: (tab: LogTab) => void
  onClose: () => void
  title: string
  input?: string
  output: ToolOutput
  failed: boolean
  /** Reads the whole of an output whose start alone is here. */
  read: (reference: string) => Promise<string | null>
}) {
  const say = useSay()
  const [attempt, setAttempt] = useState(0)
  const references = output.parts.flatMap((part) => (part.more ? [part.more] : [])).join('\n')
  const [loaded, setLoaded] = useState<{ references: string; attempt: number; text: string | null } | null>(null)
  const open = tab !== null
  useEffect(() => {
    if (!open || !references) return
    let active = true
    void readToolLog(output.parts, read).then((text) => {
      if (active) setLoaded({ references, attempt, text })
    })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the references name the parts; a redraw is not another read
  }, [open, references, attempt])
  const answer = loaded?.references === references && loaded.attempt === attempt ? loaded : null
  const start = useMemo(() => toolOutputText(output.parts), [output.parts])
  const complete = !references || typeof answer?.text === 'string'
  return (
    <Sheet open={open} onClose={onClose} title={title} presentation="screen" scroll={false}>
      <LogBody
        tab={tab ?? 'output'}
        onTab={onTab}
        input={input}
        output={answer?.text ?? start}
        complete={complete}
        failed={failed}
        empty={say('No output')}
        notice={
          !complete ? (
            <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
              <T size={font.caption} tone="muted" style={{ flex: 1 }}>
                {say(answer ? 'The rest of this output could not be loaded.' : 'Loading the rest…')}
              </T>
              {answer ? (
                <LogAction label={say('Try again')} onPress={() => setAttempt((attempts) => attempts + 1)} />
              ) : null}
            </View>
          ) : output.shortened ? (
            <T size={font.caption} tone="muted">
              {say('Only a shortened copy of this output was saved.')}
            </T>
          ) : null
        }
      />
    </Sheet>
  )
}

/** How close to its end a log counts as being read there, so new output keeps it in view. */
const END_SLACK = 40

/** A call's output and input, one tab each, filling the sheet it is in. Only the rows on screen are drawn. */
export function LogBody({
  tab,
  onTab,
  input,
  output,
  complete,
  failed,
  follow = false,
  empty,
  header,
  notice,
  onLink,
  children,
}: {
  tab: LogTab
  onTab: (tab: LogTab) => void
  input?: string
  output: string
  /** Everything there is to show is here, so it can be counted and copied as the whole. */
  complete: boolean
  failed: boolean
  /** Output is still arriving: the log opens at its end and stays there until the person scrolls up. */
  follow?: boolean
  /** Said in place of an output that is empty. */
  empty: string
  header?: ReactNode
  /** About the output alone, such as what could not be loaded. */
  notice?: ReactNode
  /** A web address or file path tapped in the output. */
  onLink?: (kind: TerminalLinkKind, text: string) => void
  /** What sits under the log, such as Stop. */
  children?: ReactNode
}) {
  const say = useSay()
  const { c, textSize } = useTheme()
  const { width, fontScale } = useWindowDimensions()
  const wrap = useLogWrap()
  const list = useRef<FlatList>(null)
  const atEnd = useRef(true)
  const showing = tab === 'input' && input ? 'input' : 'output'
  const text = showing === 'input' ? input! : output
  const rows = useMemo(() => logRows(text), [text])
  const count = rows.reduce((last, row) => row.line ?? last, 0)
  const whole = showing === 'input' || complete
  const size = font.caption * TEXT_SCALE[textSize] * fontScale
  const gutter = Math.ceil(size * 0.62 * Math.max(2, String(count).length))
  // Wide enough for the longest row: its characters are not measured, so wide ones (such as Chinese) count as two.
  const longest = useMemo(
    () =>
      wrap
        ? 0
        : rows.reduce(
            (most, row) => Math.max(most, row.text.length + (row.text.match(/[^\x20-\x7e]/g)?.length ?? 0)),
            0,
          ),
    [rows, wrap],
  )
  const frame = width - space.l * 2
  const following = follow && showing === 'output'
  const lines = (
    <FlatList
      ref={list}
      data={rows}
      key={showing}
      keyExtractor={(_row, index) => String(index)}
      initialNumToRender={40}
      windowSize={9}
      scrollEventThrottle={100}
      onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
        atEnd.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - END_SLACK
      }}
      onContentSizeChange={() => {
        if (following && atEnd.current) list.current?.scrollToEnd({ animated: false })
      }}
      style={{ width: wrap ? undefined : Math.max(frame, Math.ceil(longest * size * 0.66) + gutter + space.l * 2) }}
      contentContainerStyle={{ padding: space.m }}
      ListEmptyComponent={
        empty ? (
          <T size={font.caption} tone="muted">
            {empty}
          </T>
        ) : undefined
      }
      renderItem={({ item }) => (
        <View style={{ flexDirection: 'row', gap: space.m }}>
          <T
            size={font.caption}
            mono
            tone="placeholder"
            accessibilityElementsHidden
            importantForAccessibility="no"
            style={{ width: gutter, textAlign: 'right' }}
          >
            {item.line ?? ''}
          </T>
          <T
            size={font.caption}
            mono
            tone={failed && showing === 'output' ? 'bad' : 'soft'}
            style={{ flex: wrap ? 1 : undefined }}
          >
            {showing === 'output' && onLink ? linked(item.text, onLink) : item.text || ' '}
          </T>
        </View>
      )}
    />
  )
  return (
    <View
      style={{
        flex: 1,
        paddingHorizontal: space.l,
        paddingTop: space.s,
        paddingBottom: space.m,
        gap: space.m,
      }}
    >
      {header}
      {input ? (
        <Segmented
          value={showing}
          onChange={(next) => {
            // Each tab is a list of its own, which opens where a new one does.
            atEnd.current = true
            onTab(next)
          }}
          options={[
            { key: 'output', label: say('Output') },
            { key: 'input', label: say('Input') },
          ]}
        />
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.l }}>
        <T size={font.caption} tone="muted" style={{ flex: 1 }}>
          {whole && count ? say(count === 1 ? '1 line' : '{0} lines', { 0: count }) : ''}
        </T>
        <LogAction label={say('Wrap')} selected={wrap} onPress={() => setLogWrap(!wrap)} />
        {/* Copying waits for the whole, so half a log is never pasted as all of it. */}
        <LogAction label={say('Copy')} disabled={!whole || !text} onPress={() => void copyText(text)} />
      </View>
      {showing === 'output' ? notice : null}
      <View style={{ flex: 1, backgroundColor: c.code, borderRadius: radius.m, overflow: 'hidden' }}>
        {wrap ? (
          lines
        ) : (
          <ScrollView horizontal key={showing}>
            {lines}
          </ScrollView>
        )}
      </View>
      {children}
    </View>
  )
}

/** A row's text with its web addresses and file paths to tap. */
function linked(text: string, onLink: (kind: TerminalLinkKind, text: string) => void): ReactNode {
  const links = extractTerminalLinks(text)
  if (!links.length) return text || ' '
  const parts: ReactNode[] = []
  let from = 0
  for (const link of links) {
    if (link.start < from) continue
    parts.push(text.slice(from, link.start))
    parts.push(
      <T
        key={link.start}
        size={font.caption}
        mono
        tone="accent"
        accessibilityRole="link"
        onPress={() => onLink(link.kind, link.text)}
      >
        {text.slice(link.start, link.end)}
      </T>,
    )
    from = link.end
  }
  parts.push(text.slice(from))
  return parts
}

export function LogAction({
  label,
  selected,
  disabled = false,
  onPress,
}: {
  label: string
  /** Set on a switch, which says whether it is on. */
  selected?: boolean
  disabled?: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, ...(selected === undefined ? {} : { selected }) }}
      disabled={disabled}
      hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
      onPress={() => {
        tap()
        onPress()
      }}
    >
      <T size={font.caption} weight="600" tone={disabled || selected === false ? 'muted' : 'accent'}>
        {label}
      </T>
    </Pressable>
  )
}
