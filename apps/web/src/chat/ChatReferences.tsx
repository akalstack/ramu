import { isConversation } from '@ramu/shared/chat/conversations'
import { createContext, useContext, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { defaultUrlTransform, type Components } from 'react-markdown'
import { chatMarkdownComponents } from './ChatMarkdown'
import { agentUrlTransform } from './agentUrlTransform'
import { MarkdownText } from './MarkdownText'
import { ReferenceChipView } from './ReferenceChipView'
import { draftChip, fileChip, fileChipLabel, skillChip } from '@ramu/shared/chat/referenceChip'
import {
  parseThreadReference,
  SKILL_REFERENCE_PREFIX,
  threadLink,
  threadLinkTaskId,
} from '@ramu/shared/chat/chatReferences'
import { composerDraft, type DraftChip, type DraftSegment } from '@ramu/shared/chat/composerDraft'
import { localFileLink } from '@ramu/shared/workspace/fileLinks'
import { fileLinkLook, type FileLinkMatch } from '@ramu/shared/workspace/fileLinkChecks'
import type { ReferenceChip } from '@ramu/shared/chat/referenceChip'
import { InlineChip } from '../composer/ComposerInput'
import { t, useLanguage } from '../i18n'
import { useOpenFileLink, useOpenFileMatch } from '../workspace/useOpenFileLink'
import { useFileLinkCheck } from '../workspace/useFileLinkCheck'
import { useContextMenu } from '../Menu'
import { useWorkspace } from '../workspace/workspace'
import { openThread } from '../navigation/openThread'
import { useOpenThreadLink } from '../navigation/useOpenThreadLink'

function SkillReference({ name }: { name: string }) {
  useLanguage()
  const chip = skillChip(name)
  return <ReferenceChipView chip={chip} title={`${t('Skill')}: ${name}`} />
}

/** A thread named in a message, which opens it in Threads. */
function ThreadChip({ taskId, label }: { taskId: string; label: ReactNode }) {
  useLanguage()
  const ws = useWorkspace()
  const openLink = useOpenThreadLink()
  // A thread this window does not hold reads as a thread, never as its id.
  const task = ws.task(taskId)
  const title = typeof label === 'string' ? label : (task?.title ?? t('Thread'))
  return (
    <ReferenceChipView
      chip={{ kind: 'thread', label: title, title, target: taskId, project: !!task && isConversation(task) }}
      label={label}
      href={threadLink(taskId)}
      onOpen={(event) => {
        event.preventDefault()
        openLink(taskId, () => openThread(ws, taskId))
      }}
    />
  )
}

/**
 * A path in a reply: a link only once the host says it opens something in the thread, so a path from another project
 * or one that is gone reads as plain code (`code`) or plain words (`text`). One that names several places asks which.
 */
function FileLink({
  href,
  chip,
  children,
  taskId,
  check,
}: {
  href: string
  chip: ReferenceChip
  children: ReactNode
  taskId?: string
  check?: 'code' | 'text'
}) {
  useLanguage()
  const openFileLink = useOpenFileLink(taskId)
  const openMatch = useOpenFileMatch(taskId)
  const checked = useFileLinkCheck(check ? taskId : undefined, href)
  const look = check ? fileLinkLook(checked) : 'link'
  const [choices, setChoices] = useState<FileLinkMatch[]>([])
  const chooser = useContextMenu(t('Choose a file to open'), [
    { key: 'heading', heading: t('Choose a file to open') },
    ...choices.map((match) => ({
      key: `${match.repoId}:${match.path}`,
      label: (
        <span className="flex min-w-0 flex-col">
          <span className="truncate">{match.path}</span>
          <span className="truncate text-caption text-muted-foreground">
            {match.repoName ?? t('Outside this thread’s folders')}
          </span>
        </span>
      ),
      title: match.path,
      onSelect: () => openMatch(match),
    })),
  ])
  if (look === 'plain')
    return check === 'code' ? (
      <code className={typeof children === 'string' && children.length <= 48 ? 'whitespace-nowrap' : undefined}>
        {children}
      </code>
    ) : (
      <>{children}</>
    )
  return (
    <>
      <ReferenceChipView
        chip={chip}
        // A Markdown link keeps the words its author chose; an `@path`, or words that are only the path, show the name.
        label={typeof children === 'string' ? fileChipLabel(chip, children) : undefined}
        href={href}
        title={
          look === 'choose'
            ? t('{0} is in more than one place. Choose which to open.', { '0': href })
            : chip.kind === 'folder'
              ? t('Show {0} in Files', { '0': href })
              : t('Open {0} in editor', { '0': href })
        }
        onOpen={(event) => {
          event.preventDefault()
          const anchor = event.currentTarget
          openFileLink(href, (matches) => {
            setChoices(matches)
            chooser.openBelow(anchor)
          })
        }}
      />
      {chooser.menu}
    </>
  )
}

export function ChatLink({
  href,
  children,
  taskId,
  check,
}: {
  href?: string
  children: ReactNode
  taskId?: string
  /** Shows a local path as a link only once it resolves, and until then as plain code or plain text. */
  check?: 'code' | 'text'
}) {
  useLanguage()
  const ws = useWorkspace()
  const openLink = useOpenThreadLink()
  const thread = href && parseThreadReference(href)
  if (thread)
    return (
      <a
        href={href}
        onClick={(event) => {
          event.preventDefault()
          openLink(thread.taskId, () => {
            ws.openTask(thread.taskId)
            ws.openView(thread.taskId, {
              kind: 'agent',
              sessionId: thread.sessionId,
              sourceSeq: thread.seq,
              sourceRequestId: crypto.randomUUID(),
            })
          })
        }}
      >
        {children}
      </a>
    )
  const wholeThread = href && threadLinkTaskId(href)
  if (wholeThread) return <ThreadChip taskId={wholeThread} label={children} />
  if (href?.startsWith(SKILL_REFERENCE_PREFIX)) {
    let name: string
    try {
      name = decodeURIComponent(href.slice(SKILL_REFERENCE_PREFIX.length))
    } catch {
      return <>{children}</>
    }
    return <SkillReference name={name} />
  }
  const local = href && localFileLink(href)
  const chip = href ? fileChip(href) : null
  if (href && local && chip)
    return (
      <FileLink href={href} chip={chip} taskId={taskId} check={check}>
        {children}
      </FileLink>
    )
  const external = href && /^https?:\/\//i.test(href)
  return (
    <a href={href} target={external ? '_blank' : undefined} rel={external ? 'noreferrer' : undefined}>
      {children}
    </a>
  )
}

/**
 * Leads a sent message's quote back to where it was said, looking only before the message that holds `from`. Absent
 * where there is no conversation to look in.
 */
export const ShowQuote = createContext<((quote: string, from: Element | null) => void) | undefined>(undefined)

/** A quote in a sent message: it opens in full, with the way back to where it was said, as it does in the message box. */
function SentQuote({ chip }: { chip: DraftChip }) {
  const show = useContext(ShowQuote)
  const here = useRef<HTMLSpanElement>(null)
  return (
    <span ref={here} data-sent-quote="">
      <InlineChip chip={chip} onFind={show && ((quote) => show(quote, here.current))} />
    </span>
  )
}

const CHIP_LINK = 'ramu-chip:'

/**
 * A sent message as Markdown, with its references still chips. Each chip goes through Markdown as a link to its place in
 * the message, so a reference inside a list or heading lands where it was written.
 */
export function ReferenceText({ text, taskId, className }: { text: string; taskId?: string; className?: string }) {
  const segments = useMemo(() => composerDraft(text + ' ').segments, [text])
  return <SegmentText segments={segments} taskId={taskId} className={className} />
}

/** Someone's words after a message they answer: that message is a chip inline before them, and only the words are Markdown. */
export function QuotedText({ quote, text, className }: { quote: string; text: string; className?: string }) {
  const segments = useMemo<DraftSegment[]>(
    () => [
      { kind: 'quote', start: 0, end: 0, source: '', label: quote },
      { kind: 'text', source: `${text} ` },
    ],
    [quote, text],
  )
  return <SegmentText segments={segments} className={className} />
}

function SegmentText({
  segments,
  taskId,
  className,
}: {
  segments: DraftSegment[]
  taskId?: string
  className?: string
}) {
  // The same components while the message is: new ones would be new chips, which closes a quote someone has open.
  const { source, components } = useMemo(() => {
    const components: Components = {
      ...chatMarkdownComponents,
      a: ({ href, children }) => {
        if (!href?.startsWith(CHIP_LINK))
          return (
            <ChatLink href={href} taskId={taskId}>
              {children}
            </ChatLink>
          )
        const part = segments[Number(href.slice(CHIP_LINK.length))]
        if (!part || part.kind === 'text') return null
        if (part.kind === 'skill') return <SkillReference name={part.target!} />
        if (part.kind === 'quote') return <SentQuote chip={part} />
        if (part.kind === 'file')
          return (
            <ChatLink href={part.target} taskId={taskId}>
              {part.label}
            </ChatLink>
          )
        if (part.kind === 'thread') return <ThreadChip taskId={part.target!} label={part.label} />
        if (part.kind === 'pull-request')
          return <ReferenceChipView chip={draftChip(part)} href={part.target} title={part.target} external />
        return <ReferenceChipView chip={draftChip(part)} />
      },
    }
    // A quote sits inline with what was written after it, as it does in the message box, its gap its own margin.
    const source = segments
      .map((part, index) => (part.kind === 'text' ? part.source : `[chip](${CHIP_LINK}${index})`))
      .join('')
      .slice(0, -1)
    return { source, components }
  }, [segments, taskId])
  return (
    <MarkdownText
      className={className}
      components={components}
      urlTransform={(url) => (url.startsWith(CHIP_LINK) ? url : defaultUrlTransform(url))}
    >
      {source}
    </MarkdownText>
  )
}

/**
 * The links of text an agent or another thread wrote outside the reply itself (report cards, thoughts, requests), which
 * a conversation provides to its `MarkdownText`: threads, files and pages open as the reply's do.
 */
export const linkedMarkdown: Pick<ComponentProps<typeof MarkdownText>, 'components' | 'urlTransform'> = {
  components: { ...chatMarkdownComponents, a: ({ href, children }) => <ChatLink href={href}>{children}</ChatLink> },
  urlTransform: agentUrlTransform,
}
