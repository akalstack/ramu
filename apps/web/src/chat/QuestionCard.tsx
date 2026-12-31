import { SCROLL_IN_MARGIN } from '@/components/scroll-in-margin'
import { t, useLanguage } from '../i18n'
import { Textarea } from '@/components/desktop-input'
import { OptionList, OptionRow } from '@/components/option-list'
import { cn } from 'cn'
import { Fragment, useEffect, useId, useRef, useState } from 'react'
import { actionRequest, answersFitRow } from '@ramu/shared/chat/answerRow'
import { questionOptionRows } from '@ramu/shared/questionOptions'
import { InlineAction } from '@/components/inline-action'
import { ChevronLeft, ChevronRight, ShieldQuestion } from '@/icons'
import { ComposerTraySection } from '../composer/ComposerTraySection'
import { Pill } from '@/components/tone'
import { Button } from '@/components/desktop-button'
import {
  questionKey,
  questionAnswer,
  questionPreview,
  type QuestionRequest,
  type QuestionState,
} from '@ramu/shared/chat/questions'
import { ActionAnswers } from './ActionAnswers'
import { Folded } from './FoldedText'
import type { RowActionRequest } from '@ramu/shared/chat/threadRowView'
import { useHost } from '../workspace/HostProvider'
import { errorText } from '../workspace/TaskPane'
import { MarkdownText } from './MarkdownText'
import { QuestionMarkdown } from './QuestionMarkdown'
import {
  opensFor,
  takesKeyboardFor,
  useQuestionDrafts,
  useQuestionForm,
  useQuestionStep,
  useShownQuestion,
  type QuestionFocus,
} from './questionForms'

const EMPTY: QuestionState = { answers: {}, drafts: {}, waiting: false }

/**
 * Questions waiting for the user are the first row of the tray the message box rests on, with goals and queued messages:
 * one question at a time, numbered options, and the transcript keeps a row where the agent asked. `inCard` leaves out
 * the tray's own line, for a card that already says who asks and has the width of its own. The question shown has one
 * open form in the window: opening it here, at the `place` this is, folds the other, and `shown` says whether the
 * person can see this one. A card opens and closes its own form, so it names no place.
 */
export function QuestionDock({
  sessionId,
  taskId,
  requests,
  states,
  open,
  onOpenChange,
  focus,
  place = null,
  inCard = false,
  shown = true,
}: {
  sessionId: string
  /** The thread, so a question asking the person to act can open its browser, computer or device. */
  taskId?: string
  requests: QuestionRequest[]
  states: Map<string, QuestionState>
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The last time the person asked for a question here; it opens and takes the keyboard once. */
  focus: QuestionFocus | null
  /** Names this form among those of the same question, the same each time it is drawn. */
  place?: string | null
  inCard?: boolean
  shown?: boolean
}) {
  useLanguage()
  const [index, show] = useShownQuestion(
    place,
    requests.map((request) => request.requestId),
  )
  const request = requests[index]
  const { elsewhere, take } = useQuestionForm(request?.requestId ?? null, place, open && shown)
  const expanded = open && !elsewhere
  useEffect(() => {
    if (!focus || !opensFor(focus)) return
    show(focus.requestId)
    onOpenChange(true)
    take(focus.requestId)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each time it is asked for
  }, [focus])
  if (!request) return null
  const status = states.get(request.requestId) ?? EMPTY
  const blocking = request.responseMode !== 'message' || status.waiting
  const remaining = request.questions.filter((q) => !questionAnswer(status.answers, questionKey(q)))
  const turnTo = (id: string) => {
    show(id)
    if (expanded) take(id)
  }
  const pager = requests.length > 1 && (
    <span className="question-dock-pager inline-flex items-center gap-0.5 tabular-nums">
      <Button
        variant="ghost"
        size="icon-xs"
        className="ghost bg-transparent border-transparent hover:bg-hover popup-open:bg-hover icon size-(--action-size) flex-none justify-center small-icon"
        aria-label={t('Previous question')}
        disabled={index === 0}
        onClick={() => turnTo(requests[index - 1]!.requestId)}
      >
        <ChevronLeft size={13} />
      </Button>
      <span className="muted text-muted-foreground small text-caption">
        {index + 1}/{requests.length}
      </span>
      <Button
        variant="ghost"
        size="icon-xs"
        className="ghost bg-transparent border-transparent hover:bg-hover popup-open:bg-hover icon size-(--action-size) flex-none justify-center small-icon"
        aria-label={t('Next question')}
        disabled={index === requests.length - 1}
        onClick={() => turnTo(requests[index + 1]!.requestId)}
      >
        <ChevronRight size={13} />
      </Button>
    </span>
  )
  const action = taskId ? actionRequest(sessionId, request.requestId, request.questions) : null
  const form = action ? (
    <ActionCard key={request.requestId} request={request} action={action} taskId={taskId!} inCard={inCard} />
  ) : (
    <QuestionForm
      key={request.requestId}
      sessionId={sessionId}
      taskId={taskId}
      inCard={inCard}
      request={request}
      status={status}
      focus={expanded && focus?.requestId === request.requestId ? focus : null}
      // Working in it keeps it here, as opening it does.
      onUse={expanded ? take : undefined}
    />
  )
  if (inCard)
    return (
      <div className="flex min-w-0 flex-col gap-1.5" role="region" aria-label={t('Questions from the agent')}>
        {pager && <span className="self-end">{pager}</span>}
        {form}
      </div>
    )
  return (
    <ComposerTraySection
      className={`question-dock${blocking ? ' blocking' : ''}`}
      role="region"
      aria-label={t('Questions from the agent')}
      open={expanded}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (next) take()
      }}
      icon={<ShieldQuestion />}
      title={
        blocking
          ? t('The agent is waiting for your answer')
          : t('{0} waiting for your answer', {
              '0': remaining.length === 1 ? t('1 question') : t('{0} questions', { '0': remaining.length }),
            })
      }
      actions={pager}
    >
      {form}
    </ComposerTraySection>
  )
}

/** Something to go and do: what and why, then the place and the answers in one row, with nothing to fill in or send. */
function ActionCard({
  request,
  action,
  taskId,
  inCard,
}: {
  request: QuestionRequest
  action: RowActionRequest
  taskId: string
  inCard: boolean
}) {
  const { question, detail } = request.questions[0]!
  return (
    <div
      className={cn('question-card question-dock-card', inCard && 'in-card')}
      data-question-request={request.requestId}
    >
      <div className={cn('question-dock-body', !inCard && `scroll-fade-y ${SCROLL_IN_MARGIN}`)}>
        <QuestionMarkdown taskId={taskId} className="question-asked">
          {question}
        </QuestionMarkdown>
        {detail && (
          <div className="question-detail text-caption text-muted-foreground">
            <Folded text={detail} lines={4} memoryKey={`why:${request.requestId}`}>
              <MarkdownText density="compact" className="[font-size:inherit] text-inherit">
                {detail}
              </MarkdownText>
            </Folded>
          </div>
        )}
      </div>
      <ActionAnswers request={action} taskId={taskId} />
    </div>
  )
}

function QuestionForm({
  sessionId,
  taskId,
  request,
  status,
  focus,
  onUse,
  inCard,
}: {
  sessionId: string
  taskId?: string
  request: QuestionRequest
  status: QuestionState
  focus: QuestionFocus | null
  onUse?: () => void
  inCard: boolean
}) {
  useLanguage()
  const { invoke } = useHost()
  const [drafts, setDrafts] = useQuestionDrafts(request.requestId, status.drafts, async (next) =>
    invoke('agent.questionDraft', sessionId, request.requestId, next),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const together = request.grouping !== 'independent'
  const questions = request.questions
  const firstOpen = Math.max(
    0,
    questions.findIndex((q) => !questionAnswer(status.answers, questionKey(q))),
  )
  const [page, setPage] = useQuestionStep(request.requestId, firstOpen)
  const root = useRef<HTMLDivElement>(null)
  const askedId = useId()
  // Opened from the transcript: keys 1–9 pick an option right away. A question that just arrived does not take the caret.
  useEffect(() => {
    if (focus && takesKeyboardFor(focus)) root.current?.focus({ preventScroll: true })
  }, [focus])
  // Options a question keeps under "More options" stay folded until the person opens them.
  const [showMore, setShowMore] = useState(false)
  const q = questions[Math.min(page, questions.length - 1)]!
  const key = questionKey(q)
  const answered = questionAnswer(status.answers, key)
  const value = answered ?? questionAnswer(drafts, key) ?? ''
  // An answer is either picked options or your own text, never both: the box only shows text you typed.
  const labels = new Set(q.options.map((option) => option.label))
  const picked = value ? (q.multiSelect ? value.split(', ') : [value]).filter((part) => labels.has(part)) : []
  const pickedOnly = picked.length > 0 && picked.length === (q.multiSelect ? value.split(', ').length : 1)
  const selected = new Set(pickedOnly ? picked : [])
  const typed = pickedOnly ? '' : value
  const optionRows = questionOptionRows(q.options, { expanded: showMore, picked: selected })
  // A heading starts a list of its own, so the choices under it stay together.
  const optionGroups: { heading?: string; rows: typeof optionRows.rows }[] = []
  for (const row of optionRows.rows) {
    if (row.heading || !optionGroups.length) optionGroups.push({ heading: row.heading, rows: [] })
    optionGroups.at(-1)!.rows.push(row)
  }
  const unanswered = questions.filter((entry) => !questionAnswer(status.answers, questionKey(entry)))
  const filled = (entry: typeof q) => !!questionAnswer(drafts, questionKey(entry))?.trim()
  const last = page >= questions.length - 1
  const send = async (keys: string[]) => {
    setBusy(true)
    setError(null)
    try {
      await invoke(
        'agent.replyQuestion',
        sessionId,
        request.requestId,
        Object.fromEntries(keys.map((k) => [k, questionAnswer(drafts, k) ?? ''])),
      )
      // A separate answer moves on to the next question still open.
      const next = questions.findIndex(
        (entry, index) =>
          index > page && !questionAnswer(status.answers, questionKey(entry)) && !keys.includes(questionKey(entry)),
      )
      if (!together && next >= 0) setPage(next)
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }
  const dismiss = async () => {
    setBusy(true)
    setError(null)
    try {
      await invoke('agent.dismissQuestion', sessionId, request.requestId)
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }
  // Picking an option replaces typed text; with several allowed, it toggles among the picked options.
  const choose = (label: string) =>
    setDrafts((old) => {
      const current = q.multiSelect ? [...selected] : []
      return {
        ...old,
        [key]: q.multiSelect
          ? (current.includes(label) ? current.filter((v) => v !== label) : [...current, label]).join(', ')
          : label,
      }
    })
  const canSendAll = !busy && unanswered.every(filled)
  // Separate questions can still go back in one message: every answer filled in so far, sent at once.
  const ready = together ? [] : unanswered.filter(filled)
  /** Enter moves on: next question, or send when everything this request needs is filled in. */
  const advance = () => {
    if (!together && !answered && value.trim()) return void send([key])
    if (!last) return setPage(page + 1)
    if (together && canSendAll) void send(unanswered.map(questionKey))
  }
  const onKeyDown = (event: React.KeyboardEvent) => {
    const typing =
      event.target instanceof HTMLTextAreaElement ||
      (event.target instanceof HTMLInputElement && event.target.type === 'text')
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing &&
      (typing || event.target === root.current)
    ) {
      event.preventDefault()
      advance()
      return
    }
    if (!typing && /^[1-9]$/.test(event.key) && !answered) {
      const option = q.options[Number(event.key) - 1]
      if (option) {
        event.preventDefault()
        choose(option.label)
      }
    }
  }
  return (
    <div
      ref={root}
      className={cn('question-card question-dock-card', inCard && 'in-card')}
      data-question-request={request.requestId}
      tabIndex={-1}
      onFocus={() => onUse?.()}
      onKeyDown={onKeyDown}
    >
      {questions.length > 1 && (
        <div className="question-dock-step text-caption text-muted-foreground tabular-nums">
          {t('Question {0} of {1}', { '0': page + 1, '1': questions.length })}
        </div>
      )}
      <div className={cn('question-dock-body', !inCard && `scroll-fade-y ${SCROLL_IN_MARGIN}`)}>
        {request.dependsOn && (
          <p className="small text-caption question-dock-needed m-0">
            <span className="muted text-muted-foreground">{t('Answer needed for: ')}</span>
            {questionPreview(request.dependsOn)}
          </p>
        )}
        {request.goAheadAt && !answered && (
          <p className="muted text-muted-foreground small text-caption question-dock-note m-0">
            {t('Goes ahead with the recommended answer at {0} if nobody answers.', {
              '0': new Date(request.goAheadAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            })}
          </p>
        )}
        {questions.length > 1 && (
          <p className="muted text-muted-foreground small text-caption question-dock-note m-0">
            {together
              ? t('These questions are related. Send their answers together.')
              : t('Each answer can be sent separately.')}
          </p>
        )}
        {/* Outside the fieldset, so its links and pictures still open once the choices are off. */}
        <QuestionMarkdown key={`asked:${key}`} id={askedId} taskId={taskId} className="question-asked">
          {q.question}
        </QuestionMarkdown>
        <fieldset key={key} disabled={busy || !!answered} aria-labelledby={askedId}>
          {q.detail && (
            <MarkdownText density="compact" className="question-detail">
              {q.detail}
            </MarkdownText>
          )}
          {q.options.length > 0 && (
            <div className="question-options grid gap-2">
              {optionGroups.map(({ heading, rows }) => (
                <Fragment key={rows[0]!.option.label}>
                  {heading && (
                    <span className="question-option-group text-caption font-medium text-muted-foreground pt-1">
                      {heading}
                    </span>
                  )}
                  <OptionList row={answersFitRow(questions)}>
                    {rows.map(({ option, index }) => (
                      <OptionRow
                        key={option.label}
                        multi={q.multiSelect}
                        // Named for this form too: a folded one of the same question stays in the page, and would share its choice.
                        name={`${askedId}:${request.requestId}:${key}`}
                        checked={selected.has(option.label)}
                        onChange={() => choose(option.label)}
                        hotkey={index < 9 ? index + 1 : undefined}
                        description={
                          option.description && (
                            <QuestionMarkdown taskId={taskId} className="question-option-description">
                              {option.description}
                            </QuestionMarkdown>
                          )
                        }
                      >
                        {option.label}
                        {q.recommended === option.label && (
                          <Pill className="ml-1.5 align-middle">{t('Recommended')}</Pill>
                        )}
                      </OptionRow>
                    ))}
                  </OptionList>
                </Fragment>
              ))}
              {(optionRows.hidden > 0 || showMore) && (
                <InlineAction className="justify-self-start" onClick={() => setShowMore(!showMore)}>
                  {optionRows.hidden > 0 ? t('More options') : t('Show less')}
                </InlineAction>
              )}
            </div>
          )}
          <Textarea
            rows={1}
            className="question-answer"
            aria-label={t('Answer: {0}', { '0': questionPreview(q.question) })}
            placeholder={q.options.length ? t('Or type your own answer') : t('Type your answer')}
            value={typed}
            maxLength={10000}
            onChange={(event) => setDrafts((old) => ({ ...old, [key]: event.target.value }))}
          />
          {answered && (
            <p className="outcome text-caption text-muted-foreground mt-1.5">
              {t('Answer submitted: {0}', { '0': answered })}
            </p>
          )}
        </fieldset>
        {error && (
          <p className="error text-bad" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="question-dock-actions flex flex-wrap items-center gap-2 pt-1">
        {!answered && (
          <Button
            variant="ghost"
            className="ghost bg-transparent border-transparent hover:bg-hover popup-open:bg-hover"
            disabled={busy}
            onClick={() => void dismiss()}
          >
            {t('Dismiss')}
          </Button>
        )}
        <span className="grow flex-1 min-w-0 text-left" />
        {page > 0 && (
          <Button variant="secondary" disabled={busy} onClick={() => setPage(page - 1)}>
            {t('Back')}
          </Button>
        )}
        {!together && !answered && (
          <Button
            variant={last && ready.length < 2 ? 'default' : 'secondary'}
            disabled={busy || !value.trim()}
            onClick={() => void send([key])}
          >
            {t('Send answer')}
          </Button>
        )}
        {last && ready.length > 1 && (
          <Button
            variant="default"
            disabled={busy}
            title={t('Send every answer filled in so far as one message')}
            onClick={() => void send(ready.map(questionKey))}
          >
            {t('Send {0} answers', { 0: ready.length })}
          </Button>
        )}
        {!last && (
          <Button variant={together ? 'default' : 'secondary'} disabled={busy} onClick={() => setPage(page + 1)}>
            {t('Next')}
          </Button>
        )}
        {together && last && (
          <Button
            variant="default"
            disabled={!canSendAll}
            title={canSendAll ? undefined : t('Answer every question first')}
            onClick={() => void send(unanswered.map(questionKey))}
          >
            {questions.length > 1 ? t('Send answers together') : t('Send answer')}
          </Button>
        )}
      </div>
    </div>
  )
}

/** Where the agent asked, in the transcript. While it waits, a click opens the question above the message box. */
export { QuestionRow } from './QuestionRow'
