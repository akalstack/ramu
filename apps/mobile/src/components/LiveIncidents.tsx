import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { Rocket } from '../icons'
import { useSay } from '../i18n'
import { liveIncidentEntries, type LiveIncidentEntry } from '../runtime/liveCards'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space, useTheme } from '../theme'
import { Section } from './NeedsYouParts'
import { useOpenThread } from './paneContext'
import { Divider, ROW_INSET, Row, T, tap } from './ui'

/**
 * Live apps that stopped answering, as on the desktop: Open for the thread Ramu started about it, and Fix it, which asks
 * that thread to fix the app. The item goes once the address answers again.
 */
export function LiveIncidents({ host }: { host: string | null }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const openThread = useOpenThread()
  const [busy, setBusy] = useState<string | null>(null)
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set())
  const entries = liveIncidentEntries(store.notices, host)
  if (!entries.length) return null
  const multi = store.computers.length > 1
  const fix = ({ host: id, notice, projectId }: LiveIncidentEntry) => {
    if (!projectId) return
    const key = `${id}:${notice.id}`
    setBusy(key)
    void store
      .invoke(id, 'deploy.fixIncident', projectId)
      .then(() => setAsked((current) => new Set(current).add(key)))
      .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(null))
  }
  return (
    <Section title={say('Live apps down')} count={entries.length}>
      <View>
        {entries.map((entry, index) => {
          const { host: id, notice } = entry
          const key = `${id}:${notice.id}`
          const pc = store.computers.find((computer) => computer.id === id)
          const writable = !!entry.projectId && pc?.access !== 'viewer' && store.isOnline(id)
          const open = () => {
            tap()
            openThread(store.resolveChat(id, notice.taskId))
          }
          return (
            <View key={key}>
              {index ? <Divider inset={ROW_INSET} /> : null}
              <Row onPress={open} style={{ paddingVertical: 11 }}>
                <Rocket size={16} color={c.bad} />
                <View style={{ flex: 1 }}>
                  <T weight="500" numberOfLines={2}>
                    {notice.title}
                  </T>
                  <T size={font.caption} tone="text2" numberOfLines={1}>
                    {[notice.body, multi ? pc?.name : ''].filter(Boolean).join(' · ')}
                  </T>
                </View>
              </Row>
              {/* Siblings of the row, not inside it, so each is its own touch target. */}
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'flex-end',
                  gap: space.l,
                  paddingHorizontal: space.l,
                  paddingBottom: space.m,
                }}
              >
                <Action label={say('Open')} disabled={false} onPress={open} />
                {entry.projectId ? (
                  <Action
                    label={asked.has(key) ? say('Asked to fix it') : say('Fix it')}
                    disabled={!writable || busy !== null || asked.has(key)}
                    onPress={() => fix(entry)}
                  />
                ) : null}
              </View>
            </View>
          )
        })}
      </View>
    </Section>
  )
}

function Action({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={8}
      onPress={() => {
        tap()
        onPress()
      }}
      style={{ minHeight: 32, justifyContent: 'center', opacity: disabled ? 0.5 : 1 }}
    >
      <T size={font.control} weight="600" tone="accent">
        {label}
      </T>
    </Pressable>
  )
}
