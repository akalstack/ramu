import { VIEW_ONLY_WRITE_NOTICE } from '../composer/viewerAccess'
import { useStaging } from './stagedChanges'
import { SettingsScopeContext, useSettingsEvents, useSettingsInvoke } from './SettingsScope'
import { errorText } from '../lib/errors'
import { SettingsRow, SettingsTitle } from '@/components/settings-row'
import { t, useLanguage } from '../i18n'
import { useContext, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ownHostId } from '../hosts'
import { Download, RefreshCw } from '@/icons'
import { pendingProviderUpdates } from '@ramu/shared/updates'
import { Button } from '@/components/desktop-button'
import { Switch } from '@/components/ui/switch'
import {
  AGENT_PROVIDERS,
  changeLogins,
  providerEnabled,
  providerName,
  type LoginChange,
} from '@ramu/shared/providers/providers'
import type { AgentProvider, AppPreferences } from '@ramu/shared/types'
import type { LoginMethod, ProviderStatus } from '@ramu/shared/providers/providers'
import { followSignIn, reportsIdentity } from './followSignIn'
import { runProviderCommand, useSignInWatch } from '../models/ProviderSetupTerminal'
import { useAccountUsage } from './Usage'
import { accountKey } from '@ramu/shared/identities'
import { useAccountIdentities } from './AccountIdentity'
import { ProviderCard } from './ProviderCard'
import { ProviderModels } from './ProviderModels'
import { useModelSets } from '../models/ModelSets'
import {
  NO_STATUSES,
  applyStatuses,
  changedProviders,
  providerStatusQuery,
  type KnownStatuses,
} from './providerStatusQuery'
import { AntigravitySignIn } from './AntigravitySignIn'
import { GrokBuildSignIn } from './GrokBuildSignIn'
import { ApiKeySignIn } from './ApiKeySignIn'
import { supportsApiKey } from '@ramu/shared/providers/apiKeys'
import { antigravityKeyName } from '@ramu/shared/providers/environment'
import { onHostChanges } from '../workspace/hostChanges'

export function ProviderSettings({
  value,
  onChange,
  onOpenSection,
}: {
  value: AppPreferences
  onChange: (value: AppPreferences) => void
  /** Opens another Settings page, used by Update Ramu. */
  onOpenSection?: (section: 'about') => void
}) {
  const invoke = useSettingsInvoke()
  const on = useSettingsEvents()
  useLanguage()
  const { catalogs } = useModelSets()
  const scope = useContext(SettingsScopeContext)
  const queryClient = useQueryClient()
  const [updating, setUpdating] = useState<AgentProvider | null>(null)
  const [signingIn, setSigningIn] = useState<AgentProvider | null>(null)
  // Antigravity offers several sign-in methods; the account being signed in and the key names the host keeps.
  /** The Grok Build login being signed in, while the person picks how. */
  const [grokBuild, setGrokBuild] = useState<string | null>(null)
  const [antigravity, setAntigravity] = useState<{
    accountId: string
    keys: string[]
    method?: string
  } | null>(null)
  const [apiKey, setApiKey] = useState<{ provider: AgentProvider; accountId: string; name: string } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const config = value.providerBinaries
  const host = scope?.primaryId || ownHostId()
  const viewOnly = !!scope?.targets.find((target) => target.id === host)?.viewOnly
  const access = useRef({ host, viewOnly })
  access.current = { host, viewOnly }
  const allowed = () => access.current.host === host && !access.current.viewOnly
  const status = (...args: Parameters<import('@ramu/shared/api').RamuMethods['providers.status']>) =>
    invoke('providers.status', ...args)
  // What is known about each provider stays on screen while it is checked again; "Detecting…" shows only before the
  // first answer. Seeded from this host's latest cached answer, so reopening Settings shows it at once.
  const lastCached = (forHost: string): KnownStatuses => {
    const [latest] = queryClient
      .getQueryCache()
      .findAll({ queryKey: ['provider-settings', forHost] })
      .filter((query) => Array.isArray(query.state.data))
      .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
    return latest ? applyStatuses(NO_STATUSES, latest.state.data as ProviderStatus[], 0) : NO_STATUSES
  }
  const [known, setKnown] = useState(() => ({ host, value: lastCached(host) }))
  const shown = known.host === host ? known.value : lastCached(host)
  const statuses = shown.statuses
  const updatable = pendingProviderUpdates([['', statuses]], new Set())
  const stamp = useRef(0)
  const [fullChecks, setFullChecks] = useState(0)
  const [checking, setChecking] = useState<ReadonlySet<AgentProvider>>(new Set())
  const [stale, setStale] = useState(false)
  const busy = !viewOnly && (fullChecks > 0 || (!statuses.length && !stale))
  const take = (forHost: string, answer: ProviderStatus[], mine: number) =>
    setKnown((current) => ({
      host: forHost,
      value: applyStatuses(current.host === forHost ? current.value : lastCached(forHost), answer, mine),
    }))
  // The merged result is this draft's answer too, so focusing the window or reopening Settings reuses it.
  useEffect(() => {
    if (known.value.statuses.length)
      queryClient.setQueryData(providerStatusQuery(known.host, config, status).queryKey, known.value.statuses)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- written when the known statuses change; the draft it is filed under is read as of then
  }, [known])
  const ready = !viewOnly && (!scope || (scope.ready && !scope.stale))
  const mcp = useQuery({
    queryKey: ['mcp-accounts', host],
    queryFn: () => invoke('mcpConnectors.status'),
    enabled: ready,
  })
  const canShare = mcp.data?.canAdminister === true
  const refetchMcp = mcp.refetch
  /** Account consent to reuse approved MCP connector connections; absent until someone saves it. */
  const sharing = (provider: AgentProvider, id: string) =>
    mcp.data?.accounts.find((entry) => entry.provider === provider && entry.accountId === id)?.shareApprovals
  const { valueOf, stage } = useStaging()
  const accountIdentities = useAccountIdentities()
  const setSharing = async (provider: AgentProvider, ids: string[], shareApprovals: boolean) => {
    setError(null)
    try {
      // One at a time: each save updates the same host policy.
      for (const accountId of ids)
        if (sharing(provider, accountId) !== shareApprovals)
          await invoke('mcpConnectors.account', { provider, accountId, shareApprovals })
      await refetchMcp()
    } catch (reason) {
      setError(errorText(reason))
    }
  }
  const readiness = (provider: AgentProvider, id: string) =>
    mcp.data?.readiness?.find((entry) => entry.provider === provider && entry.accountId === id)
  const [rechecking, setRechecking] = useState<string | null>(null)
  const recheck = async (provider: AgentProvider, id: string) => {
    setError(null)
    setRechecking(`${provider}:${id}`)
    try {
      await invoke('mcpConnectors.recheckAccount', provider, id, null)
      await refetchMcp()
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setRechecking(null)
    }
  }
  // The provider whose sign-in runs in a terminal or browser, checked alone when the window comes back.
  const loginPending = useRef<AgentProvider | null>(null)
  const accountUsage = useAccountUsage()
  /**
   * Asks the host again: every provider, or only those named in `only` (the one an action touched). Cache entries are
   * host and draft scoped, so reopening never shows another host's logins; answers apply per provider by request
   * order, so a slower, older check never overwrites a newer one.
   */
  const refresh = async (latest = false, quiet = false, only?: AgentProvider[]) => {
    if (!allowed()) return
    const mine = ++stamp.current
    const forHost = host
    const current = () => access.current.host === forHost
    setError(null)
    const failed = (reason: unknown) => {
      if (!current()) return
      setError(errorText(reason))
      setStale(true)
    }
    if (only?.length && !latest) {
      setChecking((names) => new Set([...names, ...only]))
      try {
        const answers = await Promise.all(only.map((provider) => invoke('providers.statusOf', provider, config)))
        if (current()) {
          take(forHost, answers, mine)
          setStale(false)
        }
      } catch (reason) {
        failed(reason)
      } finally {
        setChecking((names) => new Set([...names].filter((name) => !only.includes(name))))
      }
      return
    }
    setFullChecks((count) => count + 1)
    try {
      // Reopening and focus reuse fresh data; explicit actions always ask the host again.
      const answer = await queryClient.fetchQuery(providerStatusQuery(host, config, status, latest, !quiet))
      if (current()) {
        take(forHost, answer, mine)
        setStale(false)
      }
    } catch (reason) {
      failed(reason)
    } finally {
      setFullChecks((count) => count - 1)
    }
  }
  // The draft last checked, so an edit re-checks only the providers it changed.
  const checked = useRef<{ host: string; config: typeof config } | null>(null)
  useEffect(() => {
    if (viewOnly) return
    const timer = setTimeout(() => {
      const before = checked.current
      checked.current = { host, config }
      const only = before && before.host === host && statuses.length ? changedProviders(before.config, config) : null
      if (only && !only.length) return
      void refresh(false, true, only ?? undefined)
    }, 350)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [config, invoke, viewOnly] by design; the values it reads beyond these are current as of that run
  }, [config, invoke, viewOnly])
  /**
   * After a sign-in elsewhere: only the provider being signed in when one is, otherwise every provider. The provider
   * stays pending until its login reads as signed in: coming back to the window before the CLI saved the login, then
   * again after, must ask that provider afresh, not take the full check's minute-old answer.
   */
  const recheckLogin = (quiet: boolean) => {
    const provider = loginPending.current
    void refresh(false, quiet && !provider, provider ? [provider] : undefined)
  }
  const change = (provider: AgentProvider, patch: Partial<NonNullable<(typeof config)[AgentProvider]>>) =>
    allowed() &&
    onChange({ ...value, providerBinaries: { ...config, [provider]: { binary: '', ...config[provider], ...patch } } })
  const browse = async (provider: AgentProvider) => {
    try {
      const path = await invoke('providers.pickBinary')
      if (path) change(provider, { binary: path })
    } catch (reason) {
      setError(errorText(reason))
    }
  }
  // A login signed in from another device or a terminal shows its new account here without a manual refresh.
  useEffect(() => {
    if (viewOnly) return
    return on('logins:changed', () => {
      // The host saw a login change, so the one being signed in has landed: this check is its last.
      recheckLogin(false)
      loginPending.current = null
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [config, invoke, viewOnly] by design; the values it reads beyond these are current as of that run
  }, [config, invoke, viewOnly, on])
  useEffect(() => {
    if (viewOnly) return
    const onFocus = () => recheckLogin(true)
    window.addEventListener('focus', onFocus)
    // A sign-in that landed while the connection was lost announces nothing afterwards.
    const offGap = onHostChanges(on, [], () => recheckLogin(true))
    return () => {
      window.removeEventListener('focus', onFocus)
      offGap()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [config, invoke, viewOnly] by design; the values it reads beyond these are current as of that run
  }, [config, invoke, viewOnly, on])
  // An install the host is running in the background (started here earlier, from another window or by auto-update)
  // keeps showing as installing, and its card settles when the host finishes.
  const installingKey = statuses
    .filter((entry) => entry.updating)
    .map((entry) => entry.provider)
    .join()
  useEffect(() => {
    if (viewOnly || !installingKey || updating) return
    const timer = setInterval(() => void refresh(false, true, installingKey.split(',') as AgentProvider[]), 3000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restarted when the set of installing providers changes
  }, [installingKey, updating, viewOnly])
  /** One change to a provider's logins; the top login on becomes the one new threads use. */
  const changeLogin = (provider: AgentProvider, login: LoginChange) => {
    const next = changeLogins(config, provider, login)
    change(provider, {
      ...next,
      defaultAccountEnabled: next.defaultAccountEnabled ? undefined : false,
      defaultAccountRemoved: next.defaultAccountRemoved ? true : undefined,
    })
  }
  const arrange = (provider: AgentProvider, order: string[]) => changeLogin(provider, { kind: 'order', order })
  const toggleAccount = (provider: AgentProvider, id: string, enabled: boolean) =>
    changeLogin(provider, { kind: 'toggle', id, enabled })
  const remove = (provider: AgentProvider, id: string) => {
    // A removed login leaves its identity too, so nothing refers to it after Save changes.
    accountIdentities.setOwner(accountKey('provider', provider, id), '')
    if (canShare)
      void invoke('mcpConnectors.removeAccount', provider, id).then(
        () => refetchMcp(),
        () => {},
      )
    changeLogin(provider, { kind: 'remove', id })
  }
  const restoreDefault = (provider: AgentProvider) => changeLogin(provider, { kind: 'restore-default' })
  const rename = (provider: AgentProvider, id: string, name: string) =>
    changeLogin(provider, { kind: 'rename', id, name })
  // A sign-in in the setup terminal shows here once the login holds, without returning to the window or refreshing.
  const signing = useRef<{ provider: AgentProvider; accountId: string } | null>(null)
  /** The login being signed in: 'signing' while its terminal runs, 'unsettled' when it signed in but never named itself. */
  const [loginPhase, setLoginPhase] = useState<{
    provider: AgentProvider
    accountId: string
    phase: 'signing' | 'unsettled'
  } | null>(null)
  const readSignIn = async () => {
    const target = signing.current
    if (!target) return undefined
    return (await invoke('providers.statusOf', target.provider, config)).signIn?.[target.accountId]
  }
  const watchSignIn = useSignInWatch(readSignIn, async () => {
    const target = signing.current
    if (!target) return
    loginPending.current = null
    // The credentials land before the account's profile: read again a few times until it names itself.
    const settled = await followSignIn(
      readSignIn,
      () => refresh(false, true, [target.provider]),
      undefined,
      undefined,
      undefined,
      reportsIdentity(target.provider),
    )
    if (signing.current === target) setLoginPhase(settled ? null : { ...target, phase: 'unsettled' })
  })
  const login = async (
    provider: AgentProvider,
    accountId = config[provider]?.accountId || 'default',
    method?: LoginMethod,
  ) => {
    if (!allowed()) return
    const target =
      accountId === (config[provider]?.accountId || 'default')
        ? config
        : { ...config, [provider]: { binary: '', ...config[provider], accountId } }
    setError(null)
    try {
      const command = await (method
        ? invoke('providers.loginCommand', provider, target, false, method)
        : invoke('providers.loginCommand', provider, target))
      if (!allowed()) return
      if (command) {
        loginPending.current = provider
        signing.current = { provider, accountId }
        setLoginPhase({ provider, accountId, phase: 'signing' })
        // Closing the terminal without a sign-in leaves nothing to wait for.
        runProviderCommand(`${providerName(provider)} · ${t('Login')}`, command, () => {
          // Leave time for the watch to read the result before the row stops saying it is signing in.
          setTimeout(
            () =>
              setLoginPhase((now) =>
                now?.phase === 'signing' && now.accountId === accountId && now.provider === provider ? null : now,
              ),
            8000,
          )
        })
        watchSignIn()
        return
      }
      if (provider === 'antigravity') {
        const environment = await Promise.resolve(invoke('providers.environment')).catch(() => null)
        const method = statuses.find((entry) => entry.provider === 'antigravity')?.signIn?.[accountId]?.detail
        if (allowed()) setAntigravity({ accountId, keys: environment?.keys.antigravity ?? [], method })
        return
      }
      // Grok Build's SDK signs in inside Ramu: the browser opens, and the call returns once sign-in completes.
      setSigningIn(provider)
      try {
        await invoke('providers.signIn', provider, accountId)
        void refresh(false, false, [provider])
      } finally {
        setSigningIn(null)
      }
    } catch (reason) {
      setError(errorText(reason))
    }
  }
  const update = async (provider: AgentProvider, now = false) => {
    setUpdating(provider)
    setError(null)
    try {
      await invoke('providers.update', provider, now)
      await refresh(false, false, [provider])
    } catch (reason) {
      // The card shows a failed update with its next steps; the page says it only when the card cannot.
      await refresh(false, false, [provider]).catch(() => setError(errorText(reason)))
    } finally {
      setUpdating(null)
    }
  }
  // One after another: installers share global package folders, and each card shows its own progress meanwhile.
  const updateAll = async () => {
    setError(null)
    const failed: string[] = []
    for (const { provider } of updatable) {
      setUpdating(provider)
      await invoke('providers.update', provider).catch(() => failed.push(providerName(provider)))
    }
    setUpdating(null)
    await refresh(
      false,
      false,
      updatable.map((entry) => entry.provider),
    )
    // Each failed card already says why and offers Try again.
    if (failed.length) setError(t('{0} could not be updated. See each card for why.', { 0: failed.join(', ') }))
  }
  const add = (provider: AgentProvider, identityId: string) => {
    const id = crypto.randomUUID()
    changeLogin(provider, { kind: 'add', id })
    // Its identity is saved with the login itself, on Save changes.
    if (identityId) accountIdentities.setOwner(accountKey('provider', provider, id), identityId)
    // A backup account starts out sharing approved MCP connections; it stays editable in its row.
    if (canShare) void setSharing(provider, [id], true)
  }
  return (
    <div className="settings-form [&_p]:m-0 [&_p]:leading-[1.55] flex flex-col gap-3 provider-settings">
      {viewOnly && <p role="status">{t(VIEW_ONLY_WRITE_NOTICE)}</p>}
      <fieldset disabled={viewOnly} className="contents">
        <SettingsRow setting="providerUpdateChecks" className="settings-toggle [&:not(:has(+_.settings-row))]:mb-0">
          <span>
            <SettingsTitle>{t('Check provider updates')}</SettingsTitle>
            <span className="muted text-muted-foreground block small text-caption">
              {t('Runs in the background, even while Ramu is closed.')}
            </span>
          </span>
          <span className="flex flex-none items-center gap-2.5">
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void refresh(true)}>
              <RefreshCw size={14} className={busy ? 'spin [animation:spin_0.9s_linear_infinite]' : ''} />
              {busy ? t('Checking providers…') : t('Check now')}
            </Button>
            <Switch
              aria-label={t('Check provider updates')}
              checked={value.providerUpdateChecks}
              onCheckedChange={(checked) => {
                if (allowed()) onChange({ ...value, providerUpdateChecks: checked })
              }}
            />
          </span>
        </SettingsRow>
        {error && (
          <p className="error text-bad small text-caption" role="alert">
            {error}
          </p>
        )}
        {updatable.length > 1 && (
          <div className="flex items-center gap-3 rounded-(--radius-m) bg-fill px-3 py-2">
            <Download size={15} className="flex-none text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1 text-caption text-muted-foreground">
              {t('Updates for {0}', { 0: updatable.map((entry) => providerName(entry.provider)).join(', ') })}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={updating !== null || viewOnly}
              onClick={() => void updateAll()}
            >
              {updating ? t('Updating {0}…', { '0': providerName(updating) }) : t('Update all')}
            </Button>
          </div>
        )}
        {AGENT_PROVIDERS.map((provider) => {
          const status = statuses.find((item) => item.provider === provider),
            preferences = config[provider]
          // The draft decides, so the switch answers instantly; the status only catches up after the next check.
          const enabled = providerEnabled(config, provider),
            onCount = AGENT_PROVIDERS.filter((item) => providerEnabled(config, item)).length
          return (
            <ProviderCard
              key={provider}
              provider={provider}
              status={status}
              preferences={preferences}
              enabled={enabled}
              lastEnabled={onCount <= 1}
              accountUsage={accountUsage}
              signingIn={signingIn === provider}
              loginPhase={(id) =>
                loginPhase?.provider === provider && loginPhase.accountId === id ? loginPhase.phase : undefined
              }
              onRetryLogin={(id) => {
                signing.current = { provider, accountId: id }
                setLoginPhase({ provider, accountId: id, phase: 'signing' })
                void followSignIn(
                  readSignIn,
                  () => refresh(false, true, [provider]),
                  undefined,
                  undefined,
                  undefined,
                  reportsIdentity(provider),
                ).then((settled) => setLoginPhase(settled ? null : { provider, accountId: id, phase: 'unsettled' }))
              }}
              updating={updating}
              onChange={(patch) => change(provider, patch)}
              onLogin={(accountId) => {
                if (provider !== 'cursor') void login(provider, accountId)
                else if (allowed()) setGrokBuild(accountId)
              }}
              onApiKey={
                canShare && supportsApiKey(provider)
                  ? (accountId, name) => {
                      if (allowed()) setApiKey({ provider, accountId, name })
                    }
                  : undefined
              }
              onToggleAccount={(id, on) => toggleAccount(provider, id, on)}
              onReorder={(order) => arrange(provider, order)}
              onRename={(id, label) => rename(provider, id, label)}
              onRemove={(id) => remove(provider, id)}
              onAddAccount={(identityId) => add(provider, identityId)}
              onRestoreDefault={() => restoreDefault(provider)}
              mcpSharing={
                canShare ? (id) => valueOf(`mcp-sharing:${provider}:${id}`, sharing(provider, id)) : undefined
              }
              onMcpSharing={(ids, on) => {
                for (const id of ids)
                  stage(`mcp-sharing:${provider}:${id}`, on, sharing(provider, id), (value) =>
                    setSharing(provider, [id], !!value),
                  )
              }}
              mcpReadiness={canShare ? (id) => readiness(provider, id) : undefined}
              mcpRechecking={(id) => rechecking === `${provider}:${id}`}
              onMcpRecheck={canShare ? (id) => void recheck(provider, id) : undefined}
              onUpdate={() => void update(provider)}
              onUpdateNow={() => void update(provider, true)}
              stale={stale && !!status}
              checking={checking.has(provider)}
              onCheckAgain={() => void refresh(false, false, [provider])}
              onUpdateRamu={onOpenSection ? () => onOpenSection('about') : undefined}
              onBrowse={() => void browse(provider)}
              models={
                <ProviderModels
                  provider={provider}
                  models={catalogs.find((catalog) => catalog.provider === provider)?.models ?? []}
                  listed={value.visibleModels?.[provider]}
                  onChange={(listed) => {
                    if (!allowed()) return
                    const { [provider]: _previous, ...others } = value.visibleModels ?? {}
                    onChange({ ...value, visibleModels: listed ? { ...others, [provider]: listed } : others })
                  }}
                />
              }
            />
          )
        })}
      </fieldset>
      {apiKey && (
        <ApiKeySignIn
          provider={apiKey.provider}
          account={apiKey.name}
          saved={!!statuses.find((item) => item.provider === apiKey.provider)?.signIn?.[apiKey.accountId]?.apiKey}
          onClose={() => setApiKey(null)}
          onSubmit={async (variable, key) => {
            await invoke('providers.setApiKey', apiKey.provider, apiKey.accountId, variable, key)
            void refresh(false, false, [apiKey.provider])
          }}
        />
      )}
      {grokBuild && (
        <GrokBuildSignIn
          current={statuses.find((item) => item.provider === 'cursor')?.signIn?.[grokBuild]?.method}
          onClose={() => setGrokBuild(null)}
          onSubmit={(method) => {
            setGrokBuild(null)
            void login('cursor', grokBuild, method)
          }}
        />
      )}
      {antigravity && (
        <AntigravitySignIn
          hasKey={(method) => antigravity.keys.includes(antigravityKeyName(method))}
          current={antigravity.method}
          onClose={() => setAntigravity(null)}
          onSubmit={async (input) => {
            setSigningIn('antigravity')
            try {
              const started = await invoke('providers.signIn', 'antigravity', antigravity.accountId, input)
              if (!started) void refresh(false, false, ['antigravity'])
              return started
            } finally {
              setSigningIn(null)
            }
          }}
          onCode={async (code) => {
            if (code === null) return invoke('providers.completeSignIn', 'antigravity', antigravity.accountId, null)
            setSigningIn('antigravity')
            try {
              await invoke('providers.completeSignIn', 'antigravity', antigravity.accountId, code)
              void refresh(false, false, ['antigravity'])
            } finally {
              setSigningIn(null)
            }
          }}
        />
      )}
    </div>
  )
}
