import type { ComponentProps } from 'react'
import { useRememberedOpen } from '../views/agent/lib/openRows'
import { t, useLanguage } from '../i18n'
import { cn } from 'cn'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { FoldPanel } from './FoldPanel'
import { ChevronRight, ShieldQuestion } from '@/icons'
import { Button } from '@/components/desktop-button'
import { ResolvedRequestRow, ResolvedSection } from '../views/agent/components/ResolvedRequestRow'
import {
  questionKey,
  questionAnswer,
  questionPreview,
  type QuestionRequest,
  type QuestionState,
} from '@ramu/shared/chat/questions'
import { TranscriptRow } from './TranscriptRow'
import { QuestionMarkdown } from './QuestionMarkdown'

/** A question's choices, open or shut as the person left them. */
function ChoicesFold({ memoryKey, ...props }: ComponentProps<typeof Collapsible> & { memoryKey: string }) {
  const [open, setOpen] = useRememberedOpen(memoryKey)
  return <Collapsible {...props} open={open} onOpenChange={setOpen} />
}

export function QuestionRow({
  request,
  status,
  pending,
  onOpen,
  taskId,
}: {
  request: QuestionRequest
  status: QuestionState
  pending: boolean
  onOpen?: (requestId: string) => void
  /** The thread, so pictures and links its questions name can be read from its files. */
  taskId?: string
}) {
  useLanguage()
  const summary = questionPreview(request.dependsOn || request.questions[0]?.question || '')
  const count =
    request.questions.length === 1 ? t('Asked a question') : t('Asked {0} questions', { '0': request.questions.length })
  if (pending)
    return (
      <TranscriptRow
        label={`${count}: ${summary}`}
        glyph="needs-you"
        state={{ text: t('Waiting for your answer'), tone: 'warn' }}
        title={summary || count}
        note={summary ? count : undefined}
        ongoing
        asks
        actions={
          <Button variant="secondary" size="xs" className="mr-2 text-need" onClick={() => onOpen?.(request.requestId)}>
            {t('Answer')}
          </Button>
        }
        data-question-request={request.requestId}
      />
    )
  const outcome =
    status.outcome === 'obsolete'
      ? t('No longer needed')
      : status.outcome === 'dismissed'
        ? t('Dismissed')
        : status.outcome === 'answered'
          ? t('Answered')
          : t('Cancelled')
  return (
    <ResolvedRequestRow
      card
      openKey={`question:${request.requestId}`}
      data={{ 'data-question-request': request.requestId }}
      icon={<ShieldQuestion size={13} />}
      state={{ text: outcome, tone: status.outcome === 'answered' ? 'good' : 'muted' }}
      title={summary || count}
      note={[summary && count, status.reason].filter(Boolean).join(' · ')}
    >
      <ResolvedSection first>
        <dl className="question-row-answers flex flex-col gap-3 m-0">
          {request.questions.map((q) => {
            const answer = questionAnswer(status.answers, questionKey(q))
            const selected = new Set(answer ? (q.multiSelect ? answer.split(', ') : [answer]) : [])
            return (
              <ChoicesFold
                key={questionKey(q)}
                memoryKey={`choices:${request.requestId}:${questionKey(q)}`}
                className="flex flex-col gap-1.5 min-w-0"
              >
                <dt className="text-muted-foreground">
                  <QuestionMarkdown taskId={taskId} className="question-row-asked px-3 wrap-anywhere">
                    {q.question}
                  </QuestionMarkdown>
                  {q.options.length > 0 && (
                    <CollapsibleTrigger
                      render={<Button variant="ghost" />}
                      className="flex w-full items-center justify-start gap-1.5 h-auto px-3 py-1 text-left text-caption leading-5 font-normal"
                    >
                      {t('Choices')}
                      <ChevronRight
                        size={14}
                        aria-hidden
                        className="flex-none text-muted-foreground [transition:transform_0.15s_var(--ease)] [[data-open]_>_&]:rotate-90"
                      />
                    </CollapsibleTrigger>
                  )}
                </dt>
                <dd className="flex flex-col gap-2 m-0">
                  {q.options.length > 0 && (
                    <FoldPanel holds={q.options}>
                      <ul className="flex flex-col gap-1.5 m-0 px-3 py-1 list-none">
                        {q.options.map((option) => (
                          <li key={option.label}>
                            <label className="flex items-start gap-2">
                              <input
                                type={q.multiSelect ? 'checkbox' : 'radio'}
                                checked={selected.has(option.label)}
                                disabled
                                readOnly
                                className="flex-none mt-0.5"
                              />
                              <span
                                className={cn(
                                  'min-w-0 wrap-anywhere',
                                  selected.has(option.label) ? 'text-foreground' : 'text-muted-foreground',
                                )}
                              >
                                {option.label}
                                {option.description && (
                                  <QuestionMarkdown taskId={taskId} className="question-option-description">
                                    {option.description}
                                  </QuestionMarkdown>
                                )}
                              </span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    </FoldPanel>
                  )}
                  {answer ? (
                    <div className="flex flex-col gap-1 rounded-(--radius-s) bg-raised px-3 py-2.5">
                      <span className="text-caption leading-4 text-muted-foreground">{t('Answer')}</span>
                      <p className="m-0 whitespace-pre-wrap wrap-anywhere leading-5 font-semibold text-foreground">
                        {answer}
                      </p>
                    </div>
                  ) : (
                    <p className="m-0 px-3 text-muted-foreground">{t('No answer')}</p>
                  )}
                </dd>
              </ChoicesFold>
            )
          })}
        </dl>
      </ResolvedSection>
    </ResolvedRequestRow>
  )
}
