import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { routineReminder, snoozeUntil, type SnoozeChoice } from '@ramu/shared/reminders'
import { BellRing } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { reminderEntries, snoozeChoices, type ReminderEntry as Entry } from '../runtime/reminders'
import { font, space, useTheme } from '../theme'
import { Section } from './NeedsYouParts'
import { SheetGroup, SheetOption } from './SheetOptions'
import { useOpenThread } from './paneContext'
import { Divider, ROW_INSET, Row, Sheet, T, tap } from './ui'

/**
 * Reminders from every host's routines, each with Done, Snooze and Open, as on the desktop. Done moves the routine on to
 * its next time and Snooze brings the reminder back later; either way the reminder leaves every device.
 */
export function Reminders({ host }: { host: string | null }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const router = useRouter()
  const openThread = useOpenThread()
  const [busy, setBusy] = useState<string | null>(null)
  const [snoozing, setSnoozing] = useState<Entry | null>(null)
  const entries = reminderEntries(store.notices).filter((entry) => !host || entry.host === host)
  if (!entries.length) return null
  const multi = store.computers.length > 1
  const act = ({ host, notice }: Entry, work: (routineId: string) => Promise<unknown>) => {
    if (!routineReminder(notice)) return
    setBusy(`${host}:${notice.id}`)
    void work(notice.routineId)
      .then(() => store.dismissNotice(host, notice.id))
      .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(null))
  }
  const done = (entry: Entry) => act(entry, (routineId) => store.invoke(entry.host, 'routines.markDone', routineId))
  const snooze = (entry: Entry, choice: SnoozeChoice) =>
    act(entry, (routineId) => store.invoke(entry.host, 'routines.snooze', routineId, snoozeUntil(choice, Date.now())))
  const open = ({ host, notice }: Entry) => {
    tap()
    if (notice.taskId) openThread(store.resolveChat(host, notice.taskId))
    else if (notice.routineId)
      router.push({ pathname: '/routines/[id]', params: { id: notice.routineId, computer: host } })
  }
  return (
    <Section title={say('Reminders')} count={entries.length}>
      <View>
        {entries.map((entry, index) => {
          const { host, notice } = entry
          const pc = store.computers.find((computer) => computer.id === host)
          const actionable = routineReminder(notice) && pc?.access !== 'viewer' && store.isOnline(host) && busy === null
          return (
            <View key={`${host}:${notice.id}`}>
              {index ? <Divider inset={ROW_INSET} /> : null}
              <Row onPress={() => open(entry)} style={{ paddingVertical: 11 }}>
                <BellRing size={16} color={c.need} />
                <View style={{ flex: 1 }}>
                  <T weight="500" numberOfLines={2}>
                    {notice.title}
                  </T>
                  <T size={font.caption} tone="text2" numberOfLines={1}>
                    {[notice.body !== notice.title ? notice.body : '', multi ? pc?.name : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </T>
                </View>
              </Row>
              {routineReminder(notice) ? (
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
                  <ReminderAction label={say('Snooze')} disabled={!actionable} onPress={() => setSnoozing(entry)} />
                  <ReminderAction label={say('Done')} disabled={!actionable} onPress={() => done(entry)} />
                </View>
              ) : null}
            </View>
          )
        })}
      </View>
      <Sheet open={!!snoozing} onClose={() => setSnoozing(null)} title={say('Snooze')}>
        <SheetGroup>
          {snoozeChoices(say).map(({ choice, label }) => (
            <SheetOption
              key={choice}
              title={label}
              selected={false}
              onPress={() => {
                const entry = snoozing
                setSnoozing(null)
                if (entry) snooze(entry, choice)
              }}
            />
          ))}
        </SheetGroup>
      </Sheet>
    </Section>
  )
}

function ReminderAction({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) {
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
