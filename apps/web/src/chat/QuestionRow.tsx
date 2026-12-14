import { t, useLanguage } from '../i18n'
import { cn } from 'cn'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { FoldPanel } from './FoldPanel'
import { ChevronRight, ShieldQuestion } from '@/icons'
import { Button } from '@/components/desktop-button'
import { ResolvedRequestRow, ResolvedSection } from '../views/agent/components/ResolvedRequestRow'
import { questionKey, questionAnswer, type QuestionRequest, type QuestionState } from '@ramu/shared/chat/questions'

export function QuestionRow({
  request,
  status,
  pending,
  onOpen,
}: {
  request: QuestionRequest
  status: QuestionState
  pending: boolean
  onOpen?: (requestId: string) => void
}) {
  useLanguage()
  const summary = request.dependsOn || request.questions[0]?.question
  const count =
    request.questions.length === 1 ? t('Asked a question') : t('Asked {0} questions', { '0': request.questions.length })
  if (pending)
    return (
      <Button
        variant="secondary"
        type="button"
        className="question-row [&:is(button).pending]:flex-row [&:is(button).pending]:items-center [&:is(button).pending]:gap-2 [&:is(button).pending]:w-full [&:is(button).pending]:h-auto [&:is(button).pending]:bg-raised [&:is(button).pending]:text-foreground [&:is(button).pending]:font-normal [&:is(button).pending]:text-left [&:is(button).pending]:whitespace-normal [&:is(button).pending:hover]:bg-fill-hover focus:outline-none focus-visible:bg-fill-hover focus:ring-0 focus:[border-color:transparent] [&_.caret]:flex-none [&_.caret]:text-muted-foreground flex flex-col gap-1.5 m-[8px_0] p-[8px_12px] [border:1px_solid_transparent] rounded-(--radius-m) bg-fill pending"
        data-question-request={request.requestId}
        onClick={() => onOpen?.(request.requestId)}
      >
        <ShieldQuestion size={13} />
        <span className="question-row-text flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
          <strong>{count}</strong>
          <span className="muted text-muted-foreground"> · {summary}</span>
        </span>
        <span className="question-row-state flex-none text-need text-caption">{t('Waiting for your answer')}</span>
        <ChevronRight
          size={13}
          className="caret [&.open]:[transform:rotate(90deg)] [:is(.tool-group,_.tool)_>_[data-slot='collapsible-trigger']:is(:hover,_:focus-visible)_&]:opacity-100 [:is(.tool-group,_.tool)[data-open]_>_[data-slot='collapsible-trigger']_>_&]:[transform:rotate(90deg)] text-muted-foreground flex-none [transition:transform_0.15s_var(--ease)]"
        />
      </Button>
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
      openKey={`question:${request.requestId}`}
      data={{ 'data-question-request': request.requestId }}
      className="question-row"
      icon={<ShieldQuestion size={13} />}
      text={`${count} · ${outcome}${status.reason ? `: ${status.reason}` : ''}${summary ? ` · ${summary}` : ''}`}
    >
      <ResolvedSection first>
        <dl className="question-row-answers flex flex-col gap-3 m-0">
          {request.questions.map((q) => {
            const answer = questionAnswer(status.answers, questionKey(q))
            const selected = new Set(answer ? (q.multiSelect ? answer.split(', ') : [answer]) : [])
            return (
              <Collapsible key={questionKey(q)} className="flex flex-col gap-1.5 min-w-0">
                <dt className="text-muted-foreground">
                  {q.options.length > 0 ? (
                    <CollapsibleTrigger
                      render={<Button variant="ghost" />}
                      className="flex w-full items-start justify-between gap-3 h-auto px-3 py-1.5 text-left text-caption leading-5 whitespace-normal font-normal"
                    >
                      <span className="min-w-0 wrap-anywhere">{q.question}</span>
                      <ChevronRight
                        size={14}
                        aria-hidden
                        className="mt-[3px] flex-none text-muted-foreground [transition:transform_0.15s_var(--ease)] [[data-open]_>_&]:rotate-90"
                      />
                    </CollapsibleTrigger>
                  ) : (
                    <span className="block px-3 leading-5 wrap-anywhere">{q.question}</span>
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
                                  <span className="block text-caption text-muted-foreground">{option.description}</span>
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
              </Collapsible>
            )
          })}
        </dl>
      </ResolvedSection>
    </ResolvedRequestRow>
  )
}
