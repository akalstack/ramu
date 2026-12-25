import { useId, useState, type ReactNode } from 'react'
import { Check, ExternalLink } from '@/icons'
import {
  CHAT_APPS,
  SLACK_MANIFEST,
  WHATSAPP_SCAN,
  WHATSAPP_WARNING,
  type ChatAppStep,
  type ChatAppToken,
} from '@ramu/shared/chatAppSetup'
import { CHANNEL_APP_NAMES, type ChannelInfo, type ChannelKind } from '@ramu/shared/types'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { Input } from '@/components/desktop-input'
import { t, useLanguage } from '../i18n'
import { copyText, invoke as openOnThisComputer } from '../ipc'
import { errorText } from '../lib/errors'
import { useSettingsInvoke } from '../settings/SettingsScope'
import { useQrImage } from '../settings/usePairingOffer'

const openPage = (url: string) => void openOnThisComputer('app.openExternal', url)

/**
 * Setting up one chat app as numbered steps: make the bot, paste its token (or scan WhatsApp's code), send Ramu the code
 * from your own account, then a test message that shows it works. A host that closed Settings halfway goes on from here.
 */
export function ChannelSetup({
  kind,
  channel,
  onLinked,
  onFinish,
}: {
  kind: ChannelKind
  /** The app once Ramu is signed in to it, or while WhatsApp waits for its code to be scanned. */
  channel: ChannelInfo | null
  onLinked: (channel: ChannelInfo) => void
  onFinish: () => void
}) {
  useLanguage()
  const invoke = useSettingsInvoke()
  const app = CHAT_APPS[kind]
  const [tokens, setTokens] = useState<Record<ChatAppToken, string>>({ token: '', appToken: '' })
  const [separate, setSeparate] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const separateId = useId()
  const fields = app.steps.flatMap((step) => (step.field ? [step.field.token] : []))
  const ready = kind === 'whatsapp' ? separate : fields.every((field) => tokens[field].trim().length >= 8)
  const signedIn = !!channel?.account
  const link = () => {
    if (busy || !ready) return
    setBusy(true)
    setError(null)
    invoke('channels.add', kind, ...fields.map((field) => tokens[field].trim()))
      .then(onLinked, (reason: unknown) => setError(errorText(reason)))
      .finally(() => setBusy(false))
  }
  const code = app.steps.length + (kind === 'whatsapp' ? 2 : 1)
  return (
    <form
      aria-label={t('Set up {0}', { 0: CHANNEL_APP_NAMES[kind] })}
      onSubmit={(event) => {
        event.preventDefault()
        link()
      }}
    >
      <ol className="m-0 mb-4 flex list-none flex-col gap-4 rounded-(--radius-m) bg-fill p-4">
        {app.steps.map((step, index) => (
          <Step key={step.text} number={index + 1} done={!!channel} text={t(step.text)}>
            {!channel && (
              <StepWork
                step={step}
                autoFocus={index === app.steps.findIndex((entry) => entry.field)}
                value={step.field ? tokens[step.field.token] : ''}
                disabled={busy}
                onChange={(value) => step.field && setTokens({ ...tokens, [step.field.token]: value })}
              />
            )}
            {!channel && kind === 'whatsapp' && (
              <>
                <p role="note" className="m-0 text-caption text-destructive">
                  {t(WHATSAPP_WARNING)}
                </p>
                <span className="flex items-center gap-2 text-caption">
                  <Checkbox
                    id={separateId}
                    checked={separate}
                    disabled={busy}
                    onCheckedChange={(checked) => setSeparate(checked === true)}
                  />
                  <label htmlFor={separateId}>{t('I will link a separate number, not my own')}</label>
                </span>
              </>
            )}
            {!channel && index === app.steps.length - 1 && (
              <>
                {error && (
                  <p role="alert" className="m-0 text-caption text-destructive">
                    {error}
                  </p>
                )}
                <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <Button type="submit" size="sm" disabled={busy || !ready}>
                    {busy ? t('Checking…') : kind === 'whatsapp' ? t('Show the QR code') : t('Check and link')}
                  </Button>
                  <span className="min-w-0 flex-1 basis-56 text-caption text-muted-foreground">
                    {t(app.tokenCheck)}
                  </span>
                </span>
              </>
            )}
          </Step>
        ))}
        {kind === 'whatsapp' && (
          <Step
            number={2}
            done={signedIn}
            waiting={!channel}
            text={channel && !signedIn ? t(WHATSAPP_SCAN) : t('Scan the QR code with that phone.')}
          >
            {channel && !signedIn && <ScanCode channel={channel} />}
          </Step>
        )}
        <Step
          number={code}
          done={!!channel?.owner}
          waiting={!signedIn}
          text={
            channel && signedIn && !channel.owner
              ? t(app.send, { 0: channel.account })
              : t('Send Ramu a code from your own account, so it knows you.')
          }
        >
          {channel && signedIn && !channel.owner && <OwnerCode channel={channel} />}
        </Step>
        <Step number={code + 1} waiting={!channel?.owner} text={t('Check that a message from Ramu arrives.')}>
          {channel?.owner && (
            <span className="flex flex-wrap items-center gap-2">
              <TestMessage channel={channel} />
              <Button type="button" variant="ghost" size="sm" onClick={onFinish}>
                {t('Open its settings')}
              </Button>
            </span>
          )}
        </Step>
      </ol>
    </form>
  )
}

/** One numbered step; a done one keeps a check, and one whose turn has not come is quiet. */
function Step({
  number,
  text,
  done = false,
  waiting = false,
  children,
}: {
  number: number
  text: string
  done?: boolean
  waiting?: boolean
  children?: ReactNode
}) {
  return (
    <li className={cn('flex min-w-0 gap-3', (done || waiting) && 'text-muted-foreground')}>
      <span
        className="flex size-5 flex-none items-center justify-center rounded-full bg-background text-caption tabular-nums"
        aria-label={done ? t('Step {0}, done', { 0: String(number) }) : undefined}
      >
        {done ? <Check size={12} aria-hidden /> : number}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <span>{text}</span>
        {children}
      </div>
    </li>
  )
}

/** What a step needs on the spot: the page to open, Slack's manifest to copy, or the token to paste. */
function StepWork({
  step,
  value,
  disabled,
  autoFocus,
  onChange,
}: {
  step: ChatAppStep
  value: string
  disabled: boolean
  autoFocus: boolean
  onChange: (value: string) => void
}) {
  const page = step.page
  return (
    <>
      {(page || step.manifest) && (
        <span className="flex flex-wrap gap-2">
          {step.manifest && (
            <Button type="button" variant="secondary" size="sm" onClick={() => void copyText(SLACK_MANIFEST)}>
              {t('Copy the manifest')}
            </Button>
          )}
          {page && (
            <Button type="button" variant="secondary" size="sm" onClick={() => openPage(page.url)}>
              {t(page.label)}
              <ExternalLink data-icon="inline-end" />
            </Button>
          )}
        </span>
      )}
      {step.field && (
        <TokenInput
          label={t(step.field.label)}
          value={value}
          disabled={disabled}
          autoFocus={autoFocus}
          onChange={onChange}
        />
      )}
    </>
  )
}

function TokenInput({
  label,
  value,
  disabled,
  autoFocus,
  onChange,
}: {
  label: string
  value: string
  disabled: boolean
  autoFocus: boolean
  onChange: (value: string) => void
}) {
  return (
    <Input
      aria-label={label}
      className="w-full! max-w-[460px] flex-auto!"
      type="password"
      autoComplete="off"
      spellCheck={false}
      autoFocus={autoFocus}
      placeholder={label}
      disabled={disabled}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

/** WhatsApp's device-link code, until the separate number scans it. */
function ScanCode({ channel }: { channel: ChannelInfo }) {
  const image = useQrImage(channel.qr ?? '', 400)
  return (
    <>
      {channel.error && (
        <p role="alert" className="m-0 text-caption text-destructive">
          {t(channel.error)}
        </p>
      )}
      {channel.qr && image ? (
        <img src={image} alt={t('WhatsApp link code')} width={200} height={200} className="rounded-(--radius-s)" />
      ) : (
        <div className="size-[200px] rounded-(--radius-s) bg-background" role="status">
          <span className="sr-only">{t('Waiting for the code…')}</span>
        </div>
      )}
    </>
  )
}

/** The one-time code that makes the sender's account the owner, with the app to send it in. */
function OwnerCode({ channel }: { channel: ChannelInfo }) {
  return (
    <span className="flex flex-wrap items-center gap-3">
      <strong className="font-mono text-heading tracking-wider select-all">{channel.linkCode}</strong>
      {channel.link && (
        <Button type="button" variant="secondary" size="sm" onClick={() => openPage(channel.link)}>
          {t(CHAT_APPS[channel.kind].openApp)}
          <ExternalLink data-icon="inline-end" />
        </Button>
      )}
      <span role="status" className="text-caption text-muted-foreground">
        {t('Waiting for your message…')}
      </span>
    </span>
  )
}

/** Sends the owner a message in the app, and says where to look or why it could not go. */
export function TestMessage({ channel }: { channel: ChannelInfo }) {
  const invoke = useSettingsInvoke()
  const [state, setState] = useState<{ busy?: boolean; sent?: boolean; error?: string }>({})
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={state.busy}
        onClick={() => {
          setState({ busy: true })
          invoke('channels.test', channel.id).then(
            () => setState({ sent: true }),
            (reason: unknown) => setState({ error: errorText(reason) }),
          )
        }}
      >
        {t('Send a test message')}
      </Button>
      {state.sent && (
        <span role="status" className="text-caption">
          {t('Sent. Look in your direct messages on {0}.', { 0: CHANNEL_APP_NAMES[channel.kind] })}
        </span>
      )}
      {state.error && (
        <span role="alert" className="text-caption text-destructive">
          {state.error}
        </span>
      )}
    </span>
  )
}

/** Signs Ramu in again: a new token beside what to do for one, or WhatsApp's code to scan. Nothing else changes. */
export function SignInAgain({
  channel,
  onChange,
  onCancel,
}: {
  channel: ChannelInfo
  onChange: (next: ChannelInfo) => void
  /** Offered when the person asked for a new token themselves. */
  onCancel?: () => void
}) {
  const invoke = useSettingsInvoke()
  const app = CHAT_APPS[channel.kind]
  const [tokens, setTokens] = useState<Record<ChatAppToken, string>>({ token: '', appToken: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const page = app.steps.find((step) => step.page)?.page
  if (channel.kind === 'whatsapp')
    return (
      <div className="mb-4 flex flex-col gap-3 rounded-(--radius-m) bg-fill p-4">
        <span>{t(WHATSAPP_SCAN)}</span>
        <ScanCode channel={channel} />
      </div>
    )
  const fields = app.steps.flatMap((step) => (step.field ? [step.field] : []))
  return (
    <form
      className="mb-4 flex flex-col gap-3 rounded-(--radius-m) bg-fill p-4"
      aria-label={t('New token for {0}', { 0: channel.account })}
      onSubmit={(event) => {
        event.preventDefault()
        if (busy) return
        setBusy(true)
        setError(null)
        invoke('channels.setToken', channel.id, tokens.token.trim(), tokens.appToken.trim())
          .then(onChange, (reason: unknown) => setError(errorText(reason)))
          .finally(() => setBusy(false))
      }}
    >
      <span>{t(app.newToken)}</span>
      {fields.map((field, index) => (
        <TokenInput
          key={field.token}
          label={t(field.label)}
          value={tokens[field.token]}
          disabled={busy}
          autoFocus={index === 0}
          onChange={(value) => setTokens({ ...tokens, [field.token]: value })}
        />
      ))}
      {error && (
        <p role="alert" className="m-0 text-caption text-destructive">
          {error}
        </p>
      )}
      <span className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          size="sm"
          disabled={busy || !fields.some((field) => tokens[field.token].trim().length >= 8)}
        >
          {busy ? t('Checking…') : t('Check and use it')}
        </Button>
        {page && (
          <Button type="button" variant="secondary" size="sm" onClick={() => openPage(page.url)}>
            {t(page.label)}
            <ExternalLink data-icon="inline-end" />
          </Button>
        )}
        {onCancel && (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
            {t('Cancel')}
          </Button>
        )}
      </span>
    </form>
  )
}
