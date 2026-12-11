import { useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { DELIVERY_TITLES, checksStage, deliveryLines, deliveryOutcome } from '@ramu/shared/chat/deliveryTimeline'
import type { DeliveryEntry } from '@ramu/shared/ship'
import type { DeliveryAction } from '@ramu/shared/ship'
import { Check, CircleX, GitMerge, RotateCcw, TriangleAlert, Wrench } from '../icons'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { useSay } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
import { ChecksSetup } from './ChecksSetup'
import { Spinner } from './Spinner'
import { Button, T } from './ui'

/**
 * A thread's delivery through its repository's line, as on the desktop: one card where it started, each finished step a
 * line and the step under way last, so the history still reads once it has landed or gone back to the thread.
 */
export function DeliveryCard({
  entries,
  computerId,
  taskId,
}: {
  entries: DeliveryEntry[]
  /** Where the thread runs, for Fix with agent and Retry on a failed delivery; without it the card only reads. */
  computerId?: string
  taskId?: string
}) {
  const { c } = useTheme()
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const outcome = deliveryOutcome(entries)
  const failed = outcome === 'returned' || outcome === 'failed' || outcome === 'blocked'
  const checks = checksStage(entries)
  const act = (action: DeliveryAction) => {
    if (!computerId || !taskId) return
    setBusy(true)
    void store
      .invoke(computerId, 'threads.deliveryAction', taskId, action)
      .catch((error: unknown) => showError(error as string))
      .finally(() => setBusy(false))
  }
  return (
    <View
      style={{
        gap: space.xs,
        marginVertical: space.s,
        paddingHorizontal: space.m,
        paddingVertical: space.s,
        borderRadius: radius.m,
        borderWidth: 0.5,
        borderColor: c.line,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <GitMerge size={14} color={failed ? c.bad : c.text2} />
        <T size={font.caption} weight="600" tone={failed ? 'bad' : 'text2'}>
          {say(DELIVERY_TITLES[outcome])}
        </T>
      </View>
      {deliveryLines(entries).map((line, index) => (
        <View key={index} style={{ gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            {line.state === 'live' ? (
              <Spinner size={13} color={c.text} />
            ) : line.state === 'failed' ? (
              <CircleX size={13} color={c.bad} />
            ) : line.state === 'warning' ? (
              <TriangleAlert size={13} color={c.need} />
            ) : (
              <Check size={13} color={c.text2} />
            )}
            <T
              size={font.caption}
              tone={
                line.state === 'failed'
                  ? 'bad'
                  : line.state === 'warning'
                    ? 'need'
                    : line.state === 'live'
                      ? 'text'
                      : 'text2'
              }
              style={{ flex: 1 }}
              numberOfLines={1}
            >
              {say(line.label, line.values)}
            </T>
          </View>
          {line.links?.length && computerId ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, marginLeft: 13 + space.s }}>
              {line.links.map((link) => (
                <T
                  key={link.taskId}
                  size={font.caption}
                  tone="accent"
                  numberOfLines={1}
                  accessibilityRole="link"
                  accessibilityHint={say('Open thread')}
                  onPress={() =>
                    router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(computerId, link.taskId) } })
                  }
                >
                  {link.title}
                </T>
              ))}
            </View>
          ) : line.links?.length ? (
            <T size={font.caption} tone="text3" numberOfLines={3} style={{ marginLeft: 13 + space.s }}>
              {line.links.map((link) => link.title).join('\n')}
            </T>
          ) : null}
          {line.detail ? (
            <T size={font.caption} tone="text3" mono numberOfLines={12} style={{ marginLeft: 13 + space.s }} copyable>
              {line.detail
                .split('\n')
                .map((part) => say(part))
                .join('\n')}
            </T>
          ) : null}
        </View>
      ))}
      {computerId && taskId && checks ? (
        <ChecksSetup
          stage={checks}
          act={(action) =>
            store
              .invoke(computerId, 'threads.deliveryAction', taskId, action)
              .then(() => {})
              .catch((error: unknown) => showError(error as string))
          }
        />
      ) : null}
      {computerId && taskId && (outcome === 'failed' || outcome === 'blocked') ? (
        <View style={{ flexDirection: 'row', gap: space.s, marginTop: space.xs }}>
          <Button
            size="sm"
            icon={Wrench}
            title={say('Fix with agent')}
            busy={busy}
            onPress={() => act({ action: 'fix' })}
          />
          <Button
            size="sm"
            kind="secondary"
            icon={RotateCcw}
            title={say('Retry')}
            disabled={busy}
            onPress={() => act({ action: 'retry' })}
          />
        </View>
      ) : null}
    </View>
  )
}
