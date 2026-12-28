import { Children, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { FlatList, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native'
import {
  commandSections,
  fieldLanguage,
  fileLanguage,
  inputSections,
  MAX_TOOL_COLOR,
  textLanguage,
} from '@ramu/shared/chat/toolLanguage'
import {
  ASKED_LINES,
  diffLines,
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
import { highlightRead, highlightSections, type Token } from '../runtime/highlight'
import { CodeTokens } from './Code'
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

/** Lines of tokens as the text they are. */
function ColoredLines({ lines }: { lines: Token[][] }) {
  return lines.map((line, index) => (
    <Text key={index}>
      {index ? '\n' : ''}
      <CodeTokens tokens={line} />
    </Text>
  ))
}

/** What an output is in, where that is certain: a file that was read, JSON or a diff. */
type OutputKind = { file: string } | { language: string } | undefined
function outputKind(text: string, file: string | undefined): OutputKind {
  const read = file && fileLanguage(file)
  if (read) return { file: read }
  const language = textLanguage(text) ?? (diffLines(text).size ? 'diff' : undefined)
  return language ? { language } : undefined
}
const colorOutput = (text: string, kind: OutputKind) =>
  !kind
    ? null
    : 'file' in kind
      ? highlightRead(text, kind.file)
      : highlightSections([{ text, language: kind.language }])

/**
 * The start of a command or an output. Its lines stay as they were and scroll sideways as one piece; sentences wrap. A
 * long press copies the whole.
 */
function LogPart({
  label,
  preview,
  command = false,
  failed = false,
  color,
  onCopy,
  onOpen,
}: {
  /** What this part is, for a screen reader; nothing on screen says it. */
  label: string
  preview: ToolPreview
  /** With the prompt before it. */
  command?: boolean
  failed?: boolean
  /** The colours of the text shown; without it, or where it finds none, the text stays plain. */
  color?: (text: string) => Token[][] | null
  onCopy: () => void
  onOpen: () => void
}) {
  const say = useSay()
  // eslint-disable-next-line react-hooks/exhaustive-deps -- how to colour follows from the text and what part it is
  const tokens = useMemo(() => color?.(preview.text) ?? null, [preview.text, !!color])
  const text = (
    <T
      size={font.caption}
      mono
      tone={failed ? 'bad' : command || tokens ? 'text' : 'text2'}
      accessibilityLabel={`${label}. ${preview.text}`}
      accessibilityActions={[{ name: 'copy', label: say('Copy') }]}
      onAccessibilityAction={onCopy}
      onLongPress={() => {
        tap()
        onCopy()
      }}
      style={preview.prose ? undefined : { flexShrink: 0 }}
    >
      {tokens ? <ColoredLines lines={tokens} /> : preview.text}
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
function FieldsPart({
  fields,
  tool,
  file,
  onOpen,
}: {
  fields: ToolAsk['fields']
  tool: string
  file?: string
  onOpen: () => void
}) {
  const say = useSay()
  const shown = useMemo(
    () =>
      fields.slice(0, FIELDS).map((field) => {
        const short = toolPreview(field.value, 2)
        const language = fieldLanguage(field, fields, tool, file)
        const sections = language === 'sh' ? commandSections(short.text) : [{ text: short.text, language }]
        return { ...field, short, code: !!language, tokens: language ? highlightSections(sections) : null }
      }),
    [fields, tool, file],
  )
  const cut = fields.length > FIELDS || shown.some(({ value, short }) => short.cut || value.length > FIELD_CHARACTERS)
  return (
    <>
      <View style={{ ...PART, gap: space.xs }}>
        {shown.map(({ name, value, short, code, tokens }) => (
          <View key={name} style={{ flexDirection: 'row', gap: space.m }}>
            <T size={font.caption} tone="text2" numberOfLines={2} style={{ width: 88 }}>
              {name}
            </T>
            <T size={font.caption} mono={code} numberOfLines={2} copyable={value} style={{ flex: 1 }}>
              {tokens ? <ColoredLines lines={tokens} /> : short.text}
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
  tool = '',
  file,
  read = false,
  output,
  summary,
  failed,
  say,
  onCopy,
  onOpen,
}: {
  ask?: ToolAsk
  /** The tool's name, which may say what language its code is in. */
  tool?: string
  /** The file the call names. */
  file?: string
  /** The output is that file, as the agent read it. */
  read?: boolean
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
  const part = (
    tab: LogTab,
    preview: ToolPreview,
    look: { command?: boolean; failed?: boolean; color?: (text: string) => Token[][] | null },
  ) => (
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
  const kind = failed ? undefined : outputKind(start, read ? file : undefined)
  const returned = words
    ? { ...toolPreview(words, PRINTED_LINES, lines), cut: words !== start.trim() }
    : toolPreview(start, PRINTED_LINES, lines, kind ? false : undefined)
  const given = ask?.command ?? ask?.text
  const shell = ask?.command !== undefined
  const language = !shell && given ? textLanguage(given, tool) : undefined
  const asked = [
    !!given &&
      part('input', toolPreview(given, ASKED_LINES, undefined, shell || language ? false : undefined), {
        command: shell,
        color: shell
          ? (text) => highlightSections(commandSections(text))
          : language
            ? (text) => highlightSections([{ text, language }])
            : undefined,
      }),
    !!ask?.fields.length && (
      <FieldsPart key="fields" fields={ask.fields} tool={tool} file={file} onOpen={() => onOpen('input')} />
    ),
  ]
  const printed =
    !!returned.text.trim() && part('output', returned, { failed, color: kind && ((text) => colorOutput(text, kind)) })
  return [...asked, printed]
}

/** The whole input and output of a call, one tab each, with what is left on the host read when it opens. */
export function ToolLogSheet({
  tab,
  onTab,
  onClose,
  title,
  input,
  ask,
  tool,
  file,
  output,
  read,
}: {
  /** Closed while there is none. */
  tab: LogTab | null
  onTab: (tab: LogTab) => void
  onClose: () => void
  title: string
  input?: string
  ask?: ToolAsk
  /** The tool's name, and the file it read. */
  tool?: string
  file?: string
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
        ask={ask}
        tool={tool}
        file={file}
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
  ask,
  tool,
  file,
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
  /** What Copy copies; `ask` says how it is laid out and coloured. */
  input?: string
  ask?: ToolAsk
  tool?: string
  /** The file the output is, as the agent read it. */
  file?: string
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
  const text = showing === 'input' ? (ask?.source ? ask.text! : input!) : output
  const tokens = useMemo(() => {
    if (text.length > MAX_TOOL_COLOR) return null
    const lines = text.replace(/\r\n?/g, '\n')
    if (showing === 'input') return highlightSections(inputSections(lines, ask?.command, tool))
    // Links are drawn instead of colours, and an output still arriving says nothing certain about the whole.
    return complete && !follow && !onLink ? colorOutput(lines, outputKind(lines, file)) : null
  }, [text, showing, ask?.command, tool, file, complete, follow, onLink])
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
      renderItem={({ item, index }) => {
        // A line cut over several rows stays plain, as its colours are for the whole of it.
        const next = rows[index + 1]
        const colors = item.line && (!next || next.line) ? tokens?.[item.line - 1] : undefined
        return (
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
            <T size={font.caption} mono tone={colors ? 'text' : 'text2'} style={{ flex: wrap ? 1 : undefined }}>
              {colors?.length ? (
                <CodeTokens tokens={colors} />
              ) : showing === 'output' && onLink ? (
                linked(item.text, onLink)
              ) : (
                item.text || ' '
              )}
            </T>
          </View>
        )
      }}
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
        <LogAction
          label={say('Copy')}
          disabled={!whole || !text}
          onPress={() => void copyText(showing === 'input' ? input! : text)}
        />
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
