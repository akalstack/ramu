import { useEffect, useState } from 'react'
import { Input } from '@/components/desktop-input'
import { Button } from '@/components/desktop-button'
import { Check, ExternalLink, X } from '@/icons'
import type { AgentElicitation, ElicitationAction } from '@ramu/shared/types'
import type { QuestionState } from '@ramu/shared/chat/questions'
import { elicitationAnswers, elicitationOutcome } from '@ramu/shared/chat/resolvedRequests'
import { RESOLVED_TEXT_CLASS, ResolvedRequestRow, ResolvedSection } from '../views/agent/components/ResolvedRequestRow'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { TranscriptRow } from './TranscriptRow'
import { errorText } from '../workspace/TaskPane'

export function ElicitationCard({
  sessionId,
  request,
  status,
  pending,
}: {
  sessionId: string
  request: AgentElicitation
  status: QuestionState
  pending: boolean
}) {
  useLanguage()
  const { invoke } = useHost()
  const [values, setValues] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(
      request.fields
        .filter((field) => field.defaultValue !== undefined)
        .map((field) => [field.id, field.defaultValue!]),
    ),
    ...status.drafts,
    ...status.answers,
  }))
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!pending) return
    const timer = setTimeout(() => {
      void invoke('agent.elicitationDraft', sessionId, request.requestId, values).catch(() => {})
    }, 250)
    return () => clearTimeout(timer)
  }, [values, pending, sessionId, request.requestId, invoke])
  const submit = async (action: ElicitationAction) => {
    setBusy(true)
    setError(null)
    try {
      await invoke('agent.replyElicitation', sessionId, request.requestId, action, action === 'accept' ? values : {})
    } catch (error) {
      setError(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  if (!pending) return <ResolvedElicitation request={request} status={status} />
  return (
    <TranscriptRow
      label={request.serverName}
      glyph="needs-you"
      state={{ text: t('Waiting for your input'), tone: 'warn' }}
      title={request.serverName}
      ongoing
      asks
      data-elicitation-request={request.requestId}
      data-question-request={request.requestId}
      below={
        <div className="elicitation-card [&_pre]:text-muted-foreground">
          <p className="mt-0">{request.message}</p>
          {request.mode === 'url' ? (
            <div className="elicitation-link">
              <a href={request.url} target="_blank" rel="noreferrer">
                <ExternalLink size={13} />
                {t('Open link')}
              </a>
              <span className="muted text-muted-foreground small text-caption">
                {request.url && new URL(request.url).host}
              </span>
              <p className="muted text-muted-foreground small text-caption">
                {t('Complete the request in your browser, then continue here.')}
              </p>
            </div>
          ) : (
            request.fields.map((field) => {
              const value = values[field.id] ?? ''
              const choices =
                field.type === 'boolean'
                  ? [
                      { value: 'true', label: t('Yes') },
                      { value: 'false', label: t('No') },
                    ]
                  : field.options
              const update = (value: string) => setValues((old) => ({ ...old, [field.id]: value }))
              const selected: string[] =
                field.type === 'array' && value
                  ? (() => {
                      try {
                        return JSON.parse(value)
                      } catch {
                        return []
                      }
                    })()
                  : []
              return (
                <fieldset key={field.id} disabled={!pending || busy}>
                  <legend>
                    {field.label}{' '}
                    {!field.required && (
                      <span className="muted text-muted-foreground small text-caption">{t('(optional)')}</span>
                    )}
                  </legend>
                  {field.description && (
                    <p className="muted text-muted-foreground small text-caption">{field.description}</p>
                  )}
                  {choices.length ? (
                    <>
                      {choices.map((choice) => (
                        <label
                          className="option [.question-card_&]:items-center [.question-card_&_input]:w-4 [.question-card_&_input]:h-4 [.question-card_&_input]:flex-none [.question-card_&_input]:p-0 [.question-card_&_input]:m-0 [.question-card_&_>_span]:min-w-0 [.elicitation-card_&]:flex [.elicitation-card_&]:items-center [.elicitation-card_&]:gap-2 [.elicitation-card_&]:m-[8px_0] p-[4px_0]"
                          key={choice.value}
                        >
                          <input
                            type={field.type === 'array' ? 'checkbox' : 'radio'}
                            name={`${request.requestId}:${field.id}`}
                            checked={field.type === 'array' ? selected.includes(choice.value) : value === choice.value}
                            onChange={() =>
                              update(
                                field.type === 'array'
                                  ? JSON.stringify(
                                      selected.includes(choice.value)
                                        ? selected.filter((entry) => entry !== choice.value)
                                        : [...selected, choice.value],
                                    )
                                  : choice.value,
                              )
                            }
                          />
                          <span>{choice.label}</span>
                        </label>
                      ))}
                      {!field.required && value && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="ghost bg-transparent border-transparent hover:bg-hover popup-open:bg-hover small"
                          onClick={() => update('')}
                        >
                          {t('Clear')}
                        </Button>
                      )}
                    </>
                  ) : (
                    <Input
                      aria-label={t('Answer: {0}', { '0': field.label })}
                      type={field.type === 'number' || field.type === 'integer' ? 'number' : 'text'}
                      step={field.type === 'integer' ? 1 : 'any'}
                      value={value}
                      maxLength={10000}
                      onChange={(event) => update(event.target.value)}
                    />
                  )}
                </fieldset>
              )
            })
          )}
          {error && (
            <p className="error text-bad" role="alert">
              {error}
            </p>
          )}
          {pending && (
            <div className="row flex gap-1.5 mt-2">
              <Button
                variant="default"
                disabled={
                  busy ||
                  request.fields.some(
                    (field) =>
                      field.required &&
                      (!Object.hasOwn(values, field.id) ||
                        (['number', 'integer', 'boolean'].includes(field.type) && !(values[field.id] ?? '').length)),
                  )
                }
                onClick={() => void submit('accept')}
              >
                {request.mode === 'url' ? t('Continue') : t('Submit')}
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => void submit('decline')}>
                {t('Decline')}
              </Button>
              <Button
                variant="ghost"
                className="ghost bg-transparent border-transparent hover:bg-hover popup-open:bg-hover"
                disabled={busy}
                onClick={() => void submit('cancel')}
              >
                {t('Cancel')}
              </Button>
            </div>
          )}
        </div>
      }
    />
  )
}

/** A settled MCP form: one line with how it ended, opening to the full message and what was sent for each field. */
function ResolvedElicitation({ request, status }: { request: AgentElicitation; status: QuestionState }) {
  const outcome = elicitationOutcome(status.outcome)
  const answers = status.outcome === 'answered' ? elicitationAnswers(request, status.answers) : []
  return (
    <ResolvedRequestRow
      card
      openKey={`elicitation:${request.requestId}`}
      data={{ 'data-elicitation-request': request.requestId, 'data-question-request': request.requestId }}
      icon={outcome.done ? <Check size={13} className="text-ok" /> : <X size={13} />}
      state={{ text: t(outcome.text, outcome.values), tone: outcome.done ? 'good' : 'muted' }}
      title={`${request.serverName}: ${request.message}`}
    >
      <ResolvedSection label={request.serverName} first>
        <p className={RESOLVED_TEXT_CLASS}>{request.message}</p>
      </ResolvedSection>
      {request.mode === 'url' && request.url && (
        <ResolvedSection label={t('Web page')}>
          <p className={`${RESOLVED_TEXT_CLASS} font-mono select-text`}>{request.url}</p>
        </ResolvedSection>
      )}
      {request.mode === 'form' && request.fields.length > 0 && (
        <ResolvedSection label={answers.length ? t('Sent') : t('Fields')}>
          <dl className="m-0 flex flex-col gap-1">
            {(answers.length
              ? answers
              : request.fields.map((field) => ({ label: field.label, value: '', translate: false }))
            ).map((entry) => (
              <div key={entry.label} className="flex min-w-0 flex-wrap gap-x-1.5">
                <dt className="text-muted-foreground">{entry.label}</dt>
                {entry.value && (
                  <dd className="m-0 min-w-0 text-foreground [overflow-wrap:anywhere] select-text">
                    {entry.translate ? t(entry.value) : entry.value}
                  </dd>
                )}
              </div>
            ))}
          </dl>
        </ResolvedSection>
      )}
      <ResolvedSection label={t('Outcome')}>
        <p className={RESOLVED_TEXT_CLASS}>{t(outcome.text, outcome.values)}</p>
      </ResolvedSection>
    </ResolvedRequestRow>
  )
}
