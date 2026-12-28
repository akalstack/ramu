import { useId, useState } from 'react'
import { ExternalLink, KeyRound, X } from '@/icons'
import type { AgentEvent } from '@ramu/shared/types'
import { secretFields, secretOutcome } from '@ramu/shared/chat/resolvedRequests'
import { RESOLVED_TEXT_CLASS, ResolvedRequestRow, ResolvedSection } from '../views/agent/components/ResolvedRequestRow'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { Input } from '@/components/desktop-input'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { errorText } from '../workspace/TaskPane'
import { TranscriptRow } from './TranscriptRow'
import { useViewOnly } from '../composer/useViewOnly'
import { invoke as openOnThisComputer } from '../ipc'

type SecretRequest = Extract<AgentEvent, { kind: 'secret-request' }>

/**
 * A masked card for one secret, or several that go together and are saved with one Save. Values go straight to the host, which hands the agent only a file path. */
export function SecretRequestCard({
  sessionId,
  request,
  pending,
  outcome,
}: {
  sessionId: string
  request: SecretRequest
  pending: boolean
  outcome: string | undefined
}) {
  useLanguage()
  const { invoke, isLocal } = useHost()
  const viewOnly = useViewOnly()
  const inputId = useId()
  const fields = [request, ...(request.more ?? [])]
  const several = fields.length > 1
  const [secrets, setSecrets] = useState<string[]>(() => fields.map(() => '')),
    [remember, setRemember] = useState<boolean[]>(() => fields.map(() => false)),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null)
  const filled = fields.every((_, index) => !!secrets[index]?.trim())
  const at = <T,>(list: T[], index: number, value: T) => list.map((entry, i) => (i === index ? value : entry))
  const answer = async (save: boolean) => {
    setBusy(true)
    setError(null)
    const value = (index: number) => ({
      secret: secrets[index] ?? '',
      remember: !!remember[index] && !!fields[index]!.envName,
    })
    try {
      await invoke(
        'agent.answerSecret',
        sessionId,
        request.requestId,
        save
          ? { type: 'save', ...value(0), ...(several ? { more: fields.slice(1).map((_, i) => value(i + 1)) } : {}) }
          : { type: 'decline' },
      )
      setSecrets(fields.map(() => ''))
    } catch (error) {
      setError(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  const open = pending && !viewOnly
  if (!pending) return <ResolvedSecret request={request} outcome={outcome} />
  return (
    <TranscriptRow
      label={request.label}
      glyph="needs-you"
      state={{ text: t('Waiting for your input'), tone: 'warn' }}
      title={request.label}
      ongoing
      asks
      data-question-request={request.requestId}
      below={
        <div className="flex flex-col gap-2">
          <p className="m-0 whitespace-pre-wrap">{request.reason}</p>
          {open &&
            [...new Set(fields.flatMap((field) => (field.url ? [field.url] : [])))].map((url) => (
              <Button
                key={url}
                type="button"
                variant="secondary"
                className="self-start"
                onClick={() => void openOnThisComputer('app.openExternal', url).catch((e) => setError(errorText(e)))}
              >
                <ExternalLink size={13} aria-hidden />
                {t('Open {0}', { 0: new URL(url).host })}
              </Button>
            ))}
          {open && (
            <form
              className="flex flex-col gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                if (filled && !busy) void answer(true)
              }}
            >
              {fields.map((field, index) => (
                <div key={index} className="flex flex-col gap-1.5">
                  {/* With one value the card's title names it; with several each field says which it is. */}
                  {several && (
                    <label htmlFor={`${inputId}-${index}`} className="text-caption text-muted-foreground">
                      {field.label}
                    </label>
                  )}
                  <Input
                    id={`${inputId}-${index}`}
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    aria-label={field.label}
                    placeholder={field.placeholder}
                    value={secrets[index] ?? ''}
                    maxLength={64 * 1024}
                    disabled={busy}
                    onChange={(event) => setSecrets((list) => at(list, index, event.target.value))}
                  />
                  {field.envName && isLocal && (
                    <label className="flex items-center gap-2 text-caption">
                      <Checkbox
                        checked={!!remember[index]}
                        disabled={busy}
                        onCheckedChange={(checked) => setRemember((list) => at(list, index, checked === true))}
                      />
                      {t('Keep as {0} for later threads', { 0: field.envName })}
                    </label>
                  )}
                </div>
              ))}
              <p className="text-muted-foreground text-caption">
                {t(
                  'The agent gets a private file with the value, never the value itself. The file is deleted after a day.',
                )}
              </p>
              {error && (
                <p className="text-bad" role="alert">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-1.5">
                <Button type="button" variant="secondary" disabled={busy} onClick={() => void answer(false)}>
                  {t('Decline')}
                </Button>
                <Button type="submit" variant="default" disabled={busy || !filled}>
                  {several ? t('Save all') : t('Save')}
                </Button>
              </div>
            </form>
          )}
        </div>
      }
    />
  )
}

/** A settled secret request: one line with how it ended, opening to what was asked for and why, never the values. */
function ResolvedSecret({ request, outcome }: { request: SecretRequest; outcome: string | undefined }) {
  const ended = secretOutcome(request, outcome)
  return (
    <ResolvedRequestRow
      card
      openKey={`secret:${request.requestId}`}
      data={{ 'data-question-request': request.requestId }}
      icon={ended.done ? <KeyRound size={13} className="text-ok" /> : <X size={13} />}
      state={{ text: t(ended.text, ended.values), tone: ended.done ? 'good' : 'muted' }}
      title={request.label}
    >
      <ResolvedSection label={t('Reason')} first>
        <p className={RESOLVED_TEXT_CLASS}>{request.reason}</p>
      </ResolvedSection>
      {secretFields(request).map((field, index) => (
        <ResolvedSection key={index} label={field.label}>
          {field.envName && (
            <p className={RESOLVED_TEXT_CLASS}>
              {t('Environment variable')}: <code className="font-mono text-foreground">{field.envName}</code>
            </p>
          )}
          {field.url && <p className={`${RESOLVED_TEXT_CLASS} font-mono select-text`}>{field.url}</p>}
        </ResolvedSection>
      ))}
      <ResolvedSection label={t('Outcome')}>
        <p className={RESOLVED_TEXT_CLASS}>{t(ended.text, ended.values)}</p>
      </ResolvedSection>
    </ResolvedRequestRow>
  )
}
