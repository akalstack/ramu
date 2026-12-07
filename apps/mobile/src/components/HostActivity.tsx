import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { Activity } from '../icons'
import { useSay, useT } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, useTheme } from '../theme'
import { Section } from './NeedsYouParts'
import { Divider, ROW_INSET, Row, T, tap } from './ui'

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
        {items.map(({ computerId, computer, item }, index) => {
          const key = `${computerId}:${item.id}`
          return (
            <View key={key}>
              {index ? <Divider inset={ROW_INSET} /> : null}
              <Row disabled style={{ paddingVertical: 11 }}>
                <Activity size={16} color={c.text2} />
                <View style={{ flex: 1 }}>
                  <T weight="500" numberOfLines={1}>
                    {say(item.label)}
                  </T>
                  <T size={font.caption} tone="text2" numberOfLines={1}>
                    {[multi ? computer : '', item.detail].filter(Boolean).join(' · ')}
                  </T>
                </View>
                {item.cancellable && store.isOnline(computerId) ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={say('Stop {0}', { 0: say(item.label) })}
                    disabled={stopping.has(key)}
                    hitSlop={8}
                    onPress={() => stop(computerId, item.id)}
                  >
                    <T size={font.caption} weight="600" tone="accent">
                      {stopping.has(key) ? say('Stopping…') : say('Stop')}
                    </T>
                  </Pressable>
                ) : null}
              </Row>
            </View>
          )
        })}
      </View>
    </Section>
  )
}
