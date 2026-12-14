import { useState } from 'react'
import { View } from 'react-native'
import { Activity } from '../icons'
import { useSay, useT } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, useTheme } from '../theme'
import { Section } from './NeedsYouParts'
import { Button, Row, T, tap } from './ui'
import { ROW_HEIGHT, ROW_LINE_GAP } from '@ramu/shared/tokens'

/**
 * What each host runs for itself (learning, memory cleanup), beside Resources in Work, as on the desktop: work whose
 * owner can stop it safely offers **Stop**, and the host's list then drops it. `host` keeps one host's; null shows all.
 */
export function HostActivity({ host }: { host: string | null }) {
  const t = useT()
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const [stopping, setStopping] = useState<ReadonlySet<string>>(() => new Set())
  const multi = store.computers.length > 1
  const items = store.computers
    .filter((pc) => !host || pc.id === host)
    .flatMap((pc) => (store.activity[pc.id] ?? []).map((item) => ({ computerId: pc.id, computer: pc.name, item })))
  if (!items.length) return null
  const stop = (computerId: string, activityId: string) => {
    const key = `${computerId}:${activityId}`
    if (stopping.has(key)) return
    tap()
    setStopping((all) => new Set(all).add(key))
    void store
      .invoke(computerId, 'activity.cancel', activityId)
      .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error)))
      .finally(() =>
        setStopping((all) => {
          const next = new Set(all)
          next.delete(key)
          return next
        }),
      )
  }
  return (
    <Section title={t.onComputer} count={items.length}>
      <View>
        {items.map(({ computerId, computer, item }) => {
          const key = `${computerId}:${item.id}`
          return (
            <View key={key}>
              <Row disabled style={{ paddingVertical: 11, minHeight: ROW_HEIGHT.phone }}>
                <Activity size={16} color={c.text2} />
                <View style={{ flex: 1, gap: ROW_LINE_GAP }}>
                  <T size={font.cardTitle} weight="500" numberOfLines={1}>
                    {say(item.label)}
                  </T>
                  <T size={font.caption} tone="text2" numberOfLines={1}>
                    {[multi ? computer : '', item.detail].filter(Boolean).join(' · ')}
                  </T>
                </View>
                {item.cancellable && store.isOnline(computerId) ? (
                  <Button
                    kind="link"
                    size="sm"
                    title={stopping.has(key) ? say('Stopping…') : say('Stop')}
                    accessibilityLabel={say('Stop {0}', { 0: say(item.label) })}
                    busy={stopping.has(key)}
                    onPress={() => stop(computerId, item.id)}
                  />
                ) : null}
              </Row>
            </View>
          )
        })}
      </View>
    </Section>
  )
}
