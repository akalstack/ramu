import { useCallback, useEffect, useRef, useState } from 'react'
import { claudeCodeLine, claudeCodeRows, type ClaudeCodePlugins } from '@ramu/shared/claudeCodePlugins'
import type { InstalledPlugin } from '@ramu/shared/plugins'
import { claudeOfferAsk, type PluginReviews, type ReviewAsk } from '@ramu/shared/pluginReviews'
import type { Project } from '@ramu/shared/types'
import { displayName } from '@ramu/shared/browseCatalog'
import { useSay } from '../i18n'
import { saysChanged } from '../runtime/hostSubscription'
import { useStore } from '../runtime/store'
import { CatalogRow, Rows } from './PluginBrowse'
import { ClaudeCodeDetailBody } from './ClaudeCodeDetail'
import { PluginReviewBody } from './PluginSheets'
import { RowAction, SectionLabel, Sheet } from './ui'

/**
 * Browse's Claude Code group on the phone: both installed plugins and marketplace offers use the same review and
 * detail sheets as Ramu's plugins.
 */
export function ClaudeCodeRows({
  hostId,
  canAdminister,
  query,
  ramu,
  projects = [],
  installedPlugins = [],
  reviews,
}: {
  hostId: string
  canAdminister: boolean
  query: string
  ramu: readonly string[] | null
  projects?: readonly Project[]
  installedPlugins?: readonly InstalledPlugin[]
  reviews: PluginReviews
}) {
  const say = useSay()
  const store = useStore()
  const runtime = useRef(store)
  runtime.current = store
  const [state, setState] = useState<ClaudeCodePlugins | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [review, setReview] = useState<ReviewAsk | null>(null)
  const load = useCallback(() => {
    void runtime.current.invoke(hostId, 'claudePlugins.list').then(setState, () => setState(null))
  }, [hostId])
  useEffect(() => {
    load()
    return runtime.current.subscribe(hostId, (...[channel]) => {
      if (saysChanged(channel, 'connectors:changed')) load()
    })
  }, [hostId, load])
  if (!state?.available) return null
  const text = query.trim().toLowerCase()
  const matches = (...values: (string | null)[]) => !text || values.some((value) => value?.toLowerCase().includes(text))
  const listed = claudeCodeRows(state, ramu)
  if (!listed.installed.length && !listed.offers.length) return null
  const installed = listed.installed.filter((plugin) => matches(plugin.name, plugin.description, plugin.marketplace))
  const offers = listed.offers.filter((offer) =>
    matches(offer.name, offer.description, offer.category, offer.marketplace),
  )
  const openPlugin = state.installed.find((plugin) => plugin.id === openId) ?? null
  const allAccounts = state.accounts ?? [state.accountId]
  const mirrorOf = (plugin: (typeof state.installed)[number]) =>
    plugin.mirror ? (installedPlugins.find((entry) => entry.id === plugin.mirror!.id) ?? null) : null
  const startOffer = (offer: (typeof offers)[number]) => setReview(claudeOfferAsk(offer))

  const rows = [
    ...installed.map((plugin) => (
      <CatalogRow
        key={plugin.id}
        name={plugin.name}
        title={displayName(plugin.name)}
        description={claudeCodeLine(plugin, say)}
        meta={[
          plugin.marketplace,
          plugin.accounts && allAccounts.length > 1
            ? say('{0} of {1} logins', { 0: plugin.accounts.length, 1: allAccounts.length })
            : '',
        ]
          .filter(Boolean)
          .join(' · ')}
        muted={plugin.enabled === false}
        onPress={() => setOpenId(plugin.id)}
      />
    )),
    ...offers.map((offer) => (
      <CatalogRow
        key={offer.id}
        name={offer.name}
        title={displayName(offer.name)}
        description={offer.description}
        meta={offer.marketplace}
        onPress={canAdminister ? () => startOffer(offer) : undefined}
        onPressIn={canAdminister ? () => reviews.ahead(claudeOfferAsk(offer)) : undefined}
        action={
          canAdminister ? (
            <RowAction
              label={say('Install')}
              onPress={() => startOffer(offer)}
              onPressIn={() => reviews.ahead(claudeOfferAsk(offer))}
            />
          ) : undefined
        }
      />
    )),
  ]
  return (
    <>
      <SectionLabel>{say('Claude Code')}</SectionLabel>
      {rows.length ? <Rows>{rows}</Rows> : null}
      <Sheet
        open={!!review || !!openPlugin}
        onClose={() => (review ? setReview(null) : setOpenId(null))}
        title={displayName(review?.name ?? openPlugin?.name ?? '')}
      >
        {review ? (
          <PluginReviewBody
            key={review.key}
            hostId={hostId}
            ask={review}
            reviews={reviews}
            projects={projects}
            onDone={() => {
              setReview(null)
              load()
            }}
          />
        ) : openPlugin ? (
          <ClaudeCodeDetailBody
            key={openPlugin.id}
            hostId={hostId}
            plugin={openPlugin}
            mirrorPlugin={mirrorOf(openPlugin)}
            allClaudeAccounts={allAccounts}
            multiLogin={state.multiLogin === true}
            projects={projects}
            canAdminister={canAdminister}
            onReview={setReview}
            onChanged={load}
          />
        ) : null}
      </Sheet>
    </>
  )
}
