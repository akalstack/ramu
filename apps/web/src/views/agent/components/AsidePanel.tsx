import { VIEW_ONLY_WRITE_NOTICE } from '../../../composer/viewerAccess'
import { t as translate, useLanguage } from '../../../i18n'
import { Button } from '@/components/desktop-button'
import { MessageCircleDashed, NewThreadGlyph, Paperclip, ProjectGlyph, Quote, RotateCcw, Trash2, X } from '@/icons'
import { useEffect, useRef, useState } from 'react'
import { DEFAULT_AGENT_SETTINGS, type AgentSettings, type Aside, type Attachment } from '@ramu/shared/types'
import { asideDraft, asideExchange } from '@ramu/shared/chat/asideDraft'
import {
  questionCount,
  quotedQuestion,
  sideChat,
  withPendingQuestion,
  type PendingQuestion,
} from '@ramu/shared/chat/sideChat'
import { putBackUnsent } from '@ramu/shared/outbox'
import { Composer } from '../../../composer/Composer'
import { usePanelDraft } from '../../../composer/usePanelDraft'
import { notifyError } from '../../../chat/Notifications'
import { focusComposer } from '../../../composer/ComposerInput'
import { ModelBar } from '../../../models/ModelBar'
import { useModelSets } from '../../../models/ModelSets'
import { resolveWorkModel, withWorkModel } from '@ramu/shared/providers/workModel'
import { useAppSettings } from '../../../settings/AppSettings'
import { arrivedFiles, uploadsSettled } from '../../../composer/uploads'
import { errorText } from '../../../lib/errors'
import { useHost } from '../../../workspace/HostProvider'
import { composerInset } from '../lib/composerInset'
import { type AsideTarget } from '../types'
import type { TranscriptRow } from '../lib/transcriptRows'
import { ChatStatus } from '../../../chat/ChatMotion'
import { AssistantText } from './AssistantText'
import {
  GHOST_TEXT_BUTTON_CLASS,
  ICON_BUTTON_CLASS,
  COMPOSER_OVER_CLASS,
  PANEL_HEADER_CLASS,
  PANEL_LABEL_CLASS,
  PANEL_TITLE_CLASS,
} from '../styles'
import { Message, MessageContent } from '@/components/ui/message'
import { UserBubble } from './UserMessage'
import { TranscriptList } from './TranscriptList'

const QUOTE_CLASS =
  'aside-quote m-0 p-[8px_12px] [border-left:2px_solid_var(--line-2)] text-muted-foreground text-chat leading-[1.55] whitespace-pre-wrap [overflow-wrap:anywhere] max-h-[160px] overflow-auto'

/**
 * The thread's one side chat, like Claude's /btw: questions about the work that the agent never sees, answered
 * read-only, kept in one conversation as on the phone. A passage picked in the thread rides with the next question;
 * the whole chat is cleared with the trash button or carried into a new thread.
 */
export function AsidePanel({
  sessionId,
  asides,
  open,
  taskId,
  settings,
  onClose,
  onQuote,
  onPromote,
  readOnly = false,
  chat = false,
  tab = false,
}: {
  /** Fills a tab of the workspace panel, which has its own close button and keys. */
  tab?: boolean
  readOnly?: boolean
  /** Beside one of the person's chats, which it carries on into a new chat. */
  chat?: boolean
  sessionId: string
  /** The model chosen in the thread's composer, which answers the aside unless one is picked for it. */
  settings?: AgentSettings
  asides: Aside[]
  open: AsideTarget
  taskId?: string
  onClose: () => void
  onQuote: (text: string) => void
  /** Opens a new thread whose message box holds the aside, so it can carry on as work of its own. */
  onPromote: (draft: string) => void
}) {
  useLanguage()
  const { id: hostId, invoke } = useHost()
  // Shown as asked while it is on its way, as the thread's messages are.
  const [asking, setAsking] = useState<PendingQuestion | null>(null)
  const asked = questionCount(sideChat(asides).messages)
  const { messages, continueId, waiting } = withPendingQuestion(sideChat(asides), asking)
  // Let go once the host has it, so deleting the aside never brings it back.
  useEffect(() => {
    setAsking((current) => (current && asked > current.after ? null : current))
  }, [asked])
  const latest = asides.find((entry) => entry.id === continueId)
  const { draft, setDraft, putBack } = usePanelDraft(`aside:${sessionId}`)
  // The passage the next question is about; it leaves with that question.
  const [passage, setPassage] = useState(open.quote)
  const [error, setError] = useState<string | null>(null)
  const composer = useRef<HTMLDivElement>(null)
  // Sending goes to the end and follows from there, as in the thread.
  const scrollToEnd = useRef<(() => void) | null>(null)
  const [jumpSlot, setJumpSlot] = useState<HTMLDivElement | null>(null)
  const [files, setFiles] = useState<Attachment[]>([])
  // The model and login that answer start as the thread's current choice in its composer, or the one Settings names
  // for asides, and follow the thread until one is picked here with the thread's own picker. A pick lasts while the
  // panel is open, so a follow-up keeps the model and login the person chose.
  const asideModel = useAppSettings().preferences.asideModel ?? null
  const { preferences: models } = useModelSets()
  const thread = settings ?? DEFAULT_AGENT_SETTINGS
  const [picked, setPicked] = useState<AgentSettings | null>(null)
  const answering = picked ?? withWorkModel(thread, resolveWorkModel(asideModel, { thread, models }))
  useEffect(() => {
    setPassage(open.quote)
    setError(null)
    // The passage just picked is shown at the end.
    scrollToEnd.current?.()
    if (!open.keepFocus) requestAnimationFrame(() => focusComposer(composer.current))
    // Each side question is a new target, even on the same passage.
  }, [open])
  useEffect(() => {
    if (tab) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, tab])
  const ask = async (typed: string, attached: Attachment[]) => {
    const question = typed.trim() || (attached.length ? translate('What is in the attached files?') : '')
    if (readOnly || !question || waiting) return
    setError(null)
    scrollToEnd.current?.()
    setAsking({
      text: question,
      at: Date.now(),
      after: asked,
      ...(passage ? { quote: passage } : {}),
      attachments: attached,
    })
    setDraft('')
    setPassage('')
    setFiles([])
    try {
      await sendQuestion(question, await uploadsSettled(attached))
    } catch (reason) {
      // Back in the box, above anything typed since.
      setAsking(null)
      // Closed by now: the passage is kept with its question, and the failure is said where the person is.
      if (!putBack(typed, quotedQuestion(typed, passage))) notifyError(errorText(reason), translate('Could not ask'))
      setPassage((current) => current || passage)
      setFiles((current) => [...arrivedFiles(attached), ...current])
      setError(errorText(reason))
    }
  }
  const waitingNow = useRef(waiting)
  waitingNow.current = waiting
  const askLatest = useRef(ask)
  askLatest.current = ask
  // A question typed as /btw in the thread's message box is asked as the panel opens on it.
  const handled = useRef<typeof open | null>(null)
  useEffect(() => {
    if (!open.ask || handled.current === open) return
    handled.current = open
    const question = open.ask
    // One answer at a time: while the last question waits for its own, this one is kept in the box.
    if (waitingNow.current) setDraft((current) => putBackUnsent(current, question))
    else void askLatest.current(question, [])
  }, [open, setDraft])
  const sendQuestion = async (question: string, attached: Attachment[]) => {
    // The first question carries its passage natively; later ones continue the same aside with the passage inline.
    await invoke(
      'aside.ask',
      sessionId,
      latest?.id ?? null,
      latest ? latest.quote : passage,
      latest ? latest.quoteFrom : open.from,
      latest ? quotedQuestion(question, passage) : question,
      settings,
      {
        ...(picked
          ? {
              model: {
                provider: picked.provider,
                model: picked.model,
                effort: picked.effort,
                ...(picked.accountId ? { accountId: picked.accountId } : {}),
              },
            }
          : {}),
        ...(attached.length ? { attachmentIds: attached.map((file) => file.id) } : {}),
      },
    )
  }
  const clear = () => {
    if (readOnly) return
    void Promise.all(asides.map((entry) => invoke('aside.delete', sessionId, entry.id))).catch((e) =>
      setError(errorText(e)),
    )
  }
  // Only the latest answer can be asked again, as the question it failed on is the one still open.
  const retry = () => {
    if (readOnly || !continueId) return
    setError(null)
    scrollToEnd.current?.()
    void invoke('aside.retry', sessionId, continueId).catch((e) => setError(errorText(e)))
  }
  const carried = asideDraft(messages)
  const rows: TranscriptRow[] = messages.map((message, index) => ({
    key: `aside-${message.role}:${message.id}`,
    render: () =>
      message.role === 'user' ? (
        <div className="flex flex-col gap-2">
          {message.quote && <blockquote className={QUOTE_CLASS}>{message.quote}</blockquote>}
          <Message align="end">
            <MessageContent className="items-end">
              {message.attachments?.length ? (
                <span className="flex max-w-full flex-wrap justify-end gap-1">
                  {message.attachments.map((file) => (
                    <span
                      key={file.id}
                      className="inline-flex min-w-0 max-w-full items-center gap-1 text-caption text-muted-foreground"
                    >
                      <Paperclip size={12} className="flex-none" />
                      <span className="truncate">{file.name}</span>
                    </span>
                  ))}
                </span>
              ) : null}
              <UserBubble>{message.text}</UserBubble>
            </MessageContent>
          </Message>
        </div>
      ) : (
        <div className={`aside-answer flex flex-col gap-0.5${message.error ? ' error text-bad' : ''}`}>
          {message.error ? (
            <div className="flex flex-col items-start gap-1">
              <p className="error text-bad small text-caption m-0">{message.text}</p>
              {!readOnly && index === messages.length - 1 && (
                <Button variant="ghost" size="sm" className={GHOST_TEXT_BUTTON_CLASS} onClick={retry}>
                  <RotateCcw size={12} />
                  {translate('Try again')}
                </Button>
              )}
            </div>
          ) : (
            <AssistantText
              event={{ kind: 'text', text: message.text, at: message.at }}
              generating={false}
              actions={false}
              taskId={taskId}
            />
          )}
          {!message.error && (
            // One action per answer: the question and its answer go into the thread's message, where the person
            // can trim them before sending.
            <div className="aside-answer-actions [&_.ghost.small]:text-muted-foreground [&_.ghost.small]:gap-[5px] flex items-center ml-[-8px]">
              <Button
                variant="ghost"
                size="sm"
                className={GHOST_TEXT_BUTTON_CLASS}
                disabled={readOnly}
                title={
                  chat
                    ? translate('Adds this question and answer to your message in the conversation. Nothing is sent.')
                    : translate('Adds this question and answer to your message in the thread. Nothing is sent.')
                }
                onClick={() => onQuote(asideExchange(messages[index - 1]?.text ?? '', message.text))}
              >
                <Quote size={12} />
                {translate('Add to message')}
              </Button>
            </div>
          )}
        </div>
      ),
  }))
  if (waiting)
    rows.push({ key: 'aside-thinking', render: () => <ChatStatus label={translate('Thinking about your question')} /> })
  if (!messages.length && !passage)
    rows.push({
      key: 'aside-hint',
      render: () => (
        <p className="muted text-muted-foreground small text-caption">
          {chat
            ? translate('Ask without interrupting the conversation. Replies stay here.')
            : translate('Ask without interrupting the thread. Replies stay here.')}
        </p>
      ),
    })
  if (passage)
    rows.push({
      key: 'aside-passage',
      render: () => (
        <blockquote className={`${QUOTE_CLASS} relative pr-8`}>
          <span className={PANEL_LABEL_CLASS}>
            {open.from === 'user'
              ? translate('You wrote')
              : chat
                ? translate('From the conversation')
                : translate('From the thread')}
          </span>
          {passage}
          <Button
            variant="ghost"
            size="icon-xs"
            className={`${ICON_BUTTON_CLASS} absolute top-1 right-1`}
            aria-label={translate('Remove quote')}
            onClick={() => setPassage('')}
          >
            <X size={12} />
          </Button>
        </blockquote>
      ),
    })
  return (
    <aside
      className={
        tab
          ? 'aside-panel flex flex-1 min-h-0 min-w-0 flex-col overflow-hidden'
          : 'agent-panel absolute inset-[0_0_0_auto] z-6 w-[min(440px,_100%)] flex flex-col bg-surface [box-shadow:var(--shadow-float)] [animation:fade_0.12s_var(--ease)] [box-sizing:border-box] min-w-0 max-w-full overflow-hidden [border-left:var(--pane-border-width)_solid_var(--pane-border-color)] aside-panel'
      }
      aria-label={translate('Side questions')}
    >
      <header className={PANEL_HEADER_CLASS}>
        <MessageCircleDashed size={14} />
        <span className={PANEL_TITLE_CLASS}>{translate('Side questions')}</span>
        <span className="grow flex-1 min-w-0 text-left" />
        {carried && (
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            disabled={readOnly}
            aria-label={chat ? translate('Continue in a new project') : translate('Continue in a new thread')}
            title={
              chat
                ? translate(
                    'Continue in a new project. Your side questions stay here, and nothing is sent until you send it.',
                  )
                : translate(
                    'Continue in a new thread. Your side questions stay here, and nothing is sent until you send it.',
                  )
            }
            onClick={() => onPromote(carried)}
          >
            {chat ? <ProjectGlyph size={14} /> : <NewThreadGlyph size={14} />}
          </Button>
        )}
        {asides.length > 0 && (
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            disabled={readOnly}
            aria-label={translate('Delete side questions')}
            title={translate('Delete side questions')}
            onClick={clear}
          >
            <Trash2 size={13} />
          </Button>
        )}
        {!tab && (
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            aria-label={translate('Close')}
            title={translate('Close (Esc)')}
            onClick={onClose}
          >
            <X size={14} />
          </Button>
        )}
      </header>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <TranscriptList
          layout="aside"
          conversation={`${hostId}:${sessionId}:aside`}
          rows={rows}
          header={null}
          initial={undefined}
          everything={false}
          pinned={null}
          working={waiting}
          scrollToEnd={scrollToEnd}
          jumpSlot={jumpSlot}
        />
        <div ref={composerInset} className={COMPOSER_OVER_CLASS}>
          <div ref={setJumpSlot} className="pointer-events-none! relative h-0 w-full" />
          {readOnly && (
            <p role="status" className="px-0.5 text-caption text-muted-foreground">
              {translate(VIEW_ONLY_WRITE_NOTICE)}
            </p>
          )}
          {error && <p className="error text-bad small text-caption aside-error m-[0_4px_6px]">{error}</p>}
          {/* The thread's own composer, with its files and a model of its own, without the queue an aside has no use for. */}
          <div ref={composer} className="aside-composer min-w-0 pb-2.5">
            <Composer
              value={draft}
              scopeId={taskId}
              onChange={setDraft}
              onSubmit={(_context, files) => ask(draft, files)}
              placeholder={messages.length ? translate('Follow up…') : translate('Ask about this…')}
              submitLabel={translate('Ask a side question')}
              disabled={readOnly || waiting}
              attachments={files}
              onAttachmentsChange={readOnly ? undefined : setFiles}
              allowEmpty={files.length > 0}
              controls={<ModelBar settings={answering} onChange={setPicked} disabled={readOnly || waiting} />}
            />
          </div>
        </div>
      </div>
    </aside>
  )
}
