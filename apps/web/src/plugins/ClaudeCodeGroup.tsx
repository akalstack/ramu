import { useState } from 'react'
import { RefreshCw } from '@/icons'
import {
  claudeCodeCommand,
  claudeCodeArgs,
  claudeCodeLine,
  claudeCodeRows,
  type ClaudeCodeAction,
  type ClaudeCodeInstalledPlugin,
  type ClaudeCodePlugins,
} from '@ramu/shared/claudeCodePlugins'
import { claudeCodePluginRemoval, type PluginRemoval } from '@ramu/shared/pluginRemoval'
import { shownOrigin } from '@ramu/shared/pluginOrigin'
import type { InstalledPlugin } from '@ramu/shared/plugins'
import type { PluginReviews, ReviewAsk } from '@ramu/shared/pluginReviews'
import { Button } from '@/components/desktop-button'
import { Badge } from '@/components/ui/badge'
import { useHost } from '../workspace/HostProvider'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { ExtensionGrid, ExtensionItem, Quiet, SectionTitle } from '../connectors/parts'
import { ClaudeCodeDetail } from './ClaudeCodeDetail'
import { pluginRowMenu } from './PluginRemoveDialog'
import { PluginReviewDialog } from './PluginReviewDialog'
import { TrustBadge } from './TrustBadge'

/**
 * Browse's Claude Code group: the plugins Claude Code has on this host, the marketplaces it knows and what they offer.
 * Hidden where Claude Code is missing or signed out, or has nothing to list. Installing runs the `claude plugin` command
 * only after a click, with the exact command shown first.
 */
export function ClaudeCodeGroup({
  state,
  copies,
  query,
  ramu,
  reviews,
  removing,
  onRemove,
  load,
}: {
  state: ClaudeCodePlugins
  /** Ramu's own plugins, among them what the other providers got from Claude Code's. */
  copies: readonly InstalledPlugin[]
  query: string
  /** The names Ramu's own catalogue lists, null until it is read. */
  ramu: readonly string[] | null
  reviews: PluginReviews
  /** A removal's confirmation is open, in place of the details. */
  removing: boolean
  onRemove: (removal: PluginRemoval) => void
  load: () => void
}) {
  useLanguage()
  const { invoke } = useHost()
  const [pending, setPending] = useState<ClaudeCodeAction | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [review, setReview] = useState<ReviewAsk | null>(null)
  const text = query.trim().toLowerCase()
  const matches = (...values: (string | null)[]) => !text || values.some((value) => value?.toLowerCase().includes(text))
  const rows = claudeCodeRows(state, ramu)
  if (!rows.installed.length && !rows.offers.length) return null
  const installed = rows.installed.filter((plugin) => matches(plugin.name, plugin.description))
  const offers = rows.offers.filter((plugin) => matches(plugin.name, plugin.description, plugin.category))
  const openPlugin = state.installed.find((plugin) => plugin.id === openId) ?? null
  /** Opens the confirmation for a plugin, or nothing on a host that cannot remove one. */
  const removeOf = (plugin: ClaudeCodeInstalledPlugin) => {
    const removal = claudeCodePluginRemoval(plugin, copies.find((copy) => copy.claudeCodeId === plugin.id) ?? null)
    return removal ? () => onRemove(removal) : undefined
  }
  const args = pending ? claudeCodeArgs(pending) : null
  const run = () => {
    if (!pending || busy) return
    setBusy(true)
    setError(null)
    void invoke('claudePlugins.run', pending)
      .then(() => {
        setPending(null)
        load()
      })
      .catch((reason: unknown) => setError(errorText(reason)))
      .finally(() => setBusy(false))
  }
  const ask = (action: ClaudeCodeAction) => {
    setError(null)
    setPending(action)
  }
  return (
    <>
      <SectionTitle
        title={t('Claude Code')}
        count={rows.installed.length}
        help={t('Plugins Claude Code has on this host. Adding one runs the claude command shown, only when you click.')}
      />
      {error && <Quiet alert>{error}</Quiet>}
      {args && pending && (
        <div className="flex items-center gap-2 px-2 py-2 text-caption">
          <span className="min-w-0 flex-1 truncate text-muted-foreground">
            {t('Runs on this host:')} <code>{claudeCodeCommand(args)}</code>
          </span>
          <Button size="sm" variant="secondary" disabled={busy} onClick={run}>
            {busy && <RefreshCw size={13} className="animate-spin" aria-hidden />}
            {t('Run')}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setPending(null)}>
            {t('Cancel')}
          </Button>
        </div>
      )}
      <ExtensionGrid label={t('Claude Code')}>
        {installed.map((plugin) => (
          <ExtensionItem
            key={plugin.id}
            name={plugin.name}
            subtitle={claudeCodeLine(plugin, t)}
            muted={plugin.enabled === false}
            selected={plugin.id === openId}
            onOpen={() => setOpenId(plugin.id)}
            menu={pluginRowMenu(plugin.name, () => setOpenId(plugin.id), removeOf(plugin))}
            badge={
              <span className="flex items-center gap-1.5">
                {plugin.enabled === false && <Badge variant="outline">{t('Off')}</Badge>}
                <TrustBadge trust="community" origin={shownOrigin(plugin.origin, plugin.id)} />
              </span>
            }
          />
        ))}
        {offers.map((plugin) => (
          <ExtensionItem
            key={plugin.id}
            name={plugin.name}
            subtitle={plugin.description}
            badge={<TrustBadge trust="community" origin={shownOrigin(plugin.origin, plugin.id)} />}
            action={
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                aria-label={t('Install {name}', { name: plugin.name })}
                onClick={() => ask({ kind: 'install', id: plugin.id })}
              >
                {t('Install')}
              </Button>
            }
          />
        ))}
      </ExtensionGrid>
      {installed.length === 0 && offers.length === 0 && <Quiet>{t('Nothing matches.')}</Quiet>}
      {openPlugin && !review && !removing && (
        <ClaudeCodeDetail
          plugin={openPlugin}
          reviews={reviews}
          onReview={setReview}
          onRemove={removeOf(openPlugin)}
          onChanged={load}
          onClose={() => setOpenId(null)}
        />
      )}
      {review && (
        <PluginReviewDialog
          key={review.key}
          ask={review}
          reviews={reviews}
          onDone={() => {
            setReview(null)
            load()
          }}
          onCancel={() => setReview(null)}
        />
      )}
    </>
  )
}
