import { memo, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Text, View, type ScrollViewInstance } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { Check, Copy, Play } from '../icons'
import { codeBlockLabel, dedentCode } from '@ramu/shared/workspace/codeLanguage'
import { PROSE } from '@ramu/shared/prose'
import { TEXT_SCALE, font, radius, space, useTheme } from '../theme'
import { grammarFor, highlightLines, type Token } from '../runtime/highlight'
import { Button, tap } from './ui'
import { GalleryItem } from './ImageGallery'
import { useRememberedOpen } from './openRows'
import { useFindLine } from './FindTarget'
import { codeLineOf } from '../runtime/findPlace'
import { TouchRow } from './TouchRow'
import { SidewaysScroll } from './SidewaysScroll'
import { SelectableText } from './SelectableText'
import { FileIcon } from './FileIcon'
import { useSay } from '../i18n'
import { runnableCommand } from '@ramu/shared/chat/runnableCommand'
import { useRunCommand } from '../runtime/runCommand'
import { useRowResize } from './useRowResize'

export { grammarFor, highlightLines, type Token }

const DARK: Record<string, string> = {
  keyword: '#569CD6',
  literal: '#569CD6',
  built_in: '#4EC9B0',
  type: '#4EC9B0',
  'title.class': '#4EC9B0',
  title: '#DCDCAA',
  'title.function': '#DCDCAA',
  string: '#CE9178',
  'template-tag': '#CE9178',
  number: '#B5CEA8',
  symbol: '#B5CEA8',
  comment: '#6A9955',
  quote: '#6A9955',
  doctag: '#608B4E',
  attr: '#9CDCFE',
  attribute: '#9CDCFE',
  variable: '#9CDCFE',
  'template-variable': '#9CDCFE',
  params: '#9CDCFE',
  property: '#9CDCFE',
  tag: '#569CD6',
  name: '#569CD6',
  'selector-tag': '#D7BA7D',
  'selector-class': '#D7BA7D',
  'selector-id': '#D7BA7D',
  'selector-attr': '#D7BA7D',
  regexp: '#D16969',
  meta: '#C586C0',
  'meta keyword': '#C586C0',
  section: '#569CD6',
  bullet: '#6796E6',
  link: '#3794FF',
  addition: '#B5CEA8',
  deletion: '#CE9178',
}
const LIGHT: Record<string, string> = {
  keyword: '#0000FF',
  literal: '#0000FF',
  built_in: '#267F99',
  type: '#267F99',
  'title.class': '#267F99',
  title: '#795E26',
  'title.function': '#795E26',
  string: '#A31515',
  'template-tag': '#A31515',
  number: '#098658',
  symbol: '#098658',
  comment: '#008000',
  quote: '#008000',
  doctag: '#008000',
  attr: '#001080',
  attribute: '#001080',
  variable: '#001080',
  'template-variable': '#001080',
  params: '#001080',
  property: '#001080',
  tag: '#800000',
  name: '#800000',
  'selector-tag': '#800000',
  'selector-class': '#800000',
  'selector-id': '#800000',
  'selector-attr': '#800000',
  regexp: '#811F3F',
  meta: '#AF00DB',
  'meta keyword': '#AF00DB',
  section: '#0000FF',
  bullet: '#0451A5',
  link: '#0000EE',
  addition: '#098658',
  deletion: '#A31515',
}

/** highlight.js scopes look like "hljs-title function_"; the palette is keyed by "title.function", falling back to "title". */
export function useTokenColor() {
  const { scheme } = useTheme()
  const palette = scheme === 'light' ? LIGHT : DARK
  return (scope?: string) => {
    if (!scope) return undefined
    const [first, ...rest] = scope.replace(/hljs-/g, '').split(/\s+/)
    const sub = rest.map((part) => part.replace(/_$/, '')).find(Boolean)
    return (sub && palette[`${first}.${sub}`]) ?? palette[first!]
  }
}

/** One line of highlighted tokens, as nested Text so it sits inside any Text (and keeps the line's own font). */
export const CodeTokens = memo(function CodeTokens({ tokens }: { tokens: Token[] }): ReactNode {
  const color = useTokenColor()
  const { c } = useTheme()
  return tokens.map((token, index) => {
    const tint = color(token.scope)
    const italic = token.scope?.includes('comment') || token.scope?.includes('emphasis')
    const bold = token.scope?.includes('strong')
    return tint || italic || bold || token.mark ? (
      <Text
        key={index}
        style={{
          color: tint,
          fontStyle: italic ? 'italic' : undefined,
          fontWeight: bold ? '600' : undefined,
          backgroundColor: token.mark ? (token.mark === 'current' ? c.mark : c.accentSoft) : undefined,
        }}
      >
        {token.text}
      </Text>
    ) : (
      token.text
    )
  })
})

/**
 * A longer block shows its first lines and a "Show all" control. A thread full of generated code otherwise mounts every
 * line of every block at once, which is what made long threads slow to open, and scrolls past screens of code.
 */
const COLLAPSE_OVER = 24
const COLLAPSED_LINES = 14

/**
 * A fenced code block in chat output: a header naming the file, a lone path or the language with its file icon, a copy
 * button that says what it did, and the code without the indentation it inherited from a list.
 */
export function CodeBlock({
  source: raw,
  hint,
  size,
  lineHeight,
  find,
  writing,
}: {
  source: string
  /** Its closing fence is not written yet. */
  writing?: boolean
  /** The occurrence in this block a find is on, to show and measure its line. */
  find?: { query: string; nth: number }
  hint?: string
  /** The reply's code size and line height (`proseMetrics`), so the block follows the in-app text size with the text. */
  size?: number
  lineHeight?: number
}) {
  const { c, textSize } = useTheme()
  const codeSize = size ?? Math.round(font.control * TEXT_SCALE[textSize])
  const codeLineHeight = lineHeight ?? Math.round(codeSize * PROSE.reply.codeLeading)
  const say = useSay()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  const source = useMemo(() => dedentCode(raw), [raw])
  const header = codeBlockLabel(source, hint)
  // In a thread, a shell block runs in its terminal; elsewhere it is only shown.
  const runCommand = useRunCommand()
  const command = runCommand ? runnableCommand(source, hint) : null
  const total = useMemo(() => source.split('\n').length, [source])
  // Named by its message and first lines, which stay as the rest is written.
  const row = useContext(GalleryItem)
  const [expanded, setExpanded] = useRememberedOpen(
    row && `code:${row}:${source.split('\n', 2).join('\n').slice(0, 80)}`,
  )
  // A block seen being written keeps every line it reached before folding, so it never shrinks under the reader.
  const [seenWritten] = useState(!!writing)
  const foldedLines = seenWritten ? COLLAPSE_OVER : COLLAPSED_LINES
  const found = useMemo(() => (find ? codeLineOf(source, find.query, find.nth) : null), [source, find])
  // A match past the lines shown opens the block.
  const collapsed = total > COLLAPSE_OVER && !expanded && !(found && found.line >= foldedLines)
  useRowResize(collapsed, !collapsed, 'foot')
  const { ref: lineRef, measure: measureLine } = useFindLine(!!found, () =>
    found ? { top: found.line * codeLineHeight, height: codeLineHeight } : null,
  )
  const sideways = useRef<ScrollViewInstance>(null)
  useEffect(() => {
    // A mono character is about 0.6 of its size, near enough to bring a word far along a line into view.
    if (found) sideways.current?.scrollTo({ x: Math.max(0, (found.column - 12) * codeSize * 0.6), animated: false })
  }, [found?.line, found?.column, codeSize]) // eslint-disable-line react-hooks/exhaustive-deps -- only a new place
  // Only what is shown is highlighted; the grammar is still chosen from the whole block.
  const shown = useMemo(
    () => (collapsed ? source.split('\n').slice(0, foldedLines).join('\n') : source),
    [collapsed, source, foldedLines],
  )
  const lines = useMemo(() => highlightLines(shown, grammarFor(source, hint)), [shown, source, hint])
  const copy = () => {
    tap()
    void Clipboard.setStringAsync(source).then(() => setCopied(true))
  }
  const code = (
    <SelectableText style={{ fontFamily: font.mono, fontSize: codeSize, lineHeight: codeLineHeight, color: c.text }}>
      {lines
        ? lines.map((line, index) => (
            <Text key={index}>
              {index ? '\n' : ''}
              <CodeTokens tokens={line} />
            </Text>
          ))
        : shown}
    </SelectableText>
  )
  return (
    <View
      style={{
        borderRadius: radius.m,
        backgroundColor: c.code,
        borderWidth: 0.5,
        borderColor: c.line,
        overflow: 'hidden',
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s,
          paddingLeft: space.m,
          paddingRight: space.xs,
          height: 36,
          backgroundColor: c.fill,
        }}
      >
        <FileIcon path={header.icon} size={14} />
        <Text
          accessibilityLabel={header.title}
          style={{ flex: 1, color: c.text2, fontSize: font.caption, fontWeight: '500' }}
          numberOfLines={1}
          ellipsizeMode="middle"
        >
          {header.label === 'Path' || header.label === 'Text' ? say(header.label) : header.label}
        </Text>
        {command && runCommand ? (
          <Button
            kind="ghost"
            size="sm"
            icon={Play}
            title={say('Run')}
            accessibilityLabel={say('Run in terminal')}
            onPress={() => {
              tap()
              runCommand(command)
            }}
          />
        ) : null}
        <Button
          kind="ghost"
          size="sm"
          icon={copied ? Check : Copy}
          title={say(copied ? 'Copied' : 'Copy')}
          accessibilityLabel={say(copied ? 'Copied' : 'Copy code')}
          onPress={copy}
        />
      </View>
      {/* Code never wraps: a long line scrolls sideways, keeping its indentation readable. */}
      <SidewaysScroll
        ref={sideways}
        showsHorizontalScrollIndicator
        nestedScrollEnabled
        directionalLockEnabled
        contentContainerStyle={{ paddingHorizontal: space.m, paddingVertical: space.m }}
      >
        <View ref={lineRef} collapsable={false} onLayout={found ? measureLine : undefined}>
          {found ? (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: found.line * codeLineHeight,
                height: codeLineHeight,
                backgroundColor: c.mark,
              }}
            />
          ) : null}
          {code}
        </View>
      </SidewaysScroll>
      {total > COLLAPSE_OVER ? (
        <TouchRow
          height={36}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => {
            tap()
            setExpanded((open) => !open)
          }}
          style={(pressed) => ({
            minHeight: 36,
            justifyContent: 'center',
            paddingHorizontal: space.m,
            borderTopWidth: 0.5,
            borderTopColor: c.line,
            backgroundColor: pressed ? c.pressed : 'transparent',
          })}
        >
          <Text style={{ color: c.accent, fontSize: font.caption, fontWeight: '500' }}>
            {expanded ? say('Show fewer lines') : say('Show all {0} lines', { 0: total })}
          </Text>
        </TouchRow>
      ) : null}
    </View>
  )
}
