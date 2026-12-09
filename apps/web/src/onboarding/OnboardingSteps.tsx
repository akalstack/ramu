import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Bell, Check, ExternalLink, GitPullRequest, Laptop, QrCode, RefreshCw, Smartphone } from '@/icons'
import { providerName, type ProviderStatus } from '@ramu/shared/providers/providers'
import type { AgentProvider, AgentSettings, NetworkStatus } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { accessModes } from '../chat/AgentControls'
import { invoke, ramu } from '../ipc'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { ProviderIcon } from '../models/ProviderIcon'
import { runProviderCommand, useSignInWatch } from '../models/ProviderSetupTerminal'
import { Choice, Group, Row, SetupSwitch } from './parts'
import { FEWEST_TOKENS, sameChoices, TOKEN_FEATURES, type TokenChoices } from './tokenChoices'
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
        <h3 id="onboarding-default-agent" className="m-0 mt-1 text-caption font-medium text-(--text-3)">
          {t('Default agent')}
        </h3>
      )}
      {leads.length > 0 && (
        <div
          role="radiogroup"
          aria-labelledby="onboarding-default-agent"
          className="overflow-hidden rounded-(--radius-m) shadow-[inset_0_0_0_1px_var(--line)] [&>*+*]:border-t [&>*+*]:border-(--line)"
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
        <h3 className="m-0 mt-1 text-caption font-medium text-(--text-3)">
          {leads.length ? t('Agents on this host') : t('Sign in to an agent to choose your default')}
        </h3>
      )}
      {statuses === null ? (
        <p className="m-0 text-caption text-(--text-3)" role="status">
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
                    <Check size={16} className="text-ok" aria-label={t('Signed in')} />
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => void signIn(status)}>
                      {t('Sign in')}
                    </Button>
                  )
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void ramu.invoke('app.openExternal', status.docsUrl).catch(() => {})}
                  >
                    {t('Setup instructions')}
                    <ExternalLink size={13} />
                  </Button>
                )}
                <SetupSwitch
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
          size="sm"
          variant="ghost"
          disabled={checking}
          onClick={() => {
            setChecking(true)
            void onRefresh().finally(() => setChecking(false))
          }}
        >
          <RefreshCw size={14} />
          {checking ? t('Checking…') : t('Check again')}
        </Button>
      </div>
    </div>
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
              <GitPullRequest size={14} className="flex-none text-(--text-3)" />
              {t('Review my changes before pull requests')}
              <TokenTag saves={false} />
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
          <SetupSwitch
            aria-label={t('Review my changes before pull requests')}
            checked={on}
            onCheckedChange={onChange}
          />
        </Row>
      </Group>
    </div>
  )
}

/** The tag beside a feature that changes token use. */
function TokenTag({ saves }: { saves: boolean }) {
  return (
    <span className="h-[18px] flex-none rounded-(--radius-chip) px-1.5 text-micro leading-[18px] font-medium text-(--text-3) shadow-[inset_0_0_0_1px_var(--line-2)]">
      {saves ? t('Saves tokens') : t('Uses more tokens')}
    </span>
  )
}

/** The features that help agents but spend model tokens, one switch each, and one click to spend the fewest. */
export function TokensStep({ choices, onChoices }: { choices: TokenChoices; onChoices(choices: TokenChoices): void }) {
  const fewest = sameChoices(choices, FEWEST_TOKENS)
  return (
    <div className="flex flex-col gap-3">
      <Group>
        {TOKEN_FEATURES.map((feature) => (
          <Row
            key={feature.key}
            title={
              <>
                {t(feature.title)}
                <TokenTag saves={feature.cost === 'saves'} />
              </>
            }
            help={t(feature.help)}
          >
            <SetupSwitch
              aria-label={t(feature.title)}
              checked={choices[feature.key]}
              onCheckedChange={(checked) => onChoices({ ...choices, [feature.key]: checked })}
            />
          </Row>
        ))}
      </Group>
      <div>
        <Button variant="ghost" disabled={fewest} onClick={() => onChoices(FEWEST_TOKENS)}>
          {fewest ? t('Using the fewest tokens') : t('Use the fewest tokens')}
        </Button>
      </div>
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
  onError,
}: {
  keepWorking: boolean
  onKeepWorking(on: boolean): void
  notify: boolean
  onNotify(on: boolean): void
  onError(message: string): void
}) {
  return (
    <ReachStep
      onError={onError}
      settings={
        <>
          <Row
            title={
              <>
                <Laptop size={14} className="flex-none text-(--text-3)" />
                {t('Keep working while I’m away')}
              </>
            }
            reason={t('starts at login, stays awake on power')}
            tooltip={t(
              'Ramu starts at login and keeps this computer awake while it is plugged in, so threads and routines go on when the app is closed.',
            )}
          >
            <SetupSwitch
              aria-label={t('Keep working while I’m away')}
              checked={keepWorking}
              onCheckedChange={onKeepWorking}
            />
          </Row>
          <Row
            title={
              <>
                <Bell size={14} className="flex-none text-(--text-3)" />
                {t('Notifications')}
              </>
            }
            reason={t('finishes, needs input or fails')}
            tooltip={t('Tell me when an agent finishes, needs input or fails.')}
          >
            <SetupSwitch aria-label={t('Notifications')} checked={notify} onCheckedChange={onNotify} />
          </Row>
        </>
      }
    />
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
                  <Icon size={14} className="flex-none text-(--text-3)" />
                  {t(label)}
                </>
              }
              note={t(description)}
              onSelect={() => onAccess(key)}
            />
          ))}
        </div>
      </Group>
      <p className="m-0 text-caption text-(--text-3)">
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
function ReachStep({
  onError,
  settings,
}: {
  onError(message: string): void
  /** The step's other rows; the phone's row joins their group until its code shows. */
  settings: ReactNode
}) {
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
      <div className="flex flex-col gap-3">
        <Group>{settings}</Group>
        <p className="m-0 text-caption text-(--text-3)" role="status">
          {t('Checking this host…')}
        </p>
      </div>
    )
  const offer = pairing.offer
  const url = offer ? defaultPairUrl(offer.urls) : undefined
  return (
    <div className="flex flex-col gap-3">
      {!showing ? (
        <Group>
          {settings}
          <Row
            title={
              <>
                <Smartphone size={14} className="flex-none text-(--text-3)" />
                {t('Your phone')}
              </>
            }
            reason={t('follow threads and answer approvals')}
            tooltip={t('Pair it once to follow threads, review changes and answer approvals from your phone.')}
            help={
              pairingNetwork(status)
                ? t(
                    'Devices on your network or VPN can reach this host. Ramu does not encrypt that connection, so use a network you trust.',
                  )
                : undefined
            }
          >
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void show()}>
              <QrCode size={14} />
              {t('Show pairing code')}
            </Button>
          </Row>
        </Group>
      ) : (
        <Group>{settings}</Group>
      )}
      {!showing ? null : !ready ? (
        <p className="m-0 text-caption text-(--text-3)" role="status">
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
                  <Check size={14} className="flex-none text-ok" />
                  {t('{0} is paired', { 0: pairing.joined.name })}
                </>
              }
              help={t('It can use this host now. Manage it in Settings › Hosts and phones.')}
            >
              <Button size="sm" variant="secondary" onClick={pairing.renew}>
                {t('Pair another')}
              </Button>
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
        <p className="m-0 text-caption text-(--text-3)" role={pairing.error ? 'alert' : 'status'}>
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
