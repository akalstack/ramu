import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { askedText, changedText, type AskedChange } from '@ramu/shared/awayChanges'
import { displayName } from '@ramu/shared/browseCatalog'
import { applyAsked } from '@ramu/shared/customizeActions'
import type { CustomizeKind } from '@ramu/shared/customizeList'
import { useSay } from '../i18n'
import { messageOf } from '../runtime/customize'
import { useCallOf } from '../runtime/hostSetups'
import { saysChanged } from '../runtime/hostSubscription'
import { useStore } from '../runtime/store'
import { space } from '../theme'
import { ActionError } from './Screen'
import { Hint, RowLabel } from './SettingRows'
import { Button, Card, Divider, SectionLabel } from './ui'

/**
 * Changes asked from another host while this one was away, as on the desktop: each is made only when someone agrees,
 * and one whose item changed here in the meantime shows both versions.
 */
export function AskedChanges({ hostId, kind, locked }: { hostId: string; kind: CustomizeKind; locked: boolean }) {
  const say = useSay()
  const store = useStore()
  const online = store.isOnline(hostId)
  const callOf = useCallOf()
  const latest = useRef(store)
  useEffect(() => {
    latest.current = store
  }, [store])
  const [all, setAll] = useState<AskedChange[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState<{ id: string; text: string } | null>(null)
  const read = useCallback(
    () =>
      latest.current.invoke(hostId, 'toolSync.status').then(
        (status) => setAll(status.asked ?? []),
        () => {},
      ),
    [hostId],
  )
  useEffect(() => {
    if (!online) return
    void read()
    return latest.current.subscribe(hostId, (...[channel]) => {
      if (saysChanged(channel, 'toolSync:changed', 'mcp:changed', 'memory:changed')) void read()
    })
  }, [hostId, online, read])
  const asked = online ? all.filter((change) => change.kind === kind) : []
  if (!asked.length) return null
  const answer = (change: AskedChange, agreed: boolean) => {
    setBusy(change.id)
    setFailed(null)
    const call = callOf(hostId)
    void (agreed ? applyAsked(call, change) : call('toolSync.answered', change.id))
      .catch((reason: unknown) => setFailed({ id: change.id, text: messageOf(reason) }))
      .then(read)
      .then(() => setBusy(null))
  }
  return (
    <View>
      <SectionLabel>{say('Asked while this host was away')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        {asked.map((change, index) => {
          const { text, action } = askedText(change, say)
          return (
            <View key={change.id}>
              {index ? <Divider inset={space.l} /> : null}
              <View style={{ padding: space.l, gap: space.m }}>
                <RowLabel
                  title={change.title ?? displayName(change.name)}
                  help={[text, changedText(change, say)].filter(Boolean).join('\n')}
                />
                {failed?.id === change.id ? <ActionError>{failed.text}</ActionError> : null}
                {locked ? null : (
                  <View style={{ flexDirection: 'row', gap: space.s }}>
                    <Button
                      size="sm"
                      title={action}
                      busy={busy === change.id}
                      disabled={busy !== null}
                      onPress={() => answer(change, true)}
                    />
                    <Button
                      size="sm"
                      kind="ghost"
                      title={say('Keep as it is')}
                      disabled={busy !== null}
                      onPress={() => answer(change, false)}
                    />
                  </View>
                )}
              </View>
            </View>
          )
        })}
      </Card>
      <Hint>{say('Nothing changes here until you choose.')}</Hint>
    </View>
  )
}
