import { useState } from 'react'
import {
  claudeCodeLine,
  claudeCodeRows,
  type ClaudeCodeInstalledPlugin,
  type ClaudeCodePlugins,
} from '@ramu/shared/claudeCodePlugins'
import type { InstalledPlugin } from '@ramu/shared/plugins'
import { shownOrigin } from '@ramu/shared/pluginOrigin'
import { claudeCodePluginRemoval, type PluginRemoval } from '@ramu/shared/pluginRemoval'
import { claudeOfferAsk, type PluginReviews, type ReviewAsk } from '@ramu/shared/pluginReviews'
import type { Project } from '@ramu/shared/types'
import { displayName } from '@ramu/shared/browseCatalog'
import { useSay } from '../i18n'
import { CatalogRow, Rows } from './PluginBrowse'
import { ClaudeCodeDetailBody } from './ClaudeCodeDetail'
import { PluginRemoveBody, PluginRowMenu, removalTitle } from './PluginRemoveSheet'
import { PluginReviewBody } from './PluginSheets'
import { RowAction, SectionLabel, Sheet } from './ui'

/**
 * Browse's Claude Code group on the phone: both installed plugins and marketplace offers use the same review and
 * detail sheets as Ramu's plugins.
 */
export function ClaudeCodeRows({
  hostId,
  state,
  copies,
  canAdminister,
  query,
  ramu,
  projects = [],
  reviews,
  onRemoved,
  load,
}: {
  hostId: string
  state: ClaudeCodePlugins
  /** Ramu's own plugins, among them what the other providers got from Claude Code's. */
  copies: readonly InstalledPlugin[]
  canAdminister: boolean
  query: string
  ramu: readonly string[] | null
  projects?: readonly Project[]
  reviews: PluginReviews
  onRemoved: (removal: PluginRemoval) => void
  load: () => void
}) {
  const say = useSay()
  const [openId, setOpenId] = useState<string | null>(null)
  const [review, setReview] = useState<ReviewAsk | null>(null)
  const [menu, setMenu] = useState<{ id: string; removal: PluginRemoval } | null>(null)
  const [removing, setRemoving] = useState<PluginRemoval | null>(null)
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
    plugin.mirror ? (copies.find((entry) => entry.id === plugin.mirror!.id) ?? null) : null
  const startOffer = (offer: (typeof offers)[number]) => setReview(claudeOfferAsk(offer))

  /** What removing a plugin takes out; null where this device or its host cannot remove one. */
  const removalOf = (plugin: ClaudeCodeInstalledPlugin) =>
    canAdminister
      ? claudeCodePluginRemoval(plugin, copies.find((copy) => copy.claudeCodeId === plugin.id) ?? null)
      : null
  const menuOf = (plugin: ClaudeCodeInstalledPlugin) => {
    const removal = removalOf(plugin)
    return removal ? () => setMenu({ id: plugin.id, removal }) : undefined
  }
  const openRemoval = openPlugin && removalOf(openPlugin)
  const shut = () => {
    if (removing) setRemoving(null)
    else if (review) setReview(null)
    else {
      setMenu(null)
      setOpenId(null)
    }
  }
  const rows = [
    ...installed.map((plugin) => (
      <CatalogRow
        key={plugin.id}
        name={plugin.name}
        title={displayName(plugin.name)}
        description={claudeCodeLine(plugin, say)}
        meta={
          plugin.accounts && allAccounts.length > 1
            ? say('{0} of {1} logins', { 0: plugin.accounts.length, 1: allAccounts.length })
            : undefined
        }
        trust="community"
        origin={shownOrigin(plugin.origin, plugin.id)}
        muted={plugin.enabled === false}
        onPress={() => setOpenId(plugin.id)}
        onMenu={menuOf(plugin)}
      />
    )),
    ...offers.map((offer) => (
      <CatalogRow
        key={offer.id}
        name={offer.name}
        title={displayName(offer.name)}
        description={offer.description}
        trust="community"
        origin={shownOrigin(offer.origin, offer.id)}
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
        open={!!removing || !!review || !!menu || !!openPlugin}
        onClose={shut}
        title={
          removing
            ? removalTitle(removing, say)
            : displayName(review?.name ?? menu?.removal.name ?? openPlugin?.name ?? '')
        }
      >
        {removing ? (
          <PluginRemoveBody
            hostId={hostId}
            removal={removing}
            onDone={() => {
              onRemoved(removing)
              setRemoving(null)
              setOpenId(null)
            }}
            onCancel={() => setRemoving(null)}
          />
        ) : menu ? (
          <PluginRowMenu
            onDetails={() => {
              setOpenId(menu.id)
              setMenu(null)
            }}
            onRemove={() => {
              setRemoving(menu.removal)
              setMenu(null)
            }}
          />
        ) : review ? (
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
            onRemove={openRemoval ? () => setRemoving(openRemoval) : undefined}
            onChanged={load}
          />
        ) : null}
      </Sheet>
    </>
  )
}
