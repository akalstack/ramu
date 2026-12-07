import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Bell, Check, ExternalLink, GitPullRequest, Laptop, QrCode, Smartphone, Sunrise } from '@/icons'
import { briefTimes } from '@ramu/shared/morningBrief'
import { Dropdown } from '../Menu'
import { cn } from 'cn'
import { providerName, type ProviderStatus } from '@ramu/shared/providers/providers'
import type { AgentProvider, AgentSettings, NetworkStatus } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { RowButton } from '@/components/row-button'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { accessModes } from '../chat/AgentControls'
import { invoke, ramu } from '../ipc'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { ProviderIcon } from '../models/ProviderIcon'
import { runProviderCommand, useSignInWatch } from '../models/ProviderSetupTerminal'
import { Group, Row } from './parts'
import { AccountSignIn } from './SignInRows'
import { LoadingDots } from '@/components/loading-dots'
import { PairingCode } from '../settings/PairingCode'
import { defaultPairUrl, pairingNetwork } from '@ramu/shared/pairingOffer'
import { usePairingOffer } from '../settings/usePairingOffer'
import { StayReachable } from '../settings/StayReachable'
import { ListenError } from '../settings/access/ListenError'
import { AntigravitySignIn } from '../settings/AntigravitySignIn'
import { antigravityKeyName } from '@ramu/shared/providers/environment'

export function AgentsStep({
  statuses,
  enabled,
  onEnabled,
  lead,
  leads,
  onLead,
  onRefresh,
  onError,
}: {
  statuses: ProviderStatus[] | null
  enabled(provider: AgentProvider): boolean
  onEnabled(provider: AgentProvider, on: boolean): void
  /** The agent new threads start on. */
  lead?: AgentProvider
  /** The agents that can be the default: on, installed, with models to start on. */
  leads: AgentProvider[]
  onLead(provider: AgentProvider): void
  onRefresh(): Promise<void>
  onError(message: string): void
}) {
  const [checking, setChecking] = useState(false)
  /** Key variables the host already has, while Antigravity's sign-in dialog is open. */
  const [antigravityKeys, setAntigravityKeys] = useState<string[] | null>(null)
  // The row turns to Signed in once the login holds, and the terminal closes, without pressing Check again.
  const signingIn = useRef<AgentProvider | null>(null)
  const watchSignIn = useSignInWatch(async () => {
    const provider = signingIn.current
    return provider ? (await invoke('providers.statusOf', provider)).signIn?.default : undefined
  }, onRefresh)
  const signIn = async (status: ProviderStatus) => {
    onError('')
    try {
      const command = await invoke('providers.loginCommand', status.provider)
      if (command) {
        signingIn.current = status.provider
        runProviderCommand(`${providerName(status.provider)} · ${t('Sign in')}`, command)
        watchSignIn()
      } else if (status.provider === 'antigravity') {
        const environment = await Promise.resolve(invoke('providers.environment')).catch(() => null)
        setAntigravityKeys(environment?.keys.antigravity ?? [])
      } else await invoke('providers.signIn', status.provider)
    } catch (e) {
      onError(errorText(e))
    }
  }
  return (
    <div className="flex flex-col gap-3">
      {antigravityKeys && (
        <AntigravitySignIn
          hasKey={(method) => antigravityKeys.includes(antigravityKeyName(method))}
          onClose={() => setAntigravityKeys(null)}
          onSubmit={async (input) => {
            const started = await invoke('providers.signIn', 'antigravity', 'default', input)
            if (!started) void onRefresh()
            return started
          }}
          onCode={async (code) => {
            await invoke('providers.completeSignIn', 'antigravity', 'default', code)
            if (code !== null) void onRefresh()
          }}
        />
      )}
      {/* The choice comes first; the list below is where an agent is signed in or turned on to join it. */}
      {leads.length > 0 && (
        <h3 id="onboarding-default-agent" className="m-0 text-caption font-medium text-muted-foreground">
          {t('Default agent')}
        </h3>
      )}
      {leads.length > 0 && (
        <div
          role="radiogroup"
          aria-labelledby="onboarding-default-agent"
          className="overflow-hidden rounded-(--radius-m) bg-fill [&>*+*]:border-t [&>*+*]:border-(--line)"
        >
          {leads.map((provider) => (
            <Choice
              key={provider}
              selected={provider === lead}
              title={
                <>
                  <ProviderIcon provider={provider} size={15} />
                  {providerName(provider)}
                </>
              }
              onSelect={() => onLead(provider)}
            />
          ))}
        </div>
      )}
      {statuses !== null && (
        <h3 className="m-0 mt-2 text-caption font-medium text-muted-foreground">
          {leads.length ? t('Agents on this host') : t('Sign in to an agent to choose your default')}
        </h3>
      )}
      {statuses === null ? (
        <p className="m-0 text-caption text-muted-foreground" role="status">
          {t('Looking for installed agents…')}
        </p>
      ) : (
        <Group>
          {statuses.map((status) => {
            const on = enabled(status.provider)
            // At least one agent stays on, as in Settings › Providers.
            const lastOn = on && statuses.filter((entry) => enabled(entry.provider)).length === 1
            return (
              <Row
                key={status.provider}
                title={
                  <>
                    <ProviderIcon provider={status.provider} size={15} className={on ? '' : 'opacity-40'} />
                    <span className={on ? '' : 'text-muted-foreground'}>{providerName(status.provider)}</span>
                  </>
                }
                help={
                  !on
                    ? t('Off: Ramu does not start it or show its models')
                    : status.installed
                      ? status.signIn?.default?.signedIn
                        ? t('Signed in')
                        : t('Installed')
                      : t('Not installed')
                }
              >
                {!on ? null : status.installed ? (
                  status.signIn?.default?.signedIn ? (
                    <Check size={16} className="text-brand" aria-label={t('Signed in')} />
                  ) : (
                    <Button variant="secondary" onClick={() => void signIn(status)}>
                      {t('Sign in')}
                    </Button>
                  )
                ) : (
                  <Button
                    variant="ghost"
                    onClick={() => void ramu.invoke('app.openExternal', status.docsUrl).catch(() => {})}
                  >
                    {t('Setup instructions')}
                    <ExternalLink size={13} />
                  </Button>
                )}
                <Switch
                  aria-label={t('Use {0}', { 0: providerName(status.provider) })}
                  title={lastOn ? t('At least one agent stays on') : undefined}
                  checked={on}
                  disabled={lastOn}
                  onCheckedChange={(checked) => onEnabled(status.provider, checked)}
                />
              </Row>
            )
          })}
        </Group>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="ghost"
          disabled={checking}
          onClick={() => {
            setChecking(true)
            void onRefresh().finally(() => setChecking(false))
          }}
        >
          {checking ? t('Checking…') : t('Check again')}
        </Button>
      </div>
    </div>
  )
}

/** A radio row: the choice, a short note and the check, as Settings cards show a selection. */
function Choice({
  selected,
  title,
  note,
  onSelect,
}: {
  selected: boolean
  title: ReactNode
  note?: ReactNode
  onSelect(): void
}) {
  return (
    <RowButton
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn('gap-3 rounded-none px-4 py-2.5 text-foreground', selected && 'bg-hover')}
    >
      <span className="min-w-0 flex-1">
        <strong className="flex items-center gap-2 font-medium">{title}</strong>
        {note && <span className="mt-0.5 block text-caption leading-[18px] text-muted-foreground">{note}</span>}
      </span>
      <span
        aria-hidden
        className={cn(
          'flex size-4 flex-none items-center justify-center rounded-full border',
          selected ? 'border-primary bg-primary text-primary-foreground' : 'border-(--edge)',
        )}
      >
        {selected && <Check size={11} strokeWidth={3} />}
      </span>
    </RowButton>
  )
}

/**
 * A second look before pull requests: one switch, marked for the tokens another model's review spends. With a second
 * provider signed in the review runs there, which is why it is on by default then.
 */
export function ReviewStep({ on, onChange, second }: { on: boolean; onChange(on: boolean): void; second: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      <Group>
        <Row
          title={
            <>
              <GitPullRequest size={15} className="text-muted-foreground" />
              {t('Review my changes before pull requests')}
              <Badge variant="outline" className="font-normal">
                {t('Uses more tokens')}
              </Badge>
            </>
          }
          help={
            second
              ? t(
                  'Before a pull request opens, a read-only thread checks the branch on your other provider and reports problems back.',
                )
              : t(
                  'Before a pull request opens, a read-only thread checks the branch and reports problems back. Sign in to a second provider for a look from a different model.',
                )
          }
        >
          <Switch aria-label={t('Review my changes before pull requests')} checked={on} onCheckedChange={onChange} />
        </Row>
      </Group>
      <p className="m-0 text-caption text-muted-foreground">
        {t('Other features that spend tokens keep their defaults. Change any of them later in Settings.')}
      </p>
    </div>
  )
}

/**
 * What happens while the person is away: the host keeps working (it starts at login and stays awake), tells them when
 * something needs them, and reaches their phone once it is paired.
 */
export function AwayStep({
  keepWorking,
  onKeepWorking,
  notify,
  onNotify,
  brief,
  onBrief,
  onError,
}: {
  keepWorking: boolean
  onKeepWorking(on: boolean): void
  notify: boolean
  onNotify(on: boolean): void
  /** When the morning brief arrives, as `HH:MM`, or `off`. */
  brief: string
  onBrief(time: string): void
  onError(message: string): void
}) {
  return (
    <div className="flex flex-col gap-4">
      <Group>
        <Row
          title={
            <>
              <Laptop size={15} className="text-muted-foreground" />
              {t('Keep working while I’m away')}
            </>
          }
          help={t(
            'Ramu starts at login and keeps this computer awake while it is plugged in, so threads and routines go on when the app is closed.',
          )}
        >
          <Switch aria-label={t('Keep working while I’m away')} checked={keepWorking} onCheckedChange={onKeepWorking} />
        </Row>
        <Row
          title={
            <>
              <Bell size={15} className="text-muted-foreground" />
              {t('Notifications')}
            </>
          }
          help={t('Tell me when an agent finishes, needs input or fails.')}
        >
          <Switch aria-label={t('Notifications')} checked={notify} onCheckedChange={onNotify} />
        </Row>
        <Row
          title={
            <>
              <Sunrise size={15} className="text-muted-foreground" />
              {t('Morning brief')}
            </>
          }
          help={t('What finished overnight, what waits on you and today’s routines, once a day.')}
        >
          <Dropdown
            label={t('Morning brief')}
            value={brief}
            options={[
              { value: 'off', label: t('Off') },
              ...briefTimes(brief).map((time) => ({ value: time, label: time })),
            ]}
            onChange={onBrief}
          />
        </Row>
      </Group>
      <ReachStep onError={onError} />
    </div>
  )
}

type Access = AgentSettings['access']

/** The access new threads start with; each thread can still change its own from the composer. */
export function AccessStep({ access, onAccess }: { access: Access; onAccess(access: Access): void }) {
  return (
    <div className="flex flex-col gap-3">
      <Group>
        <div
          role="radiogroup"
          aria-label={t('Default access')}
          className="flex flex-col [&>*+*]:border-t [&>*+*]:border-(--line)"
        >
          {accessModes.map(({ key, label, description, Icon }) => (
            <Choice
              key={key}
              selected={access === key}
              title={
                <>
                  <Icon size={15} className="text-muted-foreground" />
                  {t(label)}
                </>
              }
              note={t(description)}
              onSelect={() => onAccess(key)}
            />
          ))}
        </div>
      </Group>
      <p className="m-0 text-caption text-muted-foreground">
        {t('Commands that can destroy work, and production deploys, ask first in every mode.')}
      </p>
    </div>
  )
}

/**
 * Connecting a phone during setup: one action allows devices on this network, makes the host visible to nearby ones
 * and shows a QR code the phone's camera opens, then says which device paired. The Ramu account stays the way to
 * connect from anywhere.
 */
function ReachStep({ onError }: { onError(message: string): void }) {
  const [status, setStatus] = useState<NetworkStatus | null>(null)
  const [showing, setShowing] = useState(false),
    [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    const load = () =>
      void invoke('network.status').then(
        (next) => live && setStatus(next),
        () => {},
      )
    load()
    // While the code is wanted, the listener may still be starting; once it listens the code appears.
    const id = showing ? window.setInterval(load, 2000) : undefined
    return () => {
      live = false
      window.clearInterval(id)
    }
  }, [showing])
  const ready = showing && !!status?.reachable
  const pairing = usePairingOffer(invoke, 'owner', ready)
  const show = async () => {
    if (!status) return
    setBusy(true)
    onError('')
    try {
      const change = pairingNetwork(status)
      if (change) setStatus(await invoke('network.configure', change))
      setShowing(true)
    } catch (e) {
      onError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  if (!status)
    return (
      <p className="m-0 text-caption text-muted-foreground" role="status">
        {t('Checking this host…')}
      </p>
    )
  const offer = pairing.offer
  const url = offer ? defaultPairUrl(offer.urls) : undefined
  return (
    <div className="flex flex-col gap-3">
      {!showing ? (
        <Group>
          <Row
            title={
              <>
                <Smartphone size={15} className="text-muted-foreground" />
                {t('Your phone')}
              </>
            }
            help={
              pairingNetwork(status)
                ? t(
                    'Pair it once to follow threads, review changes and answer approvals from your phone. This lets devices on your network or VPN reach this host. Ramu does not encrypt that connection, so use a network you trust.',
                  )
                : t('Pair it once to follow threads, review changes and answer approvals from your phone.')
            }
          >
            <Button variant="default" disabled={busy} onClick={() => void show()}>
              <QrCode size={14} />
              {t('Show pairing code')}
            </Button>
          </Row>
        </Group>
      ) : !ready ? (
        <p className="m-0 text-caption text-muted-foreground" role="status">
          {status.error ? (
            <ListenError
              status={status}
              stop={(pid) => invoke('network.stopPortHolder', pid)}
              onStatus={setStatus}
              onError={(error) => onError(errorText(error))}
            />
          ) : (
            t('Getting this host ready for your phone…')
          )}
        </p>
      ) : pairing.joined ? (
        <>
          <Group>
            <Row
              title={
                <>
                  <Check size={15} className="text-primary" />
                  {t('{0} is paired', { 0: pairing.joined.name })}
                </>
              }
              help={t('It can use this host now. Manage it in Settings › Hosts and phones.')}
            >
              <Button onClick={pairing.renew}>{t('Pair another')}</Button>
            </Row>
          </Group>
          {/* Paired, the phone needs this host after a restart too. */}
          <StayReachable />
        </>
      ) : offer ? (
        <>
          <PairingCode offer={offer} now={pairing.now} url={url} name={status.discovery?.name}>
            <span className="mt-1 text-caption leading-[18px] text-muted-foreground">
              {t('Scan with your phone’s camera. It opens Ramu, or the App Store or Google Play first.')}
            </span>
          </PairingCode>
          <p className="m-0 flex items-center gap-2 text-caption text-muted-foreground" role="status">
            <LoadingDots />
            {t('Waiting for your phone…')}
          </p>
        </>
      ) : (
        <p className="m-0 text-caption text-muted-foreground" role={pairing.error ? 'alert' : 'status'}>
          {pairing.error ?? t('Making the code…')}
        </p>
      )}
      <p className="m-0 mt-1 text-caption text-muted-foreground">
        {t('Or sign in to your Ramu account on both devices to connect from anywhere.')}
      </p>
      <AccountSignIn onError={onError} />
    </div>
  )
}
