import { Spinner } from './Spinner'
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { translate } from '@ramu/shared/i18n'
import { connectorWaitsForKey, type InstalledConnector } from '@ramu/shared/builtInConnectors'
import type { WaitingTool } from '@ramu/shared/toolSync'
import { useStore } from '../runtime/store'
import { font, space } from '../theme'
import { EXTENSION_ROW_INSET, ExtensionIcon } from './ExtensionIcon'
import { RowLabel } from './SettingRows'
import { Card, Divider, Row, SectionLabel, T } from './ui'

/**
 * Settings → Connectors on the phone: the services built into Ramu (Jira, Linear, Google, Microsoft) the host is signed
 * in to, with what each still needs, and the servers and skills other hosts sent it to review, read-only: adding,
 * signing in, pasting a credential and removing stay on the host, which keeps the credentials.
 */
export function ConnectorSettings({ hostId }: { hostId: string }) {
  const store = useStore()
  const t = (text: string, values?: Record<string, string | number>) => translate(store.language, text, values)
  const online = store.isOnline(hostId)
  const [connectors, setConnectors] = useState<InstalledConnector[] | null>(null)
  const [waiting, setWaiting] = useState<WaitingTool[]>([])
  const [error, setError] = useState('')
  const runtime = useRef(store)
  runtime.current = store
  useEffect(() => {
    if (!online) return
    let active = true
    const read = () =>
      void runtime.current.invoke(hostId, 'connectors.list').then(
        (next) => active && setConnectors(next),
        (reason: unknown) => active && setError(reason instanceof Error ? reason.message : String(reason)),
      )
    const readWaiting = () =>
      void runtime.current.invoke(hostId, 'toolSync.status').then(
        (next) => active && setWaiting(next.waiting),
        () => {},
      )
    read()
    readWaiting()
    const unsubscribe = runtime.current.subscribe(hostId, (...[channel]) => {
      if (channel === 'connectors:changed') read()
      if (channel === 'toolSync:changed' || channel === 'mcp:changed') readWaiting()
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [hostId, online])
  return (
    <View>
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
                        : t('From {0} · review it in Skills on the host', { 0: entry.from })
                    }
                  />
                </Row>
              </View>
            ))}
          </Card>
        </>
      ) : null}
      <SectionLabel>{t('Services')}</SectionLabel>
      {error ? (
        <T tone="bad" style={{ paddingHorizontal: space.l }}>
          {error}
        </T>
      ) : null}
      <Card style={{ marginHorizontal: space.l }}>
        {connectors === null && online ? <Spinner style={{ padding: space.m }} /> : null}
        {connectors && !connectors.length ? (
          <Row style={{ paddingVertical: space.m }}>
            <RowLabel
              title={t('No services signed in yet')}
              help={t('Sign in to Jira, Linear, Google or Microsoft in Settings → Connectors and skills on the host.')}
            />
          </Row>
        ) : null}
        {connectors?.map((entry, index) => (
          <View key={entry.id}>
            {index ? <Divider inset={EXTENSION_ROW_INSET} /> : null}
            <Row style={{ paddingVertical: space.m }}>
              <ExtensionIcon name={entry.name} />
              <RowLabel
                title={entry.label}
                description={entry.description}
                help={[!entry.enabled ? t('Off') : null, connectorWaitsForKey(entry) ? t('Waiting for its key') : null]
                  .filter(Boolean)
                  .join(' · ')}
              />
            </Row>
          </View>
        ))}
      </Card>
      <T size={font.control} tone="text2" style={{ paddingHorizontal: space.l }}>
        {t('Services are signed in to on the host, which keeps the sign-in.')}
      </T>
    </View>
  )
}
