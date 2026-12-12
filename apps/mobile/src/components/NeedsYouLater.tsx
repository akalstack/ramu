import { useState } from 'react'
import { View } from 'react-native'
import { ruleText, type QuietSnapshot } from '@ramu/shared/goneQuiet'
import { laterUntil, laterUntilText, type LaterChoice, type LaterEntry } from '@ramu/shared/needsYouLater'
import { Clock } from '../icons'
import { useSay } from '../i18n'
import { useBackgroundWork } from '../runtime/backgroundWork'
import type { LaterHandle } from '../runtime/needsYouItems'
import { useStore } from '../runtime/store'
import { showError, showToast } from '../runtime/toast'
import { font, useTheme } from '../theme'
import { Section } from './NeedsYouParts'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, Divider, Row, T, tap, ROW_DIVIDER } from './ui'

const DAY = 86_400_000
/** How many days Pick a date offers, from the day after tomorrow. */
const PICK_DAYS = 14

/**
 * **Later** in an item's sheet: until tomorrow, until it changes, or until a day picked from the next two weeks. The
 * item leaves Waiting on every device and comes back on its own. When putting the same kind of thing away again teaches
 * a rule, a toast says so with Undo.
 */
export function LaterChoices({ handle, title, acted }: { handle: LaterHandle; title: string; acted: () => void }) {
  const say = useSay()
  const store = useStore()
  const auto = useBackgroundWork()
  const [picking, setPicking] = useState(false)
  const pc = store.computers.find((computer) => computer.id === handle.host)
  if (pc?.access === 'viewer') return null
  const disabled = !store.isOnline(handle.host)
  const put = (choice: LaterChoice) => {
    tap()
    acted()
    const now = Date.now()
    void auto
      .putLater(handle.host, {
        key: handle.key,
        title: title.slice(0, 300),
        until: laterUntil(choice, now),
        fingerprint: handle.fingerprint,
        ...(handle.target ? { target: handle.target } : {}),
      })
      .then((rule) => {
        if (!rule) return
        const line = ruleText(rule)
        showToast(say('Learned: {0}', { 0: say(line.text, line.values) }), {
          label: say('Undo'),
          run: () => void auto.forgetRule(handle.host, rule.id).catch(showError),
        })
      })
      .catch(showError)
  }
  if (picking) {
    const start = Date.now() + 2 * DAY
    const days = Array.from({ length: PICK_DAYS }, (_, index) => start + index * DAY)
    return (
      <SheetGroup title={say('Until a date')}>
        {days.map((at) => (
          <SheetOption
            key={at}
            title={new Date(at).toLocaleDateString(store.language === 'id' ? 'id-ID' : 'en-US', {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
            })}
            disabled={disabled}
            onPress={() => put({ kind: 'date', at })}
          />
        ))}
      </SheetGroup>
    )
  }
  return (
    <SheetGroup title={say('Later')}>
      <SheetOption
        icon={Clock}
        title={say('Until tomorrow')}
        disabled={disabled}
        onPress={() => put({ kind: 'tomorrow' })}
      />
      <SheetOption title={say('Until it changes')} disabled={disabled} onPress={() => put({ kind: 'change' })} />
      <SheetOption title={say('Until a date…')} disabled={disabled} onPress={() => setPicking(true)} />
    </SheetGroup>
  )
}

/** Later's tab: what every reachable host keeps in Later, soonest back first, each with **Bring back**. */
export function LaterList({
  hosts,
  hostName,
}: {
  hosts: { computerId: string; snapshot: QuietSnapshot }[]
  hostName: (computerId: string) => string | undefined
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const auto = useBackgroundWork()
  const [busy, setBusy] = useState(false)
  const now = Date.now()
  const entries = hosts
    .flatMap(({ computerId, snapshot }) =>
      (snapshot.later ?? []).map((entry): { computerId: string; entry: LaterEntry } => ({ computerId, entry })),
    )
    .sort((a, b) => (a.entry.until ?? Infinity) - (b.entry.until ?? Infinity) || b.entry.createdAt - a.entry.createdAt)
  if (!entries.length) return null
  const until = (entry: LaterEntry) => {
    const text = laterUntilText(entry, now)
    return text.date === undefined
      ? say(text.text)
      : say(text.text, {
          0: new Date(text.date).toLocaleDateString(store.language === 'id' ? 'id-ID' : 'en-US', {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
          }),
        })
  }
  return (
    <Section title={say('Later')} count={entries.length}>
      <View>
        {entries.map(({ computerId, entry }, index) => {
          const viewer = store.computers.find((pc) => pc.id === computerId)?.access === 'viewer'
          return (
            <View key={`${computerId}:${entry.id}`}>
              {index ? <Divider {...ROW_DIVIDER} /> : null}
              <Row disabled style={{ paddingVertical: 11 }}>
                <Clock size={16} color={c.text2} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T size={font.cardTitle} weight="500" numberOfLines={1}>
                    {entry.title || say('(no subject)')}
                  </T>
                  <T size={font.caption} tone="text2" numberOfLines={1}>
                    {[until(entry), hostName(computerId)].filter(Boolean).join(' · ')}
                  </T>
                </View>
                {viewer ? null : (
                  <Button
                    kind="secondary"
                    title={say('Bring back')}
                    disabled={busy || !store.isOnline(computerId)}
                    onPress={() => {
                      setBusy(true)
                      void auto
                        .bringBack(computerId, entry.id)
                        .catch(showError)
                        .finally(() => setBusy(false))
                    }}
                  />
                )}
              </Row>
            </View>
          )
        })}
      </View>
    </Section>
  )
}
