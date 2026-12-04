import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { defaultUrlTransform, type Components } from 'react-markdown'
import { chatMarkdownComponents } from './ChatMarkdown'
import { MarkdownText } from './MarkdownText'
import { ReferenceChipView } from './ReferenceChipView'
import { draftChip, fileChip, skillChip } from '@ramu/shared/chat/referenceChip'
import { parseThreadReference, SKILL_REFERENCE_PREFIX } from '@ramu/shared/chat/chatReferences'
import { composerDraft, type DraftChip, type DraftMention } from '@ramu/shared/chat/composerDraft'
import { localFileLink } from '@ramu/shared/workspace/fileLinks'
import { fileLinkLook, type FileLinkMatch } from '@ramu/shared/workspace/fileLinkChecks'
import type { ReferenceChip } from '@ramu/shared/chat/referenceChip'
import { InlineChip } from '../composer/ComposerInput'
import { t, useLanguage } from '../i18n'
import { useOpenFileLink, useOpenFileMatch } from '../workspace/useOpenFileLink'
import { useFileLinkCheck } from '../workspace/useFileLinkCheck'
import { useContextMenu } from '../Menu'
import { useWorkspace } from '../workspace/workspace'
import { notifyError } from './Notifications'

function SkillReference({ name }: { name: string }) {
  useLanguage()
  const chip = skillChip(name)
  return <ReferenceChipView chip={chip} title={`${t('Skill')}: ${name}`} />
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
        // A reference written as `@path` shows the file's name; a Markdown link keeps the words its author chose.
        label={typeof children === 'string' && !children.startsWith('@') ? children : undefined}
        href={href}
        title={
          look === 'choose'
            ? t('{0} is in more than one place. Choose which to open.', { '0': href })
            : chip.kind === 'folder'
              ? t('Show {0} in Explorer', { '0': href })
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
  const thread = href && parseThreadReference(href)
  if (thread)
    return (
      <a
        href={href}
        onClick={(event) => {
          event.preventDefault()
          if (!ws.task(thread.taskId)) {
            notifyError('This thread is no longer available.', 'Open thread')
            return
          }
          ws.openTask(thread.taskId)
          ws.openView(thread.taskId, {
            kind: 'agent',
            sessionId: thread.sessionId,
            sourceSeq: thread.seq,
            sourceRequestId: crypto.randomUUID(),
          })
        }}
      >
        {children}
      </a>
    )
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

/** Who a thread's messages can start with, so a sent `@sonnet-5.5` reads as that model, as it did in the composer. */
export const ChatMentions = createContext<readonly DraftMention[]>([])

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
  const mentions = useContext(ChatMentions)
  // The same components while the message is: new ones would be new chips, which closes a quote someone has open.
  const { source, components } = useMemo(() => {
    const segments = composerDraft(text + ' ', mentions).segments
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
        return <ReferenceChipView chip={draftChip(part)} />
      },
    }
    // A quote keeps the line break that ended it, so what was written after it starts its own paragraph below it.
    const source = segments
      .map((part, index) =>
        part.kind === 'text'
          ? part.source
          : `[chip](${CHIP_LINK}${index})${part.kind === 'quote' && part.source.endsWith('\n') ? '\n\n' : ''}`,
      )
      .join('')
      .slice(0, -1)
    return { source, components }
  }, [text, mentions, taskId])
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
