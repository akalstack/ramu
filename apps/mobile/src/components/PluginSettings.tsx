import { Spinner } from './Spinner'
import { useEffect, useRef, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { translate } from '@ramu/shared/i18n'
import {
  PLUGIN_KIND_FILTERS,
  PLUGIN_TRUST_LABELS,
  pluginKinds,
  pluginRunsCode,
  pluginSourceAddress,
  pluginTrust,
  pluginWaitsForKey,
  type InstalledPlugin,
  type PluginKind,
} from '@ramu/shared/plugins'
import type { WaitingTool } from '@ramu/shared/toolSync'
import { useStore } from '../runtime/store'
import { font, space, useTheme } from '../theme'
import { EXTENSION_ROW_INSET, ExtensionIcon } from './ExtensionIcon'
import { RowLabel } from './SettingRows'
import { Card, Chip, Divider, Row, SectionLabel, T } from './ui'

/**
 * A host's installed plugins, or its built-in connectors, with what each still needs, and what other hosts sent it to
 * review, read-only: installing, signing in, pasting a credential and removing stay on the host, which keeps the
 * credentials. An agent's install card still reaches the phone like any approval.
 */
export function InstalledPackages({ hostId, builtIn }: { hostId: string; builtIn: boolean }) {
  const store = useStore()
  const { c } = useTheme()
  const t = (text: string, values?: Record<string, string | number>) => translate(store.language, text, values)
  const online = store.isOnline(hostId)
  const [packages, setPackages] = useState<InstalledPlugin[] | null>(null)
  const [waiting, setWaiting] = useState<WaitingTool[]>([])
  const [error, setError] = useState('')
  const [kind, setKind] = useState<PluginKind | ''>('')
  const runtime = useRef(store)
  runtime.current = store
  useEffect(() => {
    if (!online) return
    let active = true
    const read = () =>
      void runtime.current.invoke(hostId, 'plugins.list').then(
        (next) => active && setPackages(next.filter((entry) => (entry.source.kind === 'built-in') === builtIn)),
        (reason: unknown) => active && setError(reason instanceof Error ? reason.message : String(reason)),
      )
    const readWaiting = () =>
      void runtime.current.invoke(hostId, 'toolSync.status').then(
        // Servers another host sent wait on Connectors, where MCP servers are; plugins and skills wait on Plugins.
        (next) => active && setWaiting(next.waiting.filter((entry) => (entry.tool.kind === 'mcp') === builtIn)),
        () => {},
      )
    read()
    readWaiting()
    const unsubscribe = runtime.current.subscribe(hostId, (...[channel]) => {
      if (channel === 'plugins:changed') read()
      if (channel === 'plugins:changed' || channel === 'toolSync:changed' || channel === 'mcp:changed') readWaiting()
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [hostId, online, builtIn])
  const kinds = PLUGIN_KIND_FILTERS.map((filter) => ({
    ...filter,
    count: (packages ?? []).filter((entry) => pluginKinds(entry.contents).includes(filter.kind)).length,
  })).filter((filter) => filter.count > 0 || filter.kind === kind)
  const shown = packages?.filter((entry) => !kind || pluginKinds(entry.contents).includes(kind)) ?? null
  return (
    <View>
      {!builtIn && packages && kinds.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityLabel={t('Kind')}
          contentContainerStyle={{ gap: space.s, paddingHorizontal: space.l, paddingVertical: space.m }}
        >
          {[{ kind: '' as const, label: 'All', count: packages.length }, ...kinds].map((filter) => (
            <Chip
              key={filter.kind || 'all'}
              label={t(filter.label)}
              count={filter.count}
              selected={kind === filter.kind}
              onPress={() => setKind(filter.kind)}
            />
          ))}
        </ScrollView>
      ) : null}
      {waiting.length ? (
        <>
          <SectionLabel>{t('From your other hosts')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>
            {waiting.map((entry, index) => (
              <View key={entry.key}>
                {index ? <Divider inset={space.l} /> : null}
                <Row style={{ paddingVertical: space.m }}>
                  <RowLabel
                    title={entry.tool.name}
                    help={
                      entry.tool.kind === 'mcp'
                        ? t('From {0} · review it in Connectors on the host', { 0: entry.from })
                        : entry.tool.kind === 'skill'
                          ? t('From {0} · review it in Skills on the host', { 0: entry.from })
                          : t('From {0} · review it in Plugins on the host', { 0: entry.from })
                    }
                  />
                </Row>
              </View>
            ))}
          </Card>
        </>
      ) : null}
      <SectionLabel>{builtIn ? t('Services') : t('Installed plugins')}</SectionLabel>
      {error ? (
        <T tone="bad" style={{ paddingHorizontal: space.l }}>
          {error}
        </T>
      ) : null}
      <Card style={{ marginHorizontal: space.l }}>
        {packages === null && online ? <Spinner color={c.accent} style={{ padding: space.m }} /> : null}
        {packages && !packages.length ? (
          <Row style={{ paddingVertical: space.m }}>
            {builtIn ? (
              <RowLabel
                title={t('No services signed in yet')}
                help={t(
                  'Sign in to Jira, Linear, Google or Microsoft in Settings → Connectors and skills on the host.',
                )}
              />
            ) : (
              <RowLabel
                title={t('No plugins yet')}
                help={t('Install one in Settings → Connectors and skills → Plugins on the host.')}
              />
            )}
          </Row>
        ) : null}
        {shown?.map((entry, index) => {
          // What a plugin added, so its skills and servers can be found in Skills and Connectors.
          const added = [
            entry.skills.length ? t('Skills: {0}', { 0: entry.skills.map((skill) => skill.name).join(', ') }) : null,
            entry.mcpConnections.length
              ? t('MCP servers: {0}', { 0: entry.mcpConnections.map((server) => server.name).join(', ') })
              : null,
          ]
          return (
            <View key={entry.id}>
              {index ? <Divider inset={EXTENSION_ROW_INSET} /> : null}
              <Row style={{ paddingVertical: space.m }}>
                <ExtensionIcon computerId={hostId} name={entry.name} picture={entry.picture} />
                <RowLabel
                  title={entry.name}
                  description={entry.contents.description ?? ''}
                  help={[
                    !entry.enabled ? t('Off') : null,
                    builtIn
                      ? null
                      : t(
                          PLUGIN_TRUST_LABELS[
                            pluginTrust(entry.byRamu, entry.source.index, pluginSourceAddress(entry.source))
                          ],
                        ),
                    !builtIn && pluginRunsCode(entry.contents) ? t('Runs code') : null,
                    entry.source.kind === 'development' ? t('Development') : null,
                    pluginWaitsForKey(entry) ? t('Waiting for its key') : null,
                    entry.update ? t('Update available') : null,
                    ...(builtIn ? [] : added),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
              </Row>
            </View>
          )
        })}
      </Card>
      <T size={font.control} tone="text2" style={{ paddingHorizontal: space.l }}>
        {builtIn
          ? t('Services are signed in to on the host, which keeps the sign-in.')
          : t('Plugins are installed and their credentials pasted on the host, which keeps them.')}
      </T>
    </View>
  )
}

/** Settings → Plugins on the phone: the host's installed plugins and what each added. */
export function PluginSettings({ hostId }: { hostId: string }) {
  return <InstalledPackages hostId={hostId} builtIn={false} />
}
