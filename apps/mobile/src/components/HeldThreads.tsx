import { useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
import type { HeldThread } from '@ramu/shared/threadCleanup'
import { GitBranch } from '../icons'
import { useSay } from '../i18n'
import { heldDetail } from '../runtime/briefText'
import { useHeldThreads } from '../runtime/needsYouWaiting'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space, useTheme } from '../theme'
import { Section } from './NeedsYouParts'
import { useOpenThread } from './paneContext'
import { Divider, ROW_INSET, Row, T, tap } from './ui'

type Method = 'threads.keep' | 'threads.pushHeld' | 'threads.discardHeld'

/**
 * Threads past their cleanup time that cleanup left alone because their work is not committed and pushed, as on the
 * desktop: each with **Keep**, **Push** (when only the push is missing) and **Discard**, which asks first.
 */
export function HeldThreads({ host }: { host: string | null }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const openThread = useOpenThread()
  const { entries: all, reload } = useHeldThreads()
  const [busy, setBusy] = useState<string | null>(null)
  const entries = all.filter((entry) => !host || entry.host === host)
  if (!entries.length) return null
  const multi = store.computers.length > 1
  const act = (id: string, held: HeldThread, method: Method) => {
    setBusy(`${id}:${held.taskId}`)
    void store
      .invoke(id, method, held.taskId)
      .then(reload)
      .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(null))
  }
  const discard = (id: string, held: HeldThread) =>
    Alert.alert(
      say('Discard this thread and its changes?'),
      say('Deletes the thread, its worktree and the changes in it. This can’t be undone.'),
      [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Discard'), style: 'destructive', onPress: () => act(id, held, 'threads.discardHeld') },
      ],
    )
  return (
    <Section title={say('Held by cleanup')} count={entries.length}>
      <View>
        {entries.map(({ host: id, held }, index) => {
          const pc = store.computers.find((computer) => computer.id === id)
          const writable = pc?.access !== 'viewer' && store.isOnline(id)
          const disabled = busy !== null
          const open = () => {
            tap()
            openThread(store.resolveChat(id, held.taskId))
          }
          return (
            <View key={`${id}:${held.taskId}`}>
              {index ? <Divider inset={ROW_INSET} /> : null}
              <Row onPress={open} style={{ paddingVertical: 11 }}>
                <GitBranch size={16} color={c.need} />
                <View style={{ flex: 1 }}>
                  <T weight="500" numberOfLines={2}>
                    {held.title}
                  </T>
                  <T size={font.caption} tone="text2" numberOfLines={2}>
                    {[heldDetail(held, say), multi ? pc?.name : ''].filter(Boolean).join(' · ')}
                  </T>
                </View>
              </Row>
              {writable ? (
                // Siblings of the row, not inside it, so each is its own touch target.
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'flex-end',
                    gap: space.l,
                    paddingHorizontal: space.l,
                    paddingBottom: space.m,
                  }}
                >
                  <HeldAction
                    label={say('Keep')}
                    hint={say('Cleanup never touches this thread again')}
                    disabled={disabled}
                    onPress={() => act(id, held, 'threads.keep')}
                  />
                  {held.reason === 'unpushed' ? (
                    <HeldAction
                      label={say('Push')}
                      disabled={disabled}
                      onPress={() => act(id, held, 'threads.pushHeld')}
                    />
                  ) : null}
                  <HeldAction label={say('Discard')} disabled={disabled} onPress={() => discard(id, held)} />
                </View>
              ) : null}
            </View>
          )
        })}
      </View>
    </Section>
  )
}

function HeldAction({
  label,
  hint,
  disabled,
  onPress,
}: {
  label: string
  hint?: string
  disabled: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={hint}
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
