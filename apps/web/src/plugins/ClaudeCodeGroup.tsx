import { useState } from 'react'
import {
  claudeCodeLine,
  claudeCodeRows,
  type ClaudeCodeInstalledPlugin,
  type ClaudeCodePlugins,
} from '@ramu/shared/claudeCodePlugins'
import { claudeCodePluginRemoval, type PluginRemoval } from '@ramu/shared/pluginRemoval'
import { shownOrigin } from '@ramu/shared/pluginOrigin'
import { claudeOfferAsk, type PluginReviews, type ReviewAsk } from '@ramu/shared/pluginReviews'
import type { InstalledPlugin } from '@ramu/shared/plugins'
import type { Project } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Badge } from '@/components/ui/badge'
import { t, useLanguage } from '../i18n'
import { ExtensionGrid, ExtensionItem, Quiet, SectionTitle } from '../connectors/parts'
import { ClaudeCodeDetail } from './ClaudeCodeDetail'
import { pluginRowMenu } from './PluginRemoveDialog'
import { PluginReviewDialog } from './PluginReviewDialog'
import { TrustBadge } from './TrustBadge'

/**
 * Browse's Claude Code group: the plugins Claude Code has across signed-in logins on this host, and what its
 * marketplaces offer. Both installed plugins and offers use the same review and detail flow as Ramu plugins.
 */
export function ClaudeCodeGroup({
  state,
  copies,
  query,
  ramu,
  projects = [],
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
  projects?: readonly Project[]
  reviews: PluginReviews
  /** A removal's confirmation is open, in place of the details. */
  removing: boolean
  onRemove: (removal: PluginRemoval) => void
  load: () => void
}) {
  useLanguage()
  const [openId, setOpenId] = useState<string | null>(null)
  const [review, setReview] = useState<ReviewAsk | null>(null)
  const text = query.trim().toLowerCase()
  const matches = (...values: (string | null)[]) => !text || values.some((value) => value?.toLowerCase().includes(text))
  const rows = claudeCodeRows(state, ramu)
  if (!rows.installed.length && !rows.offers.length) return null
  const installed = rows.installed.filter((plugin) => matches(plugin.name, plugin.description, plugin.marketplace))
  const offers = rows.offers.filter((plugin) =>
    matches(plugin.name, plugin.description, plugin.category, plugin.marketplace),
  )
  const openPlugin = state.installed.find((plugin) => plugin.id === openId) ?? null
  const allAccounts = state.accounts ?? [state.accountId]
  const mirrorOf = (plugin: (typeof state.installed)[number]) =>
    plugin.mirror ? (copies.find((entry) => entry.id === plugin.mirror!.id) ?? null) : null
  /** Opens the confirmation for a plugin, or nothing on a host that cannot remove one. */
  const removeOf = (plugin: ClaudeCodeInstalledPlugin) => {
    const removal = claudeCodePluginRemoval(plugin, copies.find((copy) => copy.claudeCodeId === plugin.id) ?? null)
    return removal ? () => onRemove(removal) : undefined
  }
  const startOffer = (offer: (typeof offers)[number]) => setReview(claudeOfferAsk(offer))

  return (
    <>
      <SectionTitle
        title={t('Claude Code')}
        count={rows.installed.length}
        help={t(
          'Plugins from Claude Code marketplaces. Choose which Claude logins, other providers and repositories get each one.',
        )}
      />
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
                {plugin.accounts && allAccounts.length > 1 && (
                  <span className="text-caption text-muted-foreground tabular-nums">
                    {t('{0} of {1} logins', { 0: plugin.accounts.length, 1: allAccounts.length })}
                  </span>
                )}
                <TrustBadge trust="community" origin={shownOrigin(plugin.origin, plugin.id)} />
              </span>
            }
          />
        ))}
        {offers.map((offer) => (
          <ExtensionItem
            key={offer.id}
            name={offer.name}
            subtitle={offer.description}
            badge={<TrustBadge trust="community" origin={shownOrigin(offer.origin, offer.id)} />}
            onOpen={() => startOffer(offer)}
            onAhead={() => reviews.ahead(claudeOfferAsk(offer))}
            action={
              <Button
                size="sm"
                variant="secondary"
                aria-label={t('Install {name}', { name: offer.name })}
                onClick={() => startOffer(offer)}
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
          mirrorPlugin={mirrorOf(openPlugin)}
          allClaudeAccounts={allAccounts}
          multiLogin={state.multiLogin === true}
          projects={projects}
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
          projects={projects}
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
