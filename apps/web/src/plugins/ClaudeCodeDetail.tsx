import { useState } from 'react'
import { displayName } from '@ramu/shared/browseCatalog'
import {
  batchProblem,
  claudeCodeAvailability,
  claudeCodeProviderNote,
  type ClaudeCodeBatchResult,
  type ClaudeCodeInstalledPlugin,
} from '@ramu/shared/claudeCodePlugins'
import { pluginLabel, shownOrigin, versionText } from '@ramu/shared/pluginOrigin'
import { canInstallFor, pluginUseEqual, pluginUseOf, type PluginUse } from '@ramu/shared/pluginUse'
import { shareAsk, type PluginReviews, type ReviewAsk } from '@ramu/shared/pluginReviews'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import type { InstalledPlugin } from '@ramu/shared/plugins'
import type { Project } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Switch } from '@/components/ui/switch'
import { Dialog } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { useHostPreferences } from '../connectors/hostLogins'
import { useLoginNames } from '../connectors/loginNames'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { TrustBadge } from './TrustBadge'
import { ExtensionIcon } from '../connectors/parts'
import { ClaudeBatchStatus } from './ClaudeBatchStatus'
import { PluginUsePicker } from './PluginUsePicker'
import { useLeavable } from '../connectors/hostWork'

/** How each kind of Claude Code part reaches the other providers, as the detail lists it. */
const PART_ROWS = [
  { key: 'skills', label: 'Skills', as: 'Skills' },
  { key: 'commands', label: 'Commands', as: 'Skills named like the command' },
  { key: 'agents', label: 'Agents', as: 'Helper skills' },
  { key: 'mcp', label: 'MCP servers', as: 'MCP servers' },
] as const

/** Initial `PluginUse` matching where a Claude Code plugin currently lives across Claude logins and its Ramu mirror. */
function initialUseFor(
  plugin: ClaudeCodeInstalledPlugin,
  allClaudeAccounts: readonly string[],
  mirrorPlugin: InstalledPlugin | null,
): PluginUse {
  const installedClaude = plugin.accounts ?? (allClaudeAccounts.length ? [allClaudeAccounts[0]!] : [])
  const claudeOn = installedClaude.length > 0
  const otherProviders = mirrorPlugin
    ? pluginUseOf(mirrorPlugin).providers.filter((provider) => provider !== 'claude-code')
    : (plugin.mirror?.providers ?? []).filter((provider) => provider !== 'claude-code')
  const providers = AGENT_PROVIDERS.filter((provider) =>
    provider === 'claude-code' ? claudeOn : otherProviders.includes(provider),
  )
  const mirrorUse = mirrorPlugin ? pluginUseOf(mirrorPlugin) : null
  const logins = { ...(mirrorUse?.logins ?? {}) }
  if (claudeOn && allClaudeAccounts.length > 1 && installedClaude.length < allClaudeAccounts.length) {
    logins['claude-code'] = [...installedClaude]
  } else {
    delete logins['claude-code']
  }
  return {
    providers,
    ...(Object.keys(logins).length ? { logins } : {}),
    projects: mirrorUse?.projects ?? { all: true },
  }
}

/**
 * One plugin Claude Code has: who gets it across Claude logins, other providers and projects, with edit and remove
 * supporting partial failure retry per login.
 */
export function ClaudeCodeDetail({
  plugin,
  mirrorPlugin = null,
  allClaudeAccounts = [],
  multiLogin = false,
  projects = [],
  reviews,
  onReview,
  onRemove,
  onChanged,
  onClose,
}: {
  plugin: ClaudeCodeInstalledPlugin
  mirrorPlugin?: InstalledPlugin | null
  allClaudeAccounts?: readonly string[]
  multiLogin?: boolean
  projects?: readonly Project[]
  reviews: PluginReviews
  /** The permission screen for adding (or updating) the plugin for other providers. */
  onReview: (ask: ReviewAsk) => void
  /** The confirmation that names what removing it takes out; absent on a host that cannot remove it. */
  onRemove: (() => void) | undefined
  onChanged: () => void
  onClose: () => void
}) {
  useLanguage()
  const { invoke } = useHost()
  const config = useHostPreferences().providerBinaries
  const loginsOf = useLoginNames()
  const [busy, setBusy] = useState(false)
  const leavable = useLeavable()
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  const [confirmingAdd, setConfirmingAdd] = useState(false)
  const [batchResult, setBatchResult] = useState<ClaudeCodeBatchResult | null>(null)
  const [batchKind, setBatchKind] = useState<'use' | 'remove'>('use')
  const { mirror } = plugin
  const savedUse = initialUseFor(plugin, allClaudeAccounts, mirrorPlugin)
  const [draftUse, setDraftUse] = useState<PluginUse>(savedUse)
  const useDirty = !pluginUseEqual(draftUse, savedUse)
  const useAllowed = canInstallFor(draftUse)

  const loginLabel = (accountId: string) =>
    loginsOf['claude-code']?.find((login) => login.id === accountId)?.name ??
    (accountId === 'default' ? t('Default login') : accountId)

  const installedSet = new Set(plugin.accounts ?? allClaudeAccounts.slice(0, 1))
  const addsClaudeLogin =
    draftUse.providers.includes('claude-code') &&
    allClaudeAccounts.some(
      (id) =>
        !installedSet.has(id) &&
        (draftUse.logins?.['claude-code'] === undefined || draftUse.logins['claude-code'].includes(id)),
    )

  const act = (run: () => Promise<unknown>, then: () => void) => {
    setBusy(true)
    setError(null)
    run().then(
      () => {
        setBusy(false)
        then()
      },
      (reason) => {
        if (leavable.failedLater(reason)) return
        setBusy(false)
        setError(errorText(reason))
      },
    )
  }

  const runSetUse = (retryAccounts?: string[]) => {
    if (addsClaudeLogin && !confirmingAdd && !retryAccounts) {
      setConfirmingAdd(true)
      return
    }
    setBusy(true)
    setError(null)
    invoke('claudePlugins.setUse', {
      id: plugin.id,
      use: draftUse,
      community: addsClaudeLogin ? true : undefined,
      ...(retryAccounts ? { claudeAccounts: retryAccounts } : {}),
    }).then(
      (result) => {
        setBusy(false)
        setConfirmingAdd(false)
        const merged =
          retryAccounts && batchResult
            ? {
                ...result,
                results: [
                  ...batchResult.results.filter((entry) => !retryAccounts.includes(entry.accountId)),
                  ...result.results,
                ],
              }
            : result
        setBatchKind('use')
        setBatchResult(merged)
        onChanged()
        const problem = batchProblem(merged)
        if (problem) leavable.failedLater(problem)
        else if (leavable.open()) onClose()
      },
      (reason) => {
        if (leavable.failedLater(reason)) return
        setBusy(false)
        setConfirmingAdd(false)
        setError(errorText(reason))
      },
    )
  }

  const runRemove = (retryAccounts?: string[]) => {
    setBusy(true)
    setError(null)
    invoke('claudePlugins.uninstall', {
      id: plugin.id,
      ...(retryAccounts ? { accounts: retryAccounts } : {}),
    }).then(
      (result) => {
        setBusy(false)
        const merged =
          retryAccounts && batchResult
            ? {
                ...result,
                results: [
                  ...batchResult.results.filter((entry) => !retryAccounts.includes(entry.accountId)),
                  ...result.results,
                ],
              }
            : result
        setBatchKind('remove')
        setBatchResult(merged)
        onChanged()
        setRemoving(false)
        const problem = batchProblem(merged)
        if (problem) leavable.failedLater(problem)
        else if (leavable.open()) onClose()
      },
      (reason) => {
        if (leavable.failedLater(reason)) return
        setBusy(false)
        setError(errorText(reason))
      },
    )
  }

  if (confirmingAdd)
    return (
      <Dialog
        title={t('Install a community plugin?')}
        confirmLabel={t('Install anyway')}
        danger
        initialFocus="cancel"
        busy={busy}
        leavable
        error={error}
        onConfirm={() => runSetUse()}
        onCancel={() => setConfirmingAdd(false)}
      >
        <p className="m-0 text-control text-foreground">
          {t(
            'Nobody has reviewed {name}. It comes from a Claude Code marketplace and Ramu has not checked what it does. Install it only if you trust {author}.',
            { name: displayName(plugin.name), author: plugin.marketplace },
          )}
        </p>
      </Dialog>
    )

  if (removing)
    return (
      <Dialog
        title={
          multiLogin
            ? t('Remove {name}?', { name: displayName(plugin.name) })
            : t('Stop using {name} on other providers?', { name: displayName(plugin.name) })
        }
        confirmLabel={multiLogin ? t('Remove') : t('Stop using')}
        danger
        initialFocus="cancel"
        busy={busy}
        leavable
        error={error}
        onConfirm={() =>
          multiLogin
            ? runRemove()
            : mirror
              ? act(
                  () => invoke('plugins.uninstall', mirror.id),
                  () => {
                    setRemoving(false)
                    onChanged()
                  },
                )
              : setRemoving(false)
        }
        onCancel={() => setRemoving(false)}
      >
        <p className="m-0 text-control text-foreground">
          {multiLogin
            ? t(
                'Removes this plugin everywhere it was installed: every Claude login that has it and every other provider it was added to.',
              )
            : t(
                'Its skills and MCP servers are taken out of the other providers. Claude Code keeps the plugin as it is.',
              )}
        </p>
      </Dialog>
    )

  const availability = claudeCodeAvailability(plugin)
  const counts = {
    skills: plugin.parts.skills.length + plugin.parts.commands.length + plugin.parts.agents.length,
    mcp: plugin.parts.mcp.length,
  }
  const on = plugin.enabled !== false
  const canEditUse = multiLogin && !plugin.unshareable
  const retryMode = batchKind
  const origin = shownOrigin(plugin.origin, plugin.id)
  const label = pluginLabel('community', origin)
  return (
    <Dialog
      title={displayName(plugin.name)}
      confirmLabel={canEditUse && useDirty ? t('Save') : t('Done')}
      confirmDisabled={canEditUse && useDirty && !useAllowed.ok}
      cancellable={canEditUse && useDirty}
      busy={busy}
      leavable
      error={error}
      onConfirm={() => (canEditUse && useDirty ? runSetUse() : onClose())}
      onCancel={onClose}
      footerLeading={
        <>
          {multiLogin ? (
            <Button
              size="sm"
              variant="ghost"
              className="mr-auto hover:text-bad"
              disabled={busy}
              onClick={() => setRemoving(true)}
            >
              {t('Remove')}
            </Button>
          ) : (
            <>
              {onRemove && (
                <Button size="sm" variant="ghost" className="mr-auto hover:text-bad" disabled={busy} onClick={onRemove}>
                  {t('Remove')}
                </Button>
              )}
              {mirror && (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRemoving(true)}>
                  {t('Stop using on other providers')}
                </Button>
              )}
            </>
          )}
          {canEditUse && useDirty && !useAllowed.ok && (
            <span className="text-caption text-muted-foreground">{t(useAllowed.reason)}</span>
          )}
        </>
      }
    >
      <div className="dialog-wide flex max-h-[min(560px,calc(100vh-190px))] min-w-0 flex-col gap-3 overflow-y-auto pr-2">
        <div className="flex min-w-0 items-start gap-3">
          <ExtensionIcon name={plugin.name} size={44} />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <TrustBadge trust="community" origin={origin} />
              <span className="text-caption text-muted-foreground">
                {versionText(t, plugin.version, plugin.commit)}
              </span>
            </div>
            {plugin.description && <p className="m-0 text-control text-foreground">{plugin.description}</p>}
            <p className="m-0 text-caption text-muted-foreground">{t(label.help, label.values)}</p>
          </div>
        </div>

        {batchResult && (
          <ClaudeBatchStatus
            result={batchResult}
            labelFor={loginLabel}
            busy={busy}
            onRetry={(failedAccounts) =>
              retryMode === 'remove' ? runRemove(failedAccounts) : runSetUse(failedAccounts)
            }
          />
        )}

        <div className="flex min-h-9 items-center justify-between gap-3 rounded-(--radius-s) bg-fill px-3 py-1">
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-control text-foreground">{t('On')}</span>
            <span className="text-caption text-muted-foreground">
              {mirror
                ? t('Turns it off or on in Claude Code and every provider you added it to.')
                : t('Turns it off or on in Claude Code.')}
            </span>
          </span>
          <Switch
            size="sm"
            aria-label={t('On')}
            checked={on && (!mirror || mirror.enabled)}
            disabled={busy}
            onCheckedChange={(next) => act(() => invoke('claudePlugins.setEnabled', plugin.id, next), onChanged)}
          />
        </div>

        {canEditUse ? (
          <PluginUsePicker
            value={draftUse}
            onChange={setDraftUse}
            projects={projects}
            loginsOf={loginsOf}
            config={config}
            disabled={busy}
            providerNote={(provider) => claudeCodeProviderNote(counts, plugin.parts.claudeOnly, provider, t)}
            claudeNote={t(
              'Repositories apply to other providers. Claude Code loads its own copy on the chosen Claude logins.',
            )}
          />
        ) : (
          <section className="flex flex-col gap-1" aria-label={t('Where it works')}>
            <h4 className="m-0 text-caption font-medium text-(--text-3)">{t('Where it works')}</h4>
            <ul className="m-0 flex list-none flex-col p-0">
              {AGENT_PROVIDERS.map((provider) => (
                <li key={provider} className="flex h-7 items-center gap-2 text-control">
                  <span className="w-36 flex-none truncate text-muted-foreground">{providerName(provider)}</span>
                  <span className="min-w-0 truncate text-foreground">
                    {provider === 'claude-code'
                      ? plugin.enabled === false
                        ? t('Off')
                        : claudeCodeProviderNote(counts, plugin.parts.claudeOnly, provider, t)
                      : !mirror
                        ? t('Not added')
                        : !mirror.enabled
                          ? t('Off')
                          : claudeCodeProviderNote(availability.counts, plugin.parts.claudeOnly, provider, t)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <details className="rounded-(--radius-s) bg-fill px-3 py-2">
          <summary className="cursor-default select-none text-caption font-medium text-foreground">
            {t('What it brings')} ({counts.skills + counts.mcp + plugin.parts.claudeOnly.length})
          </summary>
          <ul className="m-0 mt-1.5 flex list-none flex-col p-0">
            {PART_ROWS.filter((row) => plugin.parts[row.key].length > 0).map((row) => (
              <li key={row.key} className="flex min-h-7 items-start gap-2 py-0.5 text-control">
                <span className="w-36 flex-none truncate text-muted-foreground">{t(row.label)}</span>
                <span className="min-w-0 flex-1 text-foreground">
                  {plugin.parts[row.key].join(', ')}
                  <span className="block text-caption text-muted-foreground">
                    {t('On other providers: {0}', { 0: t(row.as) })}
                  </span>
                </span>
              </li>
            ))}
            {plugin.parts.claudeOnly.map((part) => (
              <li key={part} className="flex h-7 items-center gap-2 text-control">
                <span className="w-36 flex-none truncate text-muted-foreground">{t(part)}</span>
                <span className="min-w-0 truncate text-foreground">{t('Claude Code only')}</span>
              </li>
            ))}
          </ul>
        </details>

        {plugin.unshareable ? (
          <p className="m-0 text-caption text-muted-foreground">
            {plugin.unshareable === 'name'
              ? t('Its name is not one Ramu can use, so only Claude Code has it.')
              : t('It has no skills, commands, agents or MCP servers other providers could use.')}
          </p>
        ) : (
          (mirror?.stale || (!multiLogin && !mirror)) && (
            <div className="flex items-center justify-between gap-3 rounded-(--radius-s) bg-(--accent-wash) px-3 py-2">
              <span className="text-caption text-foreground">
                {mirror
                  ? t('Claude Code updated this plugin. Review the new version for other providers.')
                  : t('Add it to give Codex, OpenCode, Grok Build and Antigravity its skills and MCP servers.')}
              </span>
              <Button
                size="sm"
                disabled={busy}
                onPointerEnter={() => reviews.ahead(shareAsk(plugin))}
                onFocus={() => reviews.ahead(shareAsk(plugin))}
                onClick={() => onReview(shareAsk(plugin))}
              >
                {mirror ? t('Review update') : t('Use on other providers')}
              </Button>
            </div>
          )
        )}
      </div>
    </Dialog>
  )
}
