import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import {
  claudeCodeArgs,
  claudeCodeCommand,
  claudeCodeLine,
  claudeCodeRows,
  type ClaudeCodeAction,
  type ClaudeCodePlugins,
} from '@ramu/shared/claudeCodePlugins'
import type { InstalledPlugin } from '@ramu/shared/plugins'
import type { PluginReviews, ReviewAsk } from '@ramu/shared/pluginReviews'
import { displayName } from '@ramu/shared/browseCatalog'
import { useSay } from '../i18n'
import { messageOf } from '../runtime/customize'
import { saysChanged } from '../runtime/hostSubscription'
import { useStore } from '../runtime/store'
import { font, space } from '../theme'
import { CatalogRow, Rows } from './PluginBrowse'
import { ActionError } from './Screen'
import { ClaudeCodeDetailBody } from './ClaudeCodeDetail'
import { PluginReviewBody } from './PluginSheets'
import { Button, Card, Row, RowAction, SectionLabel, Sheet, T } from './ui'

/**
 * Browse's Claude Code group on the phone, as on the desktop: what Claude Code has on the host, hidden where it is
 * missing or signed out, or has nothing to list. Installing runs the `claude plugin` command only after a tap on Run,
 * with the command shown first.
 */
export function ClaudeCodeRows({
  hostId,
  canAdminister,
  query,
  ramu,
  reviews,
}: {
  hostId: string
  canAdminister: boolean
  query: string
  /** The names Ramu's own catalogue lists, null until it is read. */
  ramu: readonly string[] | null
  reviews: PluginReviews
}) {
  const say = useSay()
  const store = useStore()
  const runtime = useRef(store)
  runtime.current = store
  const [state, setState] = useState<ClaudeCodePlugins | null>(null)
  const [pending, setPending] = useState<ClaudeCodeAction | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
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
  const installed = listed.installed.filter((plugin) => matches(plugin.name, plugin.description))
  const offers = listed.offers.filter((plugin) => matches(plugin.name, plugin.description, plugin.category))
  const openPlugin = state.installed.find((plugin) => plugin.id === openId) ?? null
  const args = pending ? claudeCodeArgs(pending) : null
  const run = () => {
    if (!pending || busy) return
    setBusy(true)
    setError('')
    void runtime.current
      .invoke(hostId, 'claudePlugins.run', pending)
      .then(() => {
        setPending(null)
        load()
      })
      .catch((reason: unknown) => setError(messageOf(reason)))
      .finally(() => setBusy(false))
  }
  const ask = (action: ClaudeCodeAction) => {
    setError('')
    setPending(action)
  }
  const rows = [
    ...installed.map((plugin) => (
      <CatalogRow
        key={plugin.id}
        name={plugin.name}
        title={displayName(plugin.name)}
        description={claudeCodeLine(plugin, say)}
        meta={plugin.marketplace}
        muted={plugin.enabled === false}
        onPress={() => setOpenId(plugin.id)}
      />
    )),
    ...offers.map((plugin) => (
      <CatalogRow
        key={plugin.id}
        name={plugin.name}
        title={plugin.name}
        description={plugin.description}
        meta={plugin.marketplace}
        action={
          canAdminister ? (
            <RowAction label={say('Install')} onPress={() => ask({ kind: 'install', id: plugin.id })} />
          ) : undefined
        }
      />
    )),
  ]
  return (
    <>
      <SectionLabel>{say('Claude Code')}</SectionLabel>
      {error ? <ActionError style={{ paddingHorizontal: space.l, paddingTop: space.s }}>{error}</ActionError> : null}
      {args ? (
        <Card style={{ marginHorizontal: space.l, marginBottom: space.s }}>
          <Row style={{ paddingVertical: space.m, gap: space.s }}>
            <View style={{ flex: 1, gap: 3 }}>
              <T size={font.caption} tone="text2">
                {say('Runs on this host:')}
              </T>
              <T size={font.caption}>{claudeCodeCommand(args)}</T>
            </View>
            <Button kind="ghost" size="sm" title={say('Cancel')} disabled={busy} onPress={() => setPending(null)} />
            <Button size="sm" title={say('Run')} busy={busy} disabled={busy} onPress={run} />
          </Row>
        </Card>
      ) : null}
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
            onDone={(_plugin: InstalledPlugin) => {
              setReview(null)
              load()
            }}
          />
        ) : openPlugin ? (
          <ClaudeCodeDetailBody
            key={openPlugin.id}
            hostId={hostId}
            plugin={openPlugin}
            canAdminister={canAdminister}
            onReview={setReview}
            onChanged={load}
          />
        ) : null}
      </Sheet>
    </>
  )
}
