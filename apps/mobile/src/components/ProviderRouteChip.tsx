import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import { ArrowRight, Gauge } from '../icons'
import { repeat } from '@ramu/shared/repeat'
import type { NextMessageRoute } from '@ramu/shared/types'
import { providerName } from '@ramu/shared/providers/providers'
import { useStore } from '../runtime/store'
import type { LimitChoice } from '@ramu/shared/chat/startLimit'
import type { NoFallbackReason } from '@ramu/shared/providers/routing'
import { routeChip, type RouteChip } from '../runtime/providerRoute'
import type { Chat } from '../runtime/types'
import { font, space } from '../theme'
import { useSay } from '../i18n'
import { Chip, Sheet, T, tap } from './ui'
import { SheetGroup, SheetOption } from './SheetOptions'
import { showError } from '../runtime/toast'

/** How often the composer asks again while the thread is open; usage moves slowly. */
const REFRESH_MS = 60_000

/** The host's answer for where the next message goes, asked again when the model changes and every minute. */
// The host's last answer per thread, so a thread opened again draws the same chip at once.
const lastRoutes = new Map<string, NextMessageRoute>()

export function useNextRoute(chat: Chat | undefined): {
  chip: RouteChip
  /** Where the person can move a thread held at a usage limit in one press. */
  choice: LimitChoice | null
  /** Why no fallback takes over from that limit. */
  noFallback: NoFallbackReason | null
  reload: () => void
} {
  const store = useStore()
  const computerId = chat?.computerId ?? ''
  const sessionId = chat?.sessionId ?? null
  const online = !!chat && store.isOnline(computerId)
  const key = `${computerId}\n${sessionId}`
  const [route, setRoute] = useState<NextMessageRoute | null>(() => lastRoutes.get(key) ?? null)
  const provider = chat?.provider
  const model = chat?.model
  const accountId = chat?.settings?.accountId
  const reload = useCallback(() => {
    if (!sessionId || !online) return setRoute(null)
    return store.invoke(computerId, 'agent.nextRoute', sessionId).then(
      (next) => {
        lastRoutes.set(key, next)
        setRoute(next)
      },
      // A failed read keeps the answer already shown.
      () => {},
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `store` changes identity on every update; the call reads it fresh
  }, [computerId, sessionId, online])
  useEffect(() => {
    if (online) setRoute(lastRoutes.get(key) ?? null)
    void reload()
    return repeat(reload, REFRESH_MS)
  }, [reload, key, online, provider, model, accountId])
  return { chip: routeChip(route), choice: route?.choice ?? null, noFallback: route?.noFallback ?? null, reload }
}

/**
 * Above the message box when the next message would switch to the fallback, as on the desktop: tap to keep the
 * current provider for this message or this thread, or to use the fallback again.
 */
export function ProviderRouteChip({ chat, chip, onChange }: { chat: Chat; chip: RouteChip; onChange: () => void }) {
  const store = useStore()
  const say = useSay()
  const [open, setOpen] = useState(false)
  if (!chip || !chat.sessionId) return null
  const current = providerName(chat.provider)
  const viewer = store.computers.find((computer) => computer.id === chat.computerId)?.access === 'viewer'
  const keep = (scope: 'message' | 'chat' | null) => {
    setOpen(false)
    void store
      .invoke(chat.computerId, 'agent.holdProvider', chat.sessionId!, scope)
      .then(onChange)
      .catch((error) => showError(error, { again: true }))
  }
  return (
    <>
      <Chip
        small
        icon={chip.kind === 'switch' ? ArrowRight : Gauge}
        label={
          chip.kind === 'switch' ? `${providerName(chip.to)} · ${chip.reason}` : say('Keeping {0}', { 0: current })
        }
        maxLabelWidth={240}
        accessibilityLabel={
          chip.kind === 'switch'
            ? say('Sending with {0}: {1}', { 0: providerName(chip.to), 1: chip.reason })
            : say('Keeping {0}', { 0: current })
        }
        onPress={() => {
          tap()
          setOpen(true)
        }}
      />
      <Sheet open={open} onClose={() => setOpen(false)} title={say('Next message')}>
        <View style={{ paddingHorizontal: space.l, paddingBottom: space.s }}>
          <T size={font.control} tone="text2">
            {chip.kind === 'switch'
              ? say('Next message goes to {0} with the conversation handed over', { 0: providerName(chip.to) })
              : say('Keeping {0}', { 0: current })}
          </T>
        </View>
        <SheetGroup>
          {chip.kind === 'switch' ? (
            <>
              <SheetOption
                title={say('Keep {0} for this message', { 0: current })}
                disabled={viewer}
                onPress={() => keep('message')}
              />
              <SheetOption
                title={say('Keep {0} for this thread', { 0: current })}
                help={say('Until its limit resets')}
                disabled={viewer}
                onPress={() => keep('chat')}
              />
            </>
          ) : (
            <SheetOption
              title={say('Use the fallback ({0}) again', { 0: providerName(chip.fallback) })}
              disabled={viewer}
              onPress={() => keep(null)}
            />
          )}
        </SheetGroup>
      </Sheet>
    </>
  )
}
