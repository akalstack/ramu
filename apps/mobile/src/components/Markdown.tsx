import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { Image, StyleSheet, Text, View, type TextStyle } from 'react-native'
import { openLink } from '../runtime/feedback'
import { openLinkMenu, openWebLink } from '../runtime/linkMenu'
import { linkHold } from './LinkMenu'
import { ReferenceBadge } from './ReferenceChip'
export { ReferenceBadge } from './ReferenceChip'
import { CodeBlock } from './Code'
import { Arrive } from './Motion'
import { SettlingContext, useReveal } from './settling'
import { parseBlocks, splitLongParagraph, type Block } from '../runtime/markdown'
import { chatReferences, threadLinkTaskId } from '@ramu/shared/chat/chatReferences'
import { draftChip, skillChip } from '@ramu/shared/chat/referenceChip'
import { inlineCodeFileLink, localFileLink } from '@ramu/shared/workspace/fileLinks'
import { fileLinkLook, type FileLinkChecks } from '@ramu/shared/workspace/fileLinkChecks'
import { TEXT_SCALE, font, radius, useTheme } from '../theme'
import type { ProseDensity } from '@ramu/shared/prose'
import { phoneProse, type PhoneProse } from '../runtime/prose'
import { knownRatio, rememberRatio } from '../runtime/imageRatio'
import { ImagePreview } from './ImagePreview'
import { NativeMarkdown, TextMarkContext, nativeMarkdown } from './NativeMarkdown'
import { markSource } from '../runtime/textMark'
import { useFindLine, useFindTarget } from './FindTarget'
import { partHolding, sourceThrough } from '../runtime/findPlace'
import {
  QUOTE_SCHEME,
  markdownFileHrefs,
  holdPartial,
  nativeMarkdownSource,
  splitCodeFences,
} from '../runtime/nativeMarkdownSource'
import { SidewaysScroll } from './SidewaysScroll'
import { SmoothImage } from './SmoothImage'

// Markdown on the phone. The native Markdown view (NativeMarkdown) draws it in every app build, with native selection and
// its menu; the block renderer below draws it where that view does not exist (the web build), from React Native parts,
// since shared's react-markdown renderer depends on the DOM.

/** What a tapped reference does. The chat screen provides it; without one, references still render as badges. */
export interface ReferenceActions {
  openFile(href: string): void
  /** Shows what a skill a message names does, with a way to open its SKILL.md; absent where there is no host. */
  openSkill?(name: string): void
  openUrl(url: string): void
  /** Offers where else a long-pressed web link opens, and copying it. */
  linkMenu?(url: string): void
  /** Opens a thread a message names, on the host of the message; absent where there is no thread to go to. */
  openThread?(taskId: string): void
  /** Whether a thread a message names is a project, whose chip shows a project's mark. */
  isProject?(taskId: string): boolean
  /** Opens a pull request a message names in the app's own view, or on its service when the host does not list it. */
  openPullRequest?(url: string): void
  /** Opens the `index`th quote of the sent message being drawn in full; provided by that message. */
  openQuote?(index: number): void
  /** The whole of a tool output whose start alone is in the thread, by its reference. */
  toolText?(reference: string): Promise<string | null>
  /** A workspace image path to something drawable (a data URL fetched from the computer). */ image?(
    href: string,
  ): Promise<string | null>
  /** Asks the host which paths a reply names open anything, so only those read as links. */
  linkChecks?: FileLinkChecks
  /** Whether a path in the message being drawn reads as a link; set by that message from `linkChecks`. */
  linked?(href: string): boolean
}
export const ReferenceContext = createContext<ReferenceActions>({
  openFile: () => {},
  openUrl: (url) => openWebLink(url, {}, (web) => void openLink(web)),
})
const holdLink = (actions: ReferenceActions, url: string) => () => (actions.linkMenu ?? openLinkMenu)(url)

/**
 * The reading scale of the Markdown being drawn. A nested block (a quote) keeps its message's scale; every message
 * names its own density.
 */
const ProseContext = createContext<PhoneProse | null>(null)
const DEFAULT_PROSE = phoneProse('reply', 1, font)
const useProse = () => useContext(ProseContext) ?? DEFAULT_PROSE

/** How tall a picture may draw: a reply's, or less where a card holds it, so what follows stays in reach. */
const PictureHeightContext = createContext(420)

/** Plain prose with explicit references (`@file`, `$skill`) turned into badges. */
function prose(text: string, actions: ReferenceActions) {
  return chatReferences(text).map((part, index) =>
    part.kind === 'text' ? (
      part.text
    ) : part.kind === 'skill' ? (
      <ReferenceBadge key={index} chip={skillChip(part.target)} />
    ) : (
      <ReferenceBadge
        key={index}
        chip={draftChip({ kind: 'file', label: part.target, target: part.target })}
        onPress={() => actions.openFile(part.target)}
      />
    ),
  )
}

/** Inline code as on desktop: smaller mono text in body colour on a small rounded tint. */
function InlineCode({ code, c }: { code: string; c: ReturnType<typeof useTheme>['c'] }) {
  const prose = useProse()
  return (
    <Text
      style={{
        fontFamily: font.mono,
        fontSize: prose.code,
        color: c.text,
        backgroundColor: c.fill,
        borderRadius: radius.xs,
        // Compact vertical padding keeps wrapped chips from crowding adjacent lines, matching desktop.
        paddingHorizontal: Math.round(prose.code * 0.38),
        paddingVertical: Math.round(prose.code * 0.1),
      }}
    >
      {code}
    </Text>
  )
}

// Inline marks, earliest first: code, bold, strike, links, bare URLs, then italics (which must not start inside a word).
const INLINE =
  /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\[[^\]\n]+\]\([^)\s]+\)|<https?:\/\/[^>\s]+>|https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]|\*[^*\s](?:[^*\n]*[^*\s])?\*|\b_[^_\s](?:[^_\n]*[^_\s])?_\b)/g

function inline(
  text: string,
  key: string,
  c: ReturnType<typeof useTheme>['c'],
  actions: ReferenceActions,
): ReactNode[] {
  return text
    .split(INLINE)
    .filter(Boolean)
    .map((p, i) => {
      const k = `${key}-${i}`
      if (p.startsWith('`') && p.endsWith('`') && p.length > 1) {
        // Agents name files in backticks more often than as links; a path there opens like a linked file.
        const path = inlineCodeFileLink(p.slice(1, -1))
        if (path && (actions.linked?.(path) ?? true))
          return (
            <ReferenceBadge
              key={k}
              chip={draftChip({ kind: 'file', label: path, target: path })}
              onPress={() => actions.openFile(path)}
            />
          )
        return <InlineCode key={k} code={p.slice(1, -1)} c={c} />
      }
      if (((p.startsWith('**') && p.endsWith('**')) || (p.startsWith('__') && p.endsWith('__'))) && p.length > 4)
        return (
          <Text key={k} style={{ fontWeight: '600', color: c.text }}>
            {inline(p.slice(2, -2), k, c, actions)}
          </Text>
        )
      if (p.startsWith('~~') && p.endsWith('~~') && p.length > 4)
        return (
          <Text key={k} style={{ textDecorationLine: 'line-through', color: c.text2 }}>
            {inline(p.slice(2, -2), k, c, actions)}
          </Text>
        )
      if (((/^\*[^*]/.test(p) && p.endsWith('*')) || (/^_[^_]/.test(p) && p.endsWith('_'))) && p.length > 2)
        return (
          <Text key={k} style={{ fontStyle: 'italic' }}>
            {inline(p.slice(1, -1), k, c, actions)}
          </Text>
        )
      const link = p.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/)
      const url = link ? link[2]! : /^<https?:\/\//.test(p) ? p.slice(1, -1) : /^https?:\/\//.test(p) ? p : null
      if (url) {
        const label = link ? link[1]! : url
        const thread = threadLinkTaskId(url)
        if (thread)
          return (
            <ReferenceBadge
              key={k}
              chip={{
                kind: 'thread',
                label: label.replace(/\\(.)/g, '$1'),
                title: label,
                target: thread,
                project: !!actions.isProject?.(thread),
              }}
              onPress={() => actions.openThread?.(thread)}
            />
          )
        if (url.startsWith(QUOTE_SCHEME))
          return (
            <ReferenceBadge
              key={k}
              chip={{ kind: 'quote', label: label.replace(/\\(.)/g, '$1'), title: label }}
              onPress={() => actions.openQuote?.(Number(url.slice(QUOTE_SCHEME.length)))}
            />
          )
        if (localFileLink(url) && !/^https?:/i.test(url))
          return !(actions.linked?.(url) ?? true) ? (
            label
          ) : (
            <ReferenceBadge
              key={k}
              chip={{ ...draftChip({ kind: 'file', label, target: url }), label }}
              onPress={() => actions.openFile(url)}
            />
          )
        if (/^https?:\/\//i.test(url))
          return (
            <Text
              key={k}
              onPress={() => actions.openUrl(url)}
              {...linkHold(holdLink(actions, url))}
              accessibilityRole="link"
              style={{ color: c.accent, textDecorationLine: 'underline' }}
            >
              {label}
            </Text>
          )
        return label
      }
      return prose(p, actions)
    })
}

/** A block of text with its inline marks, references and links. On the web this is the browser's selectable text. */
function Inline({ text, style }: { text: string; style?: TextStyle }) {
  const { c } = useTheme()
  const actions = useContext(ReferenceContext)
  const prose = useProse()
  return (
    // iOS dims pressable text while a finger rests on it, which flickers the reply as it scrolls; it keeps its colour.
    <Text
      selectable
      style={[{ color: c.text, fontSize: prose.size, lineHeight: prose.lineHeight }, style]}
      suppressHighlighting
    >
      {inline(text, 'i', c, actions)}
    </Text>
  )
}

/** A picture a message links, by its address or a workspace path, as a small square thumbnail that opens larger. */
export function MarkdownThumbnail({ src, alt }: { src: string; alt: string }) {
  return <MarkdownImage src={src} alt={alt} thumbnail />
}

/** The side of a thumbnail, as on the desktop. */
const THUMBNAIL = 64

function MarkdownImage({ src, alt, thumbnail = false }: { src: string; alt: string; thumbnail?: boolean }) {
  const { c } = useTheme()
  const actions = useContext(ReferenceContext)
  const maxHeight = useContext(PictureHeightContext)
  const remote = /^(https?:|data:image\/)/i.test(src)
  const [uri, setUri] = useState<string | null>(remote ? src : null)
  const [ratio, setRatio] = useState(() => knownRatio(src))
  useEffect(() => {
    if (remote) return
    let alive = true
    void actions
      .image?.(src)
      .then((value) => {
        if (alive) setUri(value)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [src] by design; the values it reads beyond these are current as of that run
  }, [src])
  useEffect(() => {
    if (uri)
      Image.getSize(
        uri,
        (w, h) => {
          const measured = rememberRatio(src, w, h)
          if (measured) setRatio(measured)
        },
        () => {},
      )
  }, [uri, src])
  if (!uri)
    return thumbnail ? (
      <View
        accessibilityLabel={alt}
        style={{ width: THUMBNAIL, height: THUMBNAIL, borderRadius: radius.s, backgroundColor: c.fill }}
      />
    ) : (
      // The frame the picture will fill, so the text under it does not move down when it arrives. Its name shows in it,
      // which is all that stays when the host cannot give the file.
      <View
        style={{
          width: '100%',
          aspectRatio: ratio,
          maxHeight,
          borderRadius: radius.m,
          backgroundColor: c.fill,
          alignItems: 'center',
          justifyContent: 'center',
          padding: 8,
        }}
      >
        <Text numberOfLines={2} style={{ color: c.text2, fontSize: font.control }}>
          {alt || src}
        </Text>
      </View>
    )
  if (thumbnail)
    return (
      <ImagePreview uri={uri} alt={alt}>
        <SmoothImage
          uri={uri}
          accessibilityLabel={alt}
          fit="cover"
          style={{
            width: THUMBNAIL * Math.min(1.75, Math.max(1, ratio)),
            height: THUMBNAIL,
            borderRadius: radius.s,
            backgroundColor: c.fill,
          }}
        />
      </ImagePreview>
    )
  return (
    <ImagePreview uri={uri} alt={alt}>
      <SmoothImage
        uri={uri}
        accessibilityLabel={alt}
        fit="contain"
        style={{ width: '100%', aspectRatio: ratio, maxHeight, borderRadius: radius.m, backgroundColor: c.fill }}
      />
    </ImagePreview>
  )
}

function BlockView({ block }: { block: Block }) {
  const { c } = useTheme()
  const prose = useProse()
  switch (block.kind) {
    case 'code':
      return <CodeBlock source={block.source} hint={block.lang} size={prose.code} lineHeight={prose.codeLineHeight} />
    case 'heading':
      return (
        <Inline
          text={block.text}
          style={{
            ...prose.headings[block.level - 1],
            fontWeight: '600',
            color: c.text,
            marginTop: Math.max(0, prose.headingGap - prose.blockGap),
            marginBottom: -(prose.blockGap - prose.headingBottom),
          }}
        />
      )
    case 'image':
      return <MarkdownImage src={block.src} alt={block.alt} />
    case 'rule':
      return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.line2 }} />
    case 'quote':
      return (
        <View style={{ borderLeftWidth: 2, borderLeftColor: c.line2, paddingLeft: prose.size }}>
          <Markdown text={block.text} muted />
        </View>
      )
    case 'paragraph': {
      const pieces = splitLongParagraph(block.text)
      if (pieces.length === 1) return <Inline text={block.text} />
      return (
        <View>
          {pieces.map((piece, index) => (
            <Inline key={index} text={piece} />
          ))}
        </View>
      )
    }
    case 'list': {
      let counter = 0
      return (
        <View style={{ gap: prose.itemGap }}>
          {block.items.map((item, index) => {
            counter = item.ordered
              ? index && block.items[index - 1]!.ordered && block.items[index - 1]!.depth === item.depth
                ? counter + 1
                : Number.parseInt(item.marker, 10) || 1
              : counter
            const bullet = item.task
              ? item.done
                ? '☑'
                : '☐'
              : item.ordered
                ? `${counter}.`
                : item.depth % 2
                  ? '◦'
                  : '•'
            const depthChanged = index > 0 && block.items[index - 1]!.depth !== item.depth
            return (
              <View
                key={index}
                style={{
                  flexDirection: 'row',
                  paddingLeft: item.depth * 18,
                  ...(depthChanged ? { marginTop: Math.round(prose.itemGap * 0.4) } : null),
                }}
              >
                <Text
                  style={{
                    width: item.ordered ? 26 : 18,
                    color: item.task && item.done ? c.ok : c.text2,
                    fontSize: prose.size,
                    lineHeight: prose.lineHeight,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {bullet}
                </Text>
                <View style={{ flex: 1 }}>
                  <Inline
                    text={item.text}

                    style={item.task && item.done ? { color: c.text2, textDecorationLine: 'line-through' } : undefined}
                  />
                </View>
              </View>
            )
          })}
        </View>
      )
    }
    case 'table': {
      const strip = (text: string) => text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~]/g, '')
      // A column is as wide as its longest line (within limits), so short tables fit and wide ones scroll instead of squeezing.
      const longest = (col: number) =>
        Math.max(
          0,
          ...[block.head, ...block.rows].flatMap((row) =>
            strip(row[col] ?? '')
              .split('\n')
              .map((line) => line.length),
          ),
        )
      const widths = block.head.map((_, col) => Math.min(260, Math.max(72, Math.round(longest(col) * 7.4) + 22)))
      return (
        <View
          style={{
            alignSelf: 'stretch',
            borderRadius: radius.s,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: c.line2,
            overflow: 'hidden',
          }}
        >
          <SidewaysScroll
            nestedScrollEnabled
            directionalLockEnabled
            showsHorizontalScrollIndicator
            contentContainerStyle={{ flexGrow: 1 }}
          >
            <View style={{ flexGrow: 1 }}>
              {[block.head, ...block.rows].map((row, r) => (
                <View
                  key={r}
                  style={{
                    flexDirection: 'row',
                    flexGrow: 1,
                    backgroundColor: r === 0 ? c.fill : r % 2 ? 'transparent' : c.raised2,
                    borderTopWidth: r ? StyleSheet.hairlineWidth : 0,
                    borderTopColor: c.line,
                  }}
                >
                  {block.head.map((_, col) => (
                    <View
                      key={col}
                      style={{
                        width: widths[col],
                        flexGrow: 1,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        borderLeftWidth: col ? StyleSheet.hairlineWidth : 0,
                        borderLeftColor: c.line,
                      }}
                    >
                      <Inline
                        text={row[col] ?? ''}
                        style={{
                          fontSize: prose.small,
                          lineHeight: prose.smallLineHeight,
                          textAlign: block.align[col] ?? 'left',
                          ...(r === 0 ? { fontWeight: '600', color: c.text } : {}),
                        }}
                      />
                    </View>
                  ))}
                </View>
              ))}
            </View>
          </SidewaysScroll>
        </View>
      )
    }
  }
}

/** Agent replies as the desktop renders them: GitHub Markdown with coloured code, tables, lists and badges for references. */
/**
 * The reply is still being written, so its last line may be cut mid-way: an unclosed `code`, **bold**, ~~strike~~ or [link
 * shows as formatted text instead of raw markers. An unclosed fence already runs to the end in the parser.
 */
export function closePartial(text: string): string {
  const lines = text.split('\n')
  if (lines.filter((line) => /^\s*(```|~~~)/.test(line)).length % 2) return text
  let tail = lines[lines.length - 1]!
  if ((tail.match(/`/g)?.length ?? 0) % 2) tail += '`'
  if ((tail.match(/\*\*/g)?.length ?? 0) % 2) tail += '**'
  if ((tail.match(/~~/g)?.length ?? 0) % 2) tail += '~~'
  const open = tail.lastIndexOf('[')
  if (open >= 0 && !tail.slice(open).includes(']')) tail = tail.slice(0, open) + tail.slice(open + 1)
  lines[lines.length - 1] = tail
  return lines.join('\n')
}

/**
 * Says where the line of a find's match is: the message up to that word is drawn once more, unseen, at the same width,
 * and its height is where the line ends. The native view tells no positions of its own.
 */
function FindProbe({
  through,
  prose,
  actions,
  children,
}: {
  through: string | null
  prose: PhoneProse
  actions: ReferenceActions
  children: ReactNode
}) {
  // Kept with the words it was measured for, so stepping to another match never places it by the last one's height.
  const measured = useRef({ through, height: 0 })
  const { ref, measure } = useFindLine(through !== null, () =>
    measured.current.through === through && measured.current.height
      ? { top: Math.max(0, measured.current.height - prose.lineHeight), height: prose.lineHeight }
      : null,
  )
  return (
    <View ref={ref} collapsable={false}>
      {children}
      {through === null ? null : (
        <View
          key={through}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ position: 'absolute', left: 0, right: 0, top: 0, opacity: 0 }}
          onLayout={(event) => {
            measured.current = { through, height: event.nativeEvent.layout.height }
            measure()
          }}
        >
          <NativeMarkdown source={closePartial(through)} prose={prose} actions={actions} />
        </View>
      )}
    </View>
  )
}

/**
 * A reply in the native text view, with its code fences drawn as code blocks and its images as tappable images
 * between the text, so a long code line scrolls sideways and an image opens larger. Highlights from a find mark each text part.
 */
function NativeParts({
  source,
  marks,
  streaming,
  muted,
  actions,
}: {
  source: string
  marks?: readonly string[] | null
  streaming?: boolean
  muted?: boolean
  actions: ReferenceActions
}) {
  const prose = useProse()
  const parts = useMemo(() => splitCodeFences(source), [source])
  const target = useFindTarget()
  // The part of this message holding the match a find is on, and which occurrence it is there.
  const holding = useMemo(
    () =>
      target
        ? partHolding(
            parts.length ? parts.map((part) => (part.kind === 'image' ? '' : part.source)) : [source],
            target.query,
            target.nth,
          )
        : null,
    [target, parts, source],
  )
  const draw = (text: string, key: number) => {
    const at = holding?.part === key ? holding.nth : undefined
    const marked = marks?.length ? markSource(text, marks, at) : null
    const words = (
      <NativeMarkdown
        key={key}
        source={marked ?? text}
        marked={marked !== null}
        streaming={streaming}
        muted={muted}
        prose={prose}
        actions={actions}
      />
    )
    return (
      <FindProbe
        key={key}
        through={at === undefined ? null : sourceThrough(text, target!.query, at)}
        prose={prose}
        actions={actions}
      >
        {words}
      </FindProbe>
    )
  }
  // One frame however many parts there are, so a code block arriving does not mount the words above it again.
  return (
    <View style={{ gap: prose.blockGap }}>
      {!parts.length
        ? [draw(source, 0)]
        : parts.map((part, index) =>
            part.kind === 'code' ? (
              <CodeBlock
                key={index}
                find={holding?.part === index ? { query: target!.query, nth: holding.nth } : undefined}
                source={part.source}
                hint={part.lang}
                writing={part.open}
                size={prose.code}
                lineHeight={prose.codeLineHeight}
              />
            ) : part.kind === 'image' ? (
              <MarkdownImage key={index} src={part.src} alt={part.alt} />
            ) : (
              draw(part.source, index)
            ),
          )}
    </View>
  )
}

export function Markdown({
  text,
  density,
  muted,
  streaming,
  fresh,
  pictureHeight,
}: {
  text: string
  /** How it reads: a reply (the default), a card's text, or a whole Markdown file. A quote keeps its message's. */
  density?: ProseDensity
  muted?: boolean
  /** The reply is still arriving: complete its cut-off last line for display, and fade each new block in. */
  streaming?: boolean
  /** The reply started while the chat was open, so even its first block fades in (a reopened chat shows it settled). */
  fresh?: boolean
  /** The tallest its pictures draw, where a card holds them. */
  pictureHeight?: number
}) {
  const actions = useFileLinkLooks(useContext(ReferenceContext), text)
  const { textSize } = useTheme()
  const inherited = useContext(ProseContext)
  const prose = useMemo(
    () => (density || !inherited ? phoneProse(density ?? 'reply', TEXT_SCALE[textSize], font) : inherited),
    [density, textSize, inherited],
  )
  const source = useMemo(
    () => (nativeMarkdown ? nativeMarkdownSource(text, actions.linked) : null),
    [text, actions.linked],
  )
  const marks = useContext(TextMarkContext)
  const blocks = useMemo(
    () => (source === null ? parseBlocks(streaming ? closePartial(text) : text) : []),
    [source, text, streaming],
  )
  // Blocks on screen when the reply mounts (a chat opened mid-stream) stay put; blocks that appear later fade in whole,
  // once, on the native driver, so a busy JavaScript thread never stalls them.
  const [settledCount] = useState(() => (fresh ? 0 : blocks.length))
  const reveal = useReveal(text, Boolean(streaming), Boolean(fresh))
  const settling = useContext(SettlingContext)
  const drawn = (
    <ReferenceContext.Provider value={actions}>
      <ProseContext.Provider value={prose}>
        {source !== null ? (
          // The same views while the reply streams and once it has arrived, so finishing it draws nothing again (the
          // native view fades in what is new) and a selection runs across all of it.
          <NativeParts
            source={streaming ? closePartial(holdPartial(source)) : source}
            streaming={reveal}
            marks={streaming ? null : marks}
            muted={muted}
            actions={actions}
          />
        ) : (
          <View style={{ gap: prose.blockGap, opacity: muted ? 0.8 : 1 }}>
            {blocks.map((block, index) => (
              <Arrive key={index} animate={Boolean(streaming) && !settling && index >= settledCount}>
                <BlockView block={block} />
              </Arrive>
            ))}
          </View>
        )}
      </ProseContext.Provider>
    </ReferenceContext.Provider>
  )
  return pictureHeight ? (
    <PictureHeightContext.Provider value={pictureHeight}>{drawn}</PictureHeightContext.Provider>
  ) : (
    drawn
  )
}

const ignore = () => () => {}

/**
 * A message's references, with which of the paths it names read as links: until the host answers they read as code, and
 * a path that opens nothing stays that way. Without checks (a screen with no thread) every path is a link.
 */
function useFileLinkLooks(actions: ReferenceActions, text: string): ReferenceActions {
  const checks = actions.linkChecks
  const hrefs = useMemo(() => (checks ? markdownFileHrefs(text) : []), [checks, text])
  useEffect(() => checks?.request(hrefs), [checks, hrefs])
  // Only this message's own paths, as one string, so an answer about another message's paths draws nothing here.
  const linkedHrefs = useSyncExternalStore(checks?.subscribe ?? ignore, () => {
    const known = checks?.snapshot()
    return known ? hrefs.filter((href) => fileLinkLook(known.get(href) ?? 'pending') !== 'plain').join('\n') : null
  })
  return useMemo(() => {
    if (linkedHrefs === null) return actions
    const linked = new Set(linkedHrefs.split('\n'))
    return { ...actions, linked: (href: string) => linked.has(href) }
  }, [actions, linkedHrefs])
}
