import { useId, useState } from 'react'
import { Eye, EyeOff, KeyRound, ShieldAlert } from '@/icons'
import { environmentProblem } from '@ramu/shared/providers/environment'
import { secretReference } from '@ramu/shared/secrets'
import { PRIMARY_ACTION_CLASS } from '@/components/button-classes'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'
import { REQUEST_CARD_CLASS } from '../views/agent/styles'

const NOTE = 'The agent gets a private file with the value, never the value itself. The file is deleted after a day.'
const SECONDARY = 'bg-fill hover:bg-fill-hover'

/**
 * `/secret`: the person gives the agent a secret before it asks, on the same masked card as an agent's request. The host
 * stores the value and the draft gets a reference to its file; the value never enters the message.
 */
export function SecretEntry({
  taskId,
  onSaved,
  onCancel,
}: {
  /** The thread the message goes to, or null in a new thread's composer. */
  taskId: string | null
  onSaved: (reference: string) => void
  onCancel: () => void
}) {
  useLanguage()
  const { invoke, isLocal } = useHost()
  const id = useId()
  const [label, setLabel] = useState(''),
    [secret, setSecret] = useState(''),
    [keepAs, setKeepAs] = useState(''),
    [shown, setShown] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null)
  const name = keepAs.trim()
  const nameProblem = name ? environmentProblem({ key: name, value: '' }, []) : null
  const ready = !!label.trim() && !!secret.trim() && !nameProblem && !busy
  const save = async () => {
    if (!ready) return
    setBusy(true)
    setError(null)
    try {
      const [saved] = await invoke('agent.saveSecrets', taskId, [
        { label: label.trim(), secret, ...(name ? { keepAs: name } : {}) },
      ])
      onSaved(secretReference(saved!))
    } catch (failure) {
      setError(errorText(failure))
      setBusy(false)
    }
  }
  return (
    <form
      className={`${REQUEST_CARD_CLASS} mb-1.5 flex flex-col gap-2`}
      aria-label={t('Add a secret')}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        onCancel()
      }}
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <strong className="flex items-center gap-1.5">
        <KeyRound size={14} aria-hidden />
        {t('Add a secret')}
      </strong>
      <label htmlFor={`${id}-label`} className="text-caption text-muted-foreground">
        {t('Name')}
      </label>
      <Input
        id={`${id}-label`}
        autoFocus
        autoComplete="off"
        placeholder={t('Vercel token')}
        value={label}
        maxLength={100}
        disabled={busy}
        onChange={(event) => setLabel(event.target.value)}
      />
      <label htmlFor={`${id}-value`} className="text-caption text-muted-foreground">
        {t('Value')}
      </label>
      <div className="flex items-center gap-1">
        <Input
          id={`${id}-value`}
          type={shown ? 'text' : 'password'}
          autoComplete="off"
          spellCheck={false}
          value={secret}
          maxLength={64 * 1024}
          disabled={busy}
          onChange={(event) => setSecret(event.target.value)}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-pressed={shown}
          aria-label={shown ? t('Hide value') : t('Show value')}
          title={shown ? t('Hide value') : t('Show value')}
          onClick={() => setShown(!shown)}
        >
          {shown ? <EyeOff size={14} /> : <Eye size={14} />}
        </Button>
      </div>
      {/* Kept variables are entered only on the host running Ramu, as on an agent's request card. */}
      {isLocal && (
        <>
          <label htmlFor={`${id}-env`} className="text-caption text-muted-foreground">
            {t('Keep for later threads as (optional)')}
          </label>
          <Input
            id={`${id}-env`}
            autoComplete="off"
            spellCheck={false}
            placeholder="VERCEL_TOKEN"
            value={keepAs}
            maxLength={128}
            disabled={busy}
            aria-invalid={!!nameProblem}
            onChange={(event) => setKeepAs(event.target.value)}
          />
          {nameProblem && <p className="text-bad text-caption">{t(nameProblem)}</p>}
        </>
      )}
      <p className="text-muted-foreground text-caption">{t(NOTE)}</p>
      {error && (
        <p className="text-bad" role="alert">
          {error}
        </p>
      )}
      <div className="flex gap-1.5">
        <Button type="submit" variant="default" className={PRIMARY_ACTION_CLASS} disabled={!ready}>
          {t('Add to message')}
        </Button>
        <Button type="button" variant="secondary" className={SECONDARY} disabled={busy} onClick={onCancel}>
          {t('Cancel')}
        </Button>
      </div>
    </form>
  )
}

/**
 * Shown instead of sending when the draft looks like it holds a credential. Saving stores each value and puts a
 * reference in its place; the person then sends. Send anyway and Edit keep the draft as it is.
 */
export function SecretGuard({
  kinds,
  busy,
  error,
  onSave,
  onSendAnyway,
  onEdit,
}: {
  /** What each match looks like, in English (`GitHub token`). */
  kinds: string[]
  busy: boolean
  error: string | null
  onSave: () => void
  onSendAnyway: () => void
  onEdit: () => void
}) {
  useLanguage()
  const named = [...new Set(kinds)].map((kind) => t(kind)).join(', ')
  return (
    <div
      className={`${REQUEST_CARD_CLASS} mb-1.5 flex flex-col gap-2`}
      role="alertdialog"
      aria-label={t('Secret in your message')}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || busy) return
        event.preventDefault()
        onEdit()
      }}
    >
      <strong className="flex items-center gap-1.5">
        <ShieldAlert size={14} className="text-need" aria-hidden />
        {kinds.length === 1
          ? t('{0} in your message', { 0: named })
          : t('{0} possible secrets in your message: {1}', { 0: kinds.length, 1: named })}
      </strong>
      <p className="text-muted-foreground text-caption">
        {t('Agents and the AI provider would see it. Save it securely and the message names a private file instead.')}
      </p>
      {error && (
        <p className="text-bad" role="alert">
          {error}
        </p>
      )}
      <div className="flex gap-1.5">
        {/* Focused, so Enter saves: the next Enter in the message box then sends. */}
        <Button
          type="button"
          variant="default"
          className={PRIMARY_ACTION_CLASS}
          autoFocus
          disabled={busy}
          onClick={onSave}
        >
          <KeyRound size={13} aria-hidden />
          {t('Save securely')}
        </Button>
        <Button type="button" variant="secondary" className={SECONDARY} disabled={busy} onClick={onSendAnyway}>
          {t('Send anyway')}
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onEdit}>
          {t('Edit')}
        </Button>
      </div>
    </div>
  )
}
