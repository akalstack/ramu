import { Children, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { FlatList, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native'
import {
  ASKED_LINES,
  failureText,
  logRows,
  PRINTED_LINES,
  showAllLabel,
  toolOutputLines,
  toolOutputText,
  toolPreview,
  type ToolAsk,
  type ToolOutput,
  type ToolPreview,
} from '@ramu/shared/chat/toolLog'
import { extractTerminalLinks, type TerminalLinkKind } from '@ramu/shared/workspace/terminalLinks'
import { useSay } from '../i18n'
import { copyText } from '../runtime/feedback'
import { setLogWrap, useLogWrap } from '../runtime/logWrap'
import { readToolLog } from '../runtime/toolLog'
import { CodeTokens, highlightLines } from './Code'
import { font, radius, space, TEXT_SCALE, useTheme } from '../theme'
import { Segmented, Sheet, T, tap } from './ui'

export type LogTab = 'output' | 'input'

/** The fields a call shows before Show all, and about what two lines of one hold. */
const FIELDS = 4
const FIELD_CHARACTERS = 60

/** The room inside each part of an opened call; what is around the whole block is larger. */
const PART = { paddingHorizontal: space.m, paddingVertical: space.s } as const

/**
 * What an opened call shows, in one box under its row: its parts one under another, a hairline between them and
 * nothing outside it. Empty parts take no room.
 */
export function ToolBlock({ empty, children }: { empty: string; children: ReactNode }) {
  const { c } = useTheme()
  const shown = Children.toArray(children)
  return (
    <View
      style={{
        marginTop: space.xs,
        marginBottom: space.l,
        borderWidth: 1,
        borderColor: c.line,
        borderRadius: radius.row,
        overflow: 'hidden',
      }}
    >
      {shown.length ? (
        shown.map((part, index) => (
          <View key={index} style={index ? { borderTopWidth: 1, borderTopColor: c.line2 } : undefined}>
            {part}
          </View>
        ))
      ) : (
        <T size={font.caption} tone="text2" style={PART}>
          {empty}
        </T>
      )}
    </View>
  )
}

/** A part drawn by its own component, with the room every part has. */
export function ToolPart({ children }: { children: ReactNode }) {
  return <View style={PART}>{children}</View>
}

/** The one control under a cut part. It opens the whole of it. */
export function ShowAll({ label, hint, onPress }: { label: string; hint?: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={() => {
        tap()
        onPress()
      }}
      style={({ pressed }) => ({
        minHeight: 44,
        justifyContent: 'center',
        paddingHorizontal: space.m,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <T size={font.caption} weight="600" tone="accent">
        {label}
      </T>
    </Pressable>
  )
}

/**
 * The start of a command or an output. Its lines stay as they were and scroll sideways as one piece; sentences wrap. A
 * long press copies the whole.
 */
function LogPart({
  label,
  preview,
  command = false,
  failed = false,
  onCopy,
  onOpen,
}: {
  /** What this part is, for a screen reader; nothing on screen says it. */
  label: string
  preview: ToolPreview
  /** Coloured, with the prompt before it. */
  command?: boolean
  failed?: boolean
  onCopy: () => void
  onOpen: () => void
}) {
  const say = useSay()
  const tokens = useMemo(() => (command ? highlightLines(preview.text, 'bash') : null), [command, preview.text])
  const text = (
    <T
      size={font.caption}
      mono
      tone={failed ? 'bad' : command ? 'text' : 'text2'}
      accessibilityLabel={`${label}. ${preview.text}`}
      accessibilityActions={[{ name: 'copy', label: say('Copy') }]}
      onAccessibilityAction={onCopy}
      onLongPress={() => {
        tap()
        onCopy()
      }}
      style={preview.prose ? undefined : { flexShrink: 0 }}
    >
      {tokens
        ? tokens.map((line, index) => (
            <Text key={index}>
              {index ? '\n' : ''}
              <CodeTokens tokens={line} />
            </Text>
          ))
        : preview.text}
    </T>
  )
  return (
    <>
      {preview.prose ? (
        <View style={PART}>{text}</View>
      ) : (
        <ScrollView
          horizontal
          // Only a sideways pull on text wider than the box moves it, so the thread scrolls under a finger here too.
          directionalLockEnabled
          nestedScrollEnabled
          alwaysBounceHorizontal={false}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ ...PART, gap: space.s }}
        >
          {command ? (
            <T size={font.caption} mono tone="text2" accessibilityElementsHidden importantForAccessibility="no">
              $
            </T>
          ) : null}
          {text}
        </ScrollView>
      )}
      {preview.cut ? (
        <ShowAll label={showAllLabel(preview, say)} hint={say('Show all of {0}', { 0: label })} onPress={onOpen} />
      ) : null}
    </>
  )
}

/** The fields a call was given, two lines of each. */
function FieldsPart({ fields, onOpen }: { fields: ToolAsk['fields']; onOpen: () => void }) {
  const say = useSay()
  const shown = fields.slice(0, FIELDS).map(({ name, value }) => ({ name, value, short: toolPreview(value, 2) }))
  const cut = fields.length > FIELDS || shown.some(({ value, short }) => short.cut || value.length > FIELD_CHARACTERS)
  return (
    <>
      <View style={{ ...PART, gap: space.xs }}>
        {shown.map(({ name, value, short }) => (
          <View key={name} style={{ flexDirection: 'row', gap: space.m }}>
            <T size={font.caption} tone="text2" numberOfLines={2} style={{ width: 88 }}>
              {name}
            </T>
            <T size={font.caption} numberOfLines={2} copyable={value} style={{ flex: 1 }}>
              {short.text}
            </T>
          </View>
        ))}
      </View>
      {cut ? (
        <ShowAll label={say('Show all')} hint={say('Show all of {0}', { 0: say('Input') })} onPress={onOpen} />
      ) : null}
    </>
  )
}

/**
 * What a call was given and what it returned, as parts of its block, each cut to a few lines. A failure shows how
 * it ended rather than how it began, in the error colour; a call that returned nothing has no part for it.
 */
export function toolLogParts({
  ask,
  output,
  summary,
  failed,
  say,
  onCopy,
  onOpen,
}: {
  ask?: ToolAsk
  output: ToolOutput
  /** A failure's own short text: its exit code and end, which say more than the start of a long log. */
  summary?: string
  failed: boolean
  say: (text: string) => string
  onCopy: (tab: LogTab) => void
  onOpen: (tab: LogTab) => void
}): ReactNode[] {
  const start = toolOutputText(output.parts)
  const lines = output.shortened ? null : toolOutputLines(output.parts)
  const part = (tab: LogTab, preview: ToolPreview, look: { command?: boolean; failed?: boolean } = {}) => (
    <LogPart
      key={tab}
      label={say(tab === 'input' ? 'Input' : 'Output')}
      preview={preview}
      {...look}
      onCopy={() => onCopy(tab)}
      onOpen={() => onOpen(tab)}
    />
  )
  const words = failed && summary ? failureText(summary) : ''
  const returned = words
    ? { ...toolPreview(words, PRINTED_LINES, lines), cut: words !== start.trim() }
    : toolPreview(start, PRINTED_LINES, lines)
  const given = ask?.command ?? ask?.text
  const asked = [
    !!given &&
      part('input', toolPreview(given, ASKED_LINES, undefined, ask?.command !== undefined ? false : undefined), {
        command: ask?.command !== undefined,
      }),
    !!ask?.fields.length && <FieldsPart key="fields" fields={ask.fields} onOpen={() => onOpen('input')} />,
  ]
  const printed = !!returned.text.trim() && part('output', returned, { failed })
  return [...asked, printed]
}

/** The whole input and output of a call, one tab each, with what is left on the host read when it opens. */
export function ToolLogSheet({
  tab,
  onTab,
  onClose,
  title,
  input,
  output,
  read,
}: {
  /** Closed while there is none. */
  tab: LogTab | null
  onTab: (tab: LogTab) => void
  onClose: () => void
  title: string
  input?: string
  output: ToolOutput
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
        empty={say('No output')}
        notice={
          !complete ? (
            <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
              <T size={font.caption} tone="text2" style={{ flex: 1 }}>
                {say(answer ? 'The rest of this output could not be loaded.' : 'Loading the rest…')}
              </T>
              {answer ? (
                <LogAction label={say('Try again')} onPress={() => setAttempt((attempts) => attempts + 1)} />
              ) : null}
            </View>
          ) : output.shortened ? (
            <T size={font.caption} tone="text2">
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
          <T size={font.caption} tone="text2">
            {empty}
          </T>
        ) : undefined
      }
      renderItem={({ item }) => (
        <View style={{ flexDirection: 'row', gap: space.m }}>
          <T
            size={font.caption}
            mono
            tone="text3"
            accessibilityElementsHidden
            importantForAccessibility="no"
            style={{ width: gutter, textAlign: 'right' }}
          >
            {item.line ?? ''}
          </T>
          <T size={font.caption} mono tone="text2" style={{ flex: wrap ? 1 : undefined }}>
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
        <T size={font.caption} tone="text2" style={{ flex: 1 }}>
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
      <T size={font.caption} weight="600" tone={disabled || selected === false ? 'text2' : 'accent'}>
        {label}
      </T>
    </Pressable>
  )
}
