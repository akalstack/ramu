import { useState } from 'react'
import { displayName } from '@ramu/shared/browseCatalog'
import { claudeCodeAvailability, type ClaudeCodeInstalledPlugin } from '@ramu/shared/claudeCodePlugins'
import { pluginLabel, shownOrigin, versionText } from '@ramu/shared/pluginOrigin'
import { shareAsk, type PluginReviews, type ReviewAsk } from '@ramu/shared/pluginReviews'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import { Button } from '@/components/desktop-button'
import { Switch } from '@/components/ui/switch'
import { Dialog } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { TrustBadge } from './TrustBadge'
import { ExtensionIcon } from '../connectors/parts'

/** How each kind of Claude Code part reaches the other providers, as the detail lists it. */
const PART_ROWS = [
  { key: 'skills', label: 'Skills', as: 'Skills' },
  { key: 'commands', label: 'Commands', as: 'Skills named like the command' },
  { key: 'agents', label: 'Agents', as: 'Helper skills' },
  { key: 'mcp', label: 'MCP servers', as: 'MCP servers' },
] as const

/**
 * One plugin Claude Code has: where it works right now, provider by provider, and what each of its parts becomes on
 * the other providers. One switch turns it off or on for every provider; adding it for the others shows the
 * permission screen first.
 */
export function ClaudeCodeDetail({
  plugin,
  reviews,
  onReview,
  onRemove,
  onChanged,
  onClose,
}: {
  plugin: ClaudeCodeInstalledPlugin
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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [stopping, setStopping] = useState(false)
  const { mirror } = plugin
  const act = (run: () => Promise<unknown>, then: () => void) => {
    setBusy(true)
    setError(null)
    run().then(
      () => {
        setBusy(false)
        then()
      },
      (reason) => {
        setBusy(false)
        setError(errorText(reason))
      },
    )
  }
  if (stopping && mirror)
    return (
      <Dialog
        title={t('Stop using {name} on other providers?', { name: displayName(plugin.name) })}
        confirmLabel={t('Stop using')}
        danger
        busy={busy}
        error={error}
        onConfirm={() =>
          act(
            () => invoke('plugins.uninstall', mirror.id),
            () => {
              setStopping(false)
              onChanged()
            },
          )
        }
        onCancel={() => setStopping(false)}
      >
        <p className="m-0 text-control text-foreground">
          {t('Its skills and MCP servers are taken out of the other providers. Claude Code keeps the plugin as it is.')}
        </p>
      </Dialog>
    )
  const availability = claudeCodeAvailability(plugin)
  const status = (provider: (typeof AGENT_PROVIDERS)[number]) => {
    const counts = [
      availability.counts.skills ? t('Skills {count}', { count: availability.counts.skills }) : '',
      availability.counts.mcp ? t('MCP {count}', { count: availability.counts.mcp }) : '',
    ].filter(Boolean)
    if (provider === 'claude-code') {
      const own = [
        ...[
          plugin.parts.skills.length + plugin.parts.commands.length + plugin.parts.agents.length
            ? t('Skills {count}', {
                count: plugin.parts.skills.length + plugin.parts.commands.length + plugin.parts.agents.length,
              })
            : '',
          plugin.parts.mcp.length ? t('MCP {count}', { count: plugin.parts.mcp.length }) : '',
        ],
        ...plugin.parts.claudeOnly.map((part) => t(part)),
      ].filter(Boolean)
      return plugin.enabled === false ? t('Off') : own.join(' · ') || t('On')
    }
    if (!mirror) return t('Not added')
    if (!mirror.enabled) return t('Off')
    return counts.join(' · ') || t('On')
  }
  const on = plugin.enabled !== false
  const origin = shownOrigin(plugin.origin, plugin.id)
  const label = pluginLabel('community', origin)
  return (
    <Dialog
      title={displayName(plugin.name)}
      confirmLabel={t('Done')}
      cancellable={false}
      error={error}
      onConfirm={onClose}
      onCancel={onClose}
      footerLeading={
        onRemove && (
          <Button size="sm" variant="ghost" className="hover:text-bad" onClick={onRemove}>
            {t('Remove')}
          </Button>
        )
      }
    >
      <div className="dialog-wide flex min-w-0 flex-col gap-3">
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
        <section className="flex flex-col gap-1" aria-label={t('Where it works')}>
          <h4 className="m-0 text-caption font-medium text-(--text-3)">{t('Where it works')}</h4>
          <ul className="m-0 flex list-none flex-col p-0">
            {AGENT_PROVIDERS.map((provider) => (
              <li key={provider} className="flex h-7 items-center gap-2 text-control">
                <span className="w-36 flex-none truncate text-muted-foreground">{providerName(provider)}</span>
                <span className="min-w-0 truncate text-foreground">{status(provider)}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="flex flex-col gap-1" aria-label={t('What it brings')}>
          <h4 className="m-0 text-caption font-medium text-(--text-3)">{t('What it brings')}</h4>
          <ul className="m-0 flex list-none flex-col p-0">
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
        </section>
        {plugin.unshareable ? (
          <p className="m-0 text-caption text-muted-foreground">
            {plugin.unshareable === 'name'
              ? t('Its name is not one Ramu can use, so only Claude Code has it.')
              : t('It has no skills, commands, agents or MCP servers other providers could use.')}
          </p>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <span className="text-caption text-muted-foreground">
              {mirror
                ? mirror.stale
                  ? t('Claude Code updated this plugin. Review the new version for other providers.')
                  : t('Claude Code and other providers use the same files.')
                : t('Add it to give Codex, OpenCode, Cursor and Antigravity its skills and MCP servers.')}
            </span>
            {mirror && (
              <Button size="sm" variant="ghost" className="flex-none" disabled={busy} onClick={() => setStopping(true)}>
                {t('Stop using on other providers')}
              </Button>
            )}
            {(!mirror || mirror.stale) && (
              <Button
                size="sm"
                disabled={busy}
                onPointerEnter={() => reviews.ahead(shareAsk(plugin))}
                onFocus={() => reviews.ahead(shareAsk(plugin))}
                onClick={() => onReview(shareAsk(plugin))}
              >
                {mirror ? t('Review update') : t('Use on other providers')}
              </Button>
            )}
          </div>
        )}
      </div>
    </Dialog>
  )
}
