import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import {
  claudeCodeArgs,
  claudeCodeCommand,
  claudeCodeLine,
  type ClaudeCodeAction,
  type ClaudeCodePlugins,
} from '@ramu/shared/claudeCodePlugins'
import type { InstalledPlugin, PluginReview } from '@ramu/shared/plugins'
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
 * missing or signed out. Adding or installing runs the `claude plugin` command only after a tap on Run, with the
 * command shown first.
 */
export function ClaudeCodeRows({
  hostId,
  canAdminister,
  query,
}: {
  hostId: string
  canAdminister: boolean
  query: string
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
  const [review, setReview] = useState<PluginReview | null>(null)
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
  const installed = state.installed.filter((plugin) => matches(plugin.name, plugin.description))
  const offers = state.marketplaces.flatMap((market) =>
    market.plugins
      .filter((plugin) => !plugin.installed && matches(plugin.name, plugin.description, plugin.category))
      .map((plugin) => ({ ...plugin, marketplace: market.name })),
  )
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
    ...(state.addRamu && !text
      ? [
          <CatalogRow
            key="add-ramu"
            name="ramu"
            title={say('Ramu plugins for Claude Code')}
            description={state.addRamu.command}
            action={
              canAdminister ? (
                <RowAction
                  label={say('Add marketplace')}
                  onPress={() => ask({ kind: 'marketplace-add', source: state.addRamu!.source })}
                />
              ) : undefined
            }
          />,
        ]
      : []),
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
            key={review.id}
            hostId={hostId}
            review={review}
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
