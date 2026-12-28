import { useContext, useLayoutEffect, useRef, useState } from 'react'
import { t as translate, useLanguage } from '../../../i18n'
import { Button } from '@/components/desktop-button'
import {
  AppWindow,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  MessageCircle,
  MousePointerClick,
  PenLine,
  ShieldQuestion,
  Square,
} from '@/icons'
import { sentInteractiveAttachments } from '@ramu/shared/interactive'
import { sentTerminalAttachments } from '@ramu/shared/chat/terminalContext'
import { TerminalAttachmentChip } from '../../../chat/TerminalAttachmentChip'
import { ElementAttachmentChip } from '../../../chat/ElementAttachmentChip'
import { sentElementAttachments } from '@ramu/shared/chat/elementContext'
import type { AgentEvent, AgentQuestion, AgentTask, Attachment } from '@ramu/shared/types'
import { parseTaskMessage, parseTaskReport, parseTaskStop } from '@ramu/shared/chat/agentTasks'
import { sentComments } from '../../../git/ReviewChip'
import { Attachments } from '../../../composer/Attachments'
import {
  answerChoices,
  answerPairs,
  askedQuestion,
  parseAnswerMessage,
  questionPreview,
} from '@ramu/shared/chat/questions'
import { parseInlineUiActionMessage } from '@ramu/shared/chat/inlineUi'
import { visibleText } from '../lib/messages'
import { ThreadAgents, ThreadProvider } from '../lib/threadAgents'
import { ProviderIcon } from '../../../models/ProviderIcon'
import { HelperIcon, RoleTag, TaskStatusIcon } from './TaskStatus'
import { REPORT_STATUS } from '@ramu/shared/chat/helperPresentation'
import { MessageTime } from './MessageTime'
import { CopyButton } from './CopyButton'
import { UserBubble } from '../../../chat/UserBubble'
export { UserBubble } from '../../../chat/UserBubble'
import { Message, MessageContent, MessageHeader } from '@/components/ui/message'
import { MarkdownText } from '../../../chat/MarkdownText'
import { MessageActions } from './MessageActions'
import { useRememberedOpen } from '../lib/openRows'
import { FoldedText } from '../../../chat/FoldedText'
import { AnsweredNote } from './AnsweredNote'
import { useSentRise } from '../../../chat/ChatMotion'
import { CARET_CLASS, ICON_BUTTON_CLASS, SENT_MESSAGE_CLASS } from '../styles'

/** Soft line breaks stay as typed; the spacing around blocks comes from Markdown instead of the bubble's pre-wrap. */
export const USER_MARKDOWN_CLASS = 'whitespace-normal [&_p]:whitespace-pre-wrap'

/** Review comments that went out with a message, as small cards under it. */
function SentComments({ comments }: { comments: ReturnType<typeof sentComments> }) {
  return (
    <div className="sent-comments flex flex-col gap-1.5 self-end w-[min(420px,_100%)] mt-1.5">
      {comments.map((c, i) => (
        <div
          key={i}
          className="sent-comment [&_p]:m-[4px_0_0] [&_p]:text-control [&_p]:leading-[1.45] [&_p]:whitespace-pre-wrap [&_p]:[overflow-wrap:anywhere] [&_.comments-popover-file]:text-muted-foreground p-[8px_12px] [border:1px_solid_transparent] rounded-(--radius-m) bg-raised"
        >
          <div className="comments-popover-where [&_.review-note-where]:flex-none [&_.review-note-where]:cursor-default flex items-center gap-2 text-caption min-w-0">
            <span className="review-note-where [&:hover:not(:disabled)]:[background:color-mix(in_srgb,_var(--accent)_28%,_transparent)] [&:is(span)]:cursor-default p-[1px_7px] [border:0] rounded-(--radius-s) bg-brand-wash text-brand font-mono text-caption leading-[18px] cursor-default">
              {c.label}
            </span>
            <span
              className="comments-popover-file overflow-hidden text-ellipsis whitespace-nowrap min-w-0 text-muted-foreground"
              title={c.path}
            >
              {c.path}
            </span>
          </div>
          <p>{c.text}</p>
        </div>
      ))}
    </div>
  )
}

/** Names a message's folded text in the conversation. */
const textKey = (event: Extract<AgentEvent, { kind: 'user' }>) =>
  event.at === undefined ? undefined : `text:${event.at}`

/** The row under a sent message: time, copy and (when editable) change. */
function UserMessageActions({
  event: e,
  text,
  latest,
  onEdit,
}: {
  event: Extract<AgentEvent, { kind: 'user' }>
  text: string
  latest: boolean
  onEdit?: (text: string, attachments: Attachment[]) => void
}) {
  return (
    <MessageActions latest={latest}>
      <MessageTime at={e.at} />
      <CopyButton text={text} />
      {onEdit && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={`${ICON_BUTTON_CLASS} copy-btn`}
          aria-label={translate('Change message')}
          title={translate('Change this message and send it again')}
          onClick={() => onEdit(text, e.attachments ?? [])}
        >
          <PenLine size={14} />
        </Button>
      )}
    </MessageActions>
  )
}

/**
 * The user's side of the conversation: a right-aligned shadcn message with an optional caption and attachments above its
 * bubble, and its time and actions in a row below it.
 */
function UserShell({
  header,
  attachments,
  actions,
  children,
  className,
  start = false,
  failed = false,
  below,
  ...props
}: React.ComponentProps<typeof Message> & {
  header?: React.ReactNode
  attachments?: Attachment[]
  actions?: React.ReactNode
  /** Begins the rise from the message box. */
  start?: boolean
  /** A send that failed: dimmed, with `below` saying so under it. */
  failed?: boolean
  below?: React.ReactNode
}) {
  // The host's copy of a message sent from here finishes the rise its pending copy began.
  const rise = useSentRise<HTMLDivElement>(start)
  return (
    <Message align="end" className={`${SENT_MESSAGE_CLASS} ${className ?? ''}`} {...props}>
      <MessageContent ref={rise} className="w-auto max-w-[80%] origin-bottom-right items-end gap-2">
        <div className={failed ? 'flex max-w-full min-w-0 flex-col items-end gap-2 opacity-60' : 'contents'}>
          {header && <MessageHeader className="gap-1 px-0">{header}</MessageHeader>}
          {attachments?.length ? <Attachments files={attachments} className="justify-end" /> : null}
          {children}
        </div>
        {below}
      </MessageContent>
      {actions}
    </Message>
  )
}

/**
 * A message in the user's place in the transcript. Besides what you typed it can be a sub-agent's report,
 * delivered advice, a stop request, late answers or a relay to a sub-agent, each shown in its own form.
 */
export function UserMessage({
  event: e,
  taskId,
  latest,
  askedQuestions,
  editor,
  onEdit,
  onOpenAgent,
  via,
  actions,
  start,
  failed,
  below,
  busy,
}: {
  event: Extract<AgentEvent, { kind: 'user' }>
  /** The chat app the person wrote this in, named above their bubble. */
  via?: string
  taskId?: string
  latest: boolean
  /** What each question request asked, so answers show the choices they were picked from. */
  askedQuestions?: Map<string, AgentQuestion[]>
  editor?: React.ReactNode
  onEdit?: (text: string, attachments: Attachment[]) => void
  onOpenAgent?: (agentId: string) => void
  /** The row under the message in place of the time and buttons while it waits on something; null for none. */
  actions?: React.ReactNode
  start?: boolean
  failed?: boolean
  below?: React.ReactNode
  /** Still on its way. */
  busy?: boolean
}) {
  useLanguage()
  const waits = { start, failed, below, 'aria-busy': busy }
  const under = (own: React.ReactNode) => (actions === undefined ? own : actions)
  const text = visibleText(e.text)
  const comments = sentComments(e.text)
  const content = sentInteractiveAttachments(e.text)
  const terminal = sentTerminalAttachments(e.text)
  const elements = sentElementAttachments(e.text)
  if (!text && !e.attachments?.length && !comments.length && !content.length && !terminal.length && !elements.length)
    return null
  // A sub-agent's report comes back as a message, shown as a report and not as something you typed.
  const report = parseTaskReport(e.text)
  if (report)
    return (
      <>
        <TaskReport memoryKey={textKey(e)} report={report} onOpenAgent={onOpenAgent} />
        {actions}
      </>
    )
  // Stopping a Codex sub-agent goes through the main agent; the chat shows it as a note.
  const stop = parseTaskStop(e.text)
  if (stop)
    return (
      <>
        <div className="chat-activity-row chat-note" role="status">
          <Square size={11} />
          {translate('Asked the agent to stop {0}', { '0': stop.name })}
        </div>
        {actions}
      </>
    )
  // Late answers are yours, so they stay on the right, without the delivery note the agent reads.
  const answers = parseAnswerMessage(e.text)
  // The question's own card already shows what was answered; a second bubble said it again. While that card is in the
  // thread this is one line that leads back to it, and the full answer shows only when the card is not there.
  if (answers && askedQuestions?.has(answers.requestId))
    return <AnsweredNote requestId={answers.requestId} body={answers.body} />
  if (answers)
    return (
      <UserShell
        {...waits}
        actions={under(
          <MessageActions latest={latest}>
            <MessageTime at={e.at} />
            <CopyButton text={answers.body} />
          </MessageActions>,
        )}
        header={
          <>
            <ShieldQuestion size={12} />
            {translate("Answers to the agent's questions")}
          </>
        }
      >
        <UserBubble>
          <span className="flex flex-col gap-2.5">
            {answerPairs(answers.body).map((pair, index) => {
              const asked = askedQuestion(askedQuestions?.get(answers.requestId), pair.question)
              const choices = answerChoices(asked, pair.answer)
              return (
                <span key={index} className="flex flex-col gap-1">
                  {pair.question && (
                    <span className="text-control text-muted-foreground">{questionPreview(pair.question)}</span>
                  )}
                  {/* Every choice that was offered stays, with the picked ones marked, so the answer reads in context. */}
                  {choices ? (
                    <>
                      <span role="list" className="flex flex-col gap-0.5">
                        {choices.options.map((option) => (
                          <span
                            key={option.label}
                            role="listitem"
                            className={`flex items-center gap-2 ${option.chosen ? '' : 'text-muted-foreground'}`}
                          >
                            {option.chosen ? (
                              <Check size={13} className="flex-none text-brand" aria-label={translate('Chosen')} />
                            ) : (
                              <span aria-hidden className="size-[13px] flex-none" />
                            )}
                            <span className="min-w-0 flex-1">{option.label}</span>
                          </span>
                        ))}
                      </span>
                      {choices.typed && <span>{choices.typed}</span>}
                    </>
                  ) : (
                    <span>{pair.answer}</span>
                  )}
                </span>
              )
            })}
          </span>
        </UserBubble>
      </UserShell>
    )
  // A card's button reads as what the person did; the agent alone reads the A2UI action.
  const pressed = parseInlineUiActionMessage(e.text)
  if (pressed)
    return (
      <UserShell
        {...waits}
        actions={under(
          <MessageActions latest={latest}>
            <MessageTime at={e.at} />
          </MessageActions>,
        )}
        header={
          <>
            <MousePointerClick size={12} />
            {translate('From a card')}
          </>
        }
      >
        <UserBubble>{pressed.summary}</UserBubble>
      </UserShell>
    )
  // A message relayed to a sub-agent shows who it is for, not the relay instructions.
  const relay = parseTaskMessage(e.text)
  if (editor)
    return (
      <UserShell aria-current attachments={e.attachments}>
        {editor}
      </UserShell>
    )
  return (
    <UserShell
      {...waits}
      attachments={e.attachments}
      actions={under(<UserMessageActions event={e} text={text} latest={latest} onEdit={onEdit} />)}
      header={
        relay ? (
          <>
            <RelayIcon name={relay.name} address={relay.address} />
            {translate('To ')}
            {relay.name}
          </>
        ) : via ? (
          <>
            <MessageCircle size={12} />
            {translate('via {0}', { '0': via })}
          </>
        ) : undefined
      }
    >
      {relay ? (
        <UserBubble>
          <FoldedText memoryKey={textKey(e)} text={relay.body} taskId={taskId} className={USER_MARKDOWN_CLASS} />
        </UserBubble>
      ) : text ? (
        <UserBubble>
          <FoldedText memoryKey={textKey(e)} text={text} taskId={taskId} className={USER_MARKDOWN_CLASS} />
        </UserBubble>
      ) : null}
      {comments.length > 0 && <SentComments comments={comments} />}
      {content.length > 0 && (
        <div className="mt-1 flex flex-wrap justify-end gap-1 self-end">
          {content.map((item) => (
            <span
              key={`${item.id}:${item.version}`}
              className="inline-flex h-6 max-w-[260px] items-center gap-1.5 rounded-(--radius-s) bg-raised px-2 text-caption text-muted-foreground"
              title={translate('Asked about {0}', { '0': item.title })}
            >
              <AppWindow size={12} className="flex-none" aria-hidden />
              <span className="min-w-0 truncate text-foreground">{item.title}</span>v{item.version}
            </span>
          ))}
        </div>
      )}
      {terminal.length > 0 && (
        <div className="mt-1 flex flex-wrap justify-end gap-1 self-end">
          {terminal.map((item, index) => (
            <TerminalAttachmentChip key={index} attachment={item} sent />
          ))}
        </div>
      )}
      {elements.length > 0 && (
        <div className="mt-1 flex flex-wrap justify-end gap-1 self-end">
          {elements.map((item, index) => (
            <ElementAttachmentChip key={index} element={item} sent />
          ))}
        </div>
      )}
    </UserShell>
  )
}

const REPORT_ICON: Record<string, AgentTask['status'] | undefined> = {
  finished: 'completed',
  failed: 'failed',
  stopped: 'stopped',
}

/** The logo of the helper a relayed message went to: the same mark its row and report show. */
function RelayIcon({ name, address }: { name: string; address: string }) {
  const agents = useContext(ThreadAgents)
  const threadProvider = useContext(ThreadProvider)
  const agent = agents.findLast((task) => task.address === address || task.agentId === address || task.name === name)
  const provider = agent?.provider ?? threadProvider
  return provider ? <ProviderIcon provider={provider} size={12} /> : <Bot size={12} />
}

/**
 * What a sub-agent sent back, drawn like its card where it started: its model's icon, its name, the same
 * status words, and the report. Opening it shows that agent's conversation.
 */
function TaskReport({
  memoryKey,
  report,
  onOpenAgent,
}: {
  memoryKey: string | undefined
  report: { name: string; verb: string; body: string }
  onOpenAgent?: (agentId: string) => void
}) {
  useLanguage()
  const agents = useContext(ThreadAgents)
  const agent = agents.findLast((task) => task.name === report.name)
  const status = REPORT_ICON[report.verb]
  // A helper's report is for the lead, so it folds to a preview.
  const [expanded, setExpanded] = useRememberedOpen(memoryKey)
  const [long, setLong] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  // Whether the report runs past its preview; measured while folded, kept while open.
  useLayoutEffect(() => {
    const el = body.current
    if (el && !expanded) setLong(el.scrollHeight > el.clientHeight + 1)
  }, [report.body, expanded])
  return (
    <div className="task-report my-1 flex flex-col rounded-(--radius-m) border border-(--line)">
      <Button
        variant="ghost"
        type="button"
        className="flex h-auto w-full items-center justify-start gap-2.5 whitespace-normal rounded-(--radius-m) p-[8px_12px] text-left font-normal disabled:opacity-100"
        disabled={!agent}
        onClick={() => agent && onOpenAgent?.(agent.agentId)}
        aria-label={agent ? translate('Open agent {0}', { 0: report.name }) : undefined}
      >
        <HelperIcon task={agent} />
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="truncate font-semibold text-foreground">{report.name}</span>
          {agent && <RoleTag task={agent} />}
          <span className="inline-flex flex-none items-center gap-1 text-caption text-muted-foreground">
            {status && <TaskStatusIcon status={status} />}
            {translate(REPORT_STATUS[report.verb] ?? report.verb)}
          </span>
        </span>
        {agent && <ChevronRight size={14} className={CARET_CLASS} />}
      </Button>
      <div className="flex flex-col items-start px-3 pb-2 pl-[50px]">
        <MarkdownText
          ref={body}
          density="compact"
          className={`msg assistant w-full text-muted-foreground ${
            expanded
              ? ''
              : `max-h-[7.5rem] overflow-hidden ${long ? '[mask-image:linear-gradient(to_bottom,black_55%,transparent)]' : ''}`
          }`}
        >
          {report.body}
        </MarkdownText>
        {long && (
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 mt-0.5"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? translate('Show less') : translate('Show full report')}
            <ChevronDown size={13} className={`transition-transform ${expanded ? 'rotate-180' : ''}`} />
          </Button>
        )}
      </div>
    </div>
  )
}
