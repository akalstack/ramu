import { createContext, useContext, useMemo, type ComponentProps } from 'react'
import { Image, Platform, StyleSheet, UIManager, View } from 'react-native'
import { EnrichedMarkdownText, type LinkPillContent, type MarkdownStyle } from 'react-native-enriched-markdown'

type ContextMenuItem = NonNullable<ComponentProps<typeof EnrichedMarkdownText>['contextMenuItems']>[number]
import { localFileLink } from '@ramu/shared/workspace/fileLinks'
import { fileChip, fileChipLabel } from '@ramu/shared/chat/referenceChip'
import { copyText } from '../runtime/feedback'
import { openLinkMenu } from '../runtime/linkMenu'
import { useSay } from '../i18n'
import {
  copiedMarkdown,
  FILE_SCHEME,
  PULL_REQUEST_SCHEME,
  QUOTE_SCHEME,
  SKILL_SCHEME,
  THREAD_SCHEME,
} from '../runtime/nativeMarkdownSource'
import { tableCsv } from '../runtime/messageText'
import { FIND_SCHEME } from '../runtime/textMark'
import { threadLinkTaskId } from '@ramu/shared/chat/chatReferences'
import { radius, useTheme } from '../theme'
import type { PhoneProse } from '../runtime/prose'
import type { ReferenceActions } from './Markdown'
import fileIcon from '../../assets/chips/file.png'
import folderIcon from '../../assets/chips/folder.png'
import quoteIcon from '../../assets/chips/quote.png'
import skillIcon from '../../assets/chips/skill.png'
import threadIcon from '../../assets/chips/thread.png'
import pullRequestIcon from '../../assets/chips/pull-request.png'

/**
 * Whether this app binary has the native Markdown view. Builds made before it was added do not, and drawing it there
 * fails, so those keep the React Native renderer.
 */
export const nativeMarkdown = (() => {
  if (Platform.OS === 'web') return false
  try {
    return UIManager.hasViewManagerConfig('EnrichedMarkdownText')
  } catch {
    return false
  }
})()

// The native view draws a chip's icon from an image, not from the icon components the rest of the app uses: these are
// the same Lucide icons as white glyphs, tinted to the theme where they are drawn.
const CHIP_ICONS = {
  file: fileIcon,
  folder: folderIcon,
  skill: skillIcon,
  quote: quoteIcon,
  thread: threadIcon,
  pullRequest: pullRequestIcon,
}
const chipIcon = (kind: keyof typeof CHIP_ICONS) => Image.resolveAssetSource(CHIP_ICONS[kind])?.uri ?? ''

const REFERENCE_LINK = new RegExp(`\\[([^\\]\\n]*)\\]\\(((?:${FILE_SCHEME}|${SKILL_SCHEME})[^)\\s]+)\\)`, 'g')
// A thread's title or a pull request's number and title, which may hold escaped brackets.
const TITLED_LINK = new RegExp(
  `\\[((?:\\\\.|[^\\\\\\]\\n])+)\\]\\(((?:${THREAD_SCHEME}|${PULL_REQUEST_SCHEME})[^)\\s]+)\\)`,
  'g',
)

/**
 * What each reference chip in `source` shows: a link's words or a file's name, with a folder's icon for a folder, and a skill's name. The
 * link keeps the reference as written, which is what copying a selection gives back.
 */
export function referencePills(source: string, folderTint: string): Record<string, LinkPillContent> {
  const pills: Record<string, LinkPillContent> = {}
  for (const [, words, url] of source.matchAll(REFERENCE_LINK)) {
    let target: string
    try {
      target = decodeURIComponent(url!.slice(url!.indexOf(':') + 1))
    } catch {
      continue
    }
    if (url!.startsWith(SKILL_SCHEME)) {
      pills[url!] = { label: target }
      continue
    }
    const chip = fileChip(target)
    // A link's own words name it, as on the desktop; a path in backticks, words that are only the path or an `@file`
    // show the file's name.
    if (chip)
      pills[url!] = {
        label: fileChipLabel(chip, words),
        ...(chip.kind === 'folder' ? { iconUri: chipIcon('folder'), iconTintColor: folderTint } : {}),
      }
  }
  for (const [, words, url] of source.matchAll(TITLED_LINK)) pills[url!] = { label: words!.replace(/\\(.)/g, '$1') }
  return pills
}

/** What a selection inside a message can do, beside the system's Copy. Provided by the message around the text. */
export interface MessageSelectionMenu {
  quote(text: string): void
  /** In a chat, quoting elsewhere starts another chat rather than a thread. */
  inChat?: boolean
  quoteNew(text: string): void
  aside?(text: string): void
  /** The whole message's actions: copy all, edit or undo from here. */
  more(): void
}
export const MessageSelectionMenuContext = createContext<MessageSelectionMenu | null>(null)

/** The words a find or a quote led to in this row; its messages highlight them instead of the whole row lighting up. */
export const TextMarkContext = createContext<readonly string[] | null>(null)

/**
 * A whole message as one native text view: selection runs across paragraphs, lists, tables and code
 * with the system's handles and loupe, and the text keeps its formatting while selected.
 */
export function NativeMarkdown({
  source,
  streaming,
  muted,
  marked,
  prose,
  actions,
}: {
  source: string
  streaming?: boolean
  muted?: boolean
  /** The source carries `==` highlight markers, so the parser reads them as highlights. */
  marked?: boolean
  /** The shared reading scale, in points, for this message's density and the text size. */
  prose: PhoneProse
  actions: ReferenceActions
}) {
  const { c, scheme } = useTheme()
  const say = useSay()
  const menu = useContext(MessageSelectionMenuContext)
  const style = useMemo<MarkdownStyle>(() => {
    const mono = Platform.OS === 'ios' ? 'Menlo' : 'monospace'
    const body = {
      color: c.text,
      fontSize: prose.size,
      lineHeight: prose.lineHeight,
      marginTop: 0,
      marginBottom: prose.blockGap,
    }
    const heading = (level: number) => ({
      ...body,
      ...prose.headings[level - 1],
      color: c.text,
      fontWeight: '600',
      marginTop: Math.max(0, prose.headingGap - prose.blockGap),
      marginBottom: prose.headingBottom,
    })
    const block = {
      marginTop: 2,
      marginBottom: prose.blockGap,
      borderRadius: radius.row,
      borderWidth: StyleSheet.hairlineWidth,
    }
    const dark = scheme === 'dark'
    // The desktop's inline code and reference corner (--pele-radius), between the 4pt key and the 8pt badge.
    const pill = { borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1, maxWidth: 260 }
    // A file or skill reads as a link with its icon, with no fill, as the desktop draws it; only a quote is a filled chip.
    const reference = { ...pill, paddingHorizontal: 0 }
    return {
      paragraph: body,
      h1: heading(1),
      h2: heading(2),
      h3: heading(3),
      h4: heading(4),
      h5: heading(5),
      h6: heading(6),
      strong: { color: c.text },
      link: { color: c.accent, underline: false },
      code: { fontFamily: mono, fontSize: prose.code, color: c.text, backgroundColor: c.fill, borderColor: c.line },
      codeBlock: {
        ...body,
        ...block,
        color: c.text,
        backgroundColor: c.code,
        borderColor: c.line,
        fontFamily: mono,
        fontSize: prose.code,
        lineHeight: prose.codeLineHeight,
        padding: 12,
        syntaxColors: dark
          ? {
              keyword: '#ff7b72',
              string: '#a5d6ff',
              number: '#79c0ff',
              constant: '#79c0ff',
              comment: '#8b949e',
              function: '#d2a8ff',
              type: '#ffa657',
              property: '#79c0ff',
              tag: '#7ee787',
              attribute: '#79c0ff',
            }
          : {
              keyword: '#cf222e',
              string: '#0a3069',
              number: '#0550ae',
              constant: '#0550ae',
              comment: '#6e7781',
              function: '#8250df',
              type: '#953800',
              property: '#0550ae',
              tag: '#116329',
              attribute: '#0550ae',
            },
      },
      // A quote steps back in colour, not so far that it stops reading as text, as on the desktop: a rule at its side and
      // no fill. The library's own fill is near white, which left a quote's light text unreadable in dark mode.
      blockquote: {
        ...body,
        color: c.text2,
        borderColor: c.line2,
        borderWidth: 2,
        gapWidth: 12,
        backgroundColor: 'transparent',
      },
      // As on the desktop: numbers line up in their own column, read a little stronger than bullets, and keep room
      // before the text; items get a little air between them.
      list: {
        ...body,
        bulletColor: c.text2,
        markerColor: c.text2,
        markerFontWeight: '500',
        markerMinWidth: Math.round(prose.size * 1.2),
        gapWidth: 12,
        itemSpacing: prose.itemGap,
      },
      thematicBreak: {
        color: c.line,
        height: 1,
        marginTop: Math.round(prose.blockGap * 0.75),
        marginBottom: prose.blockGap,
      },
      table: {
        ...body,
        ...block,
        borderColor: c.line,
        headerTextColor: c.text,
        headerBackgroundColor: c.code,
        rowEvenBackgroundColor: 'transparent',
        rowOddBackgroundColor: 'transparent',
        cellPaddingHorizontal: 10,
        cellPaddingVertical: 7,
      },
      taskList: { checkedColor: c.accent, checkedTextColor: c.text, borderColor: c.text2, checkedStrikethrough: false },
      highlight: { color: c.text, backgroundColor: c.mark },
      // References and quotes are one unit each, an icon and a short name, as the desktop draws them.
      linkVariants: {
        [`^${FIND_SCHEME}`]: { color: c.page, backgroundColor: c.accent, underline: false },
        [`^${FILE_SCHEME}`]: {
          color: c.accent,
          backgroundColor: 'transparent',
          pill: { ...reference, iconUri: chipIcon('file'), iconTintColor: c.accent },
        },
        [`^${SKILL_SCHEME}`]: {
          color: c.accent,
          backgroundColor: 'transparent',
          pill: { ...reference, iconUri: chipIcon('skill'), iconTintColor: c.accent },
        },
        [`^${THREAD_SCHEME}`]: {
          color: c.accent,
          backgroundColor: 'transparent',
          pill: { ...reference, iconUri: chipIcon('thread'), iconTintColor: c.accent },
        },
        [`^${PULL_REQUEST_SCHEME}`]: {
          color: c.accent,
          backgroundColor: 'transparent',
          pill: { ...reference, iconUri: chipIcon('pullRequest'), iconTintColor: c.accent },
        },
        [`^${QUOTE_SCHEME}`]: {
          color: c.text2,
          backgroundColor: c.fill,
          pill: { ...pill, iconUri: chipIcon('quote'), iconTintColor: c.text2 },
        },
      },
    } as MarkdownStyle
  }, [c, scheme, prose])
  const pills = useMemo(() => referencePills(source, c.accent), [source, c.accent])
  const menuItems = useMemo<ContextMenuItem[] | undefined>(
    () =>
      menu
        ? [
            // Copy first, as every iOS selection menu starts; the system's own Copy follows the custom items.
            { text: say('Copy'), onPress: ({ text }) => void copyText(text) },
            { text: say('Quote'), onPress: ({ text }) => menu.quote(text) },
            { text: say(menu.inChat ? 'New project' : 'New thread'), onPress: ({ text }) => menu.quoteNew(text) },
            ...(menu.aside
              ? [{ text: say('Side question'), onPress: ({ text }: { text: string }) => menu.aside!(text) }]
              : []),
            { text: say('More'), onPress: () => menu.more() },
          ]
        : undefined,
    [menu, say],
  )
  const menuLabels = useMemo(
    () => ({
      copy: { label: say('Copy') },
      copyAsMarkdown: { label: say('Copy as Markdown') },
      table: { menu: say('Table actions'), copy: say('Copy table'), copyAsCsv: say('Copy as CSV') },
    }),
    [say],
  )
  // The view names its parts to a screen reader in English unless told otherwise; it fills in {n} and {content} itself.
  const spoken = useMemo(
    () => ({
      list: {
        bulletPoint: say('Bullet point'),
        nestedBulletPoint: say('Nested bullet point'),
        orderedItem: say('List item {n}'),
        nestedOrderedItem: say('Nested list item {n}'),
      },
      blockquote: { quote: say('Quote'), nestedQuote: say('Nested quote') },
      table: { row: say('Row {n}: {content}') },
      codeBlock: { wrap: say('Wrap lines'), unwrap: say('Do not wrap lines') },
      rotor: { headings: say('Headings'), links: say('Links'), images: say('Images') },
    }),
    [say],
  )
  return (
    <View style={{ opacity: muted ? 0.8 : 1 }}>
      <EnrichedMarkdownText
        markdown={source}
        markdownStyle={style}
        linkPillContent={pills}
        flavor="github"
        md4cFlags={marked ? { highlight: true } : undefined}
        selectable
        selectionColor={c.accent}
        streamingAnimation={streaming}
        enableTaskListItemToggle={false}
        contextMenuItems={menuItems}
        selectionMenuConfig={menuLabels}
        accessibilityLabels={spoken}
        // The view copies the Markdown it draws, where references are the app's own links; the clipboard then gets the
        // text as written instead. A table's own menu hands over the table to copy.
        onSelectionCopy={({ text, format }) => {
          if (format === 'tableCsv') return void copyText(tableCsv(copiedMarkdown(text, marked)))
          if (format === 'tableMarkdown') return void copyText(copiedMarkdown(text, marked).trimEnd())
          if (format !== 'markdown') return
          const written = copiedMarkdown(text, marked)
          if (written !== text) void copyText(written)
        }}
        onLinkPress={({ url }) => {
          if (url === FIND_SCHEME) return
          if (url.startsWith(SKILL_SCHEME))
            return actions.openSkill?.(decodeURIComponent(url.slice(SKILL_SCHEME.length)))
          if (url.startsWith(FILE_SCHEME)) return actions.openFile(decodeURIComponent(url.slice(FILE_SCHEME.length)))
          if (url.startsWith(QUOTE_SCHEME)) return actions.openQuote?.(Number(url.slice(QUOTE_SCHEME.length)))
          const thread = threadLinkTaskId(url)
          if (thread) return actions.openThread?.(thread)
          if (url.startsWith(PULL_REQUEST_SCHEME)) {
            let address: string
            try {
              address = decodeURIComponent(url.slice(PULL_REQUEST_SCHEME.length))
            } catch {
              return
            }
            return (actions.openPullRequest ?? actions.openUrl)(address)
          }
          if (/^https?:\/\//i.test(url)) return actions.openUrl(url)
          if (localFileLink(url)) actions.openFile(url)
        }}
        onLinkLongPress={({ url }) => {
          let address = url
          if (url.startsWith(PULL_REQUEST_SCHEME)) {
            try {
              address = decodeURIComponent(url.slice(PULL_REQUEST_SCHEME.length))
            } catch {
              return
            }
          }
          if (/^https?:\/\//i.test(address)) (actions.linkMenu ?? openLinkMenu)(address)
        }}
        containerStyle={{ flexShrink: 1, minWidth: 0 }}
      />
    </View>
  )
}
