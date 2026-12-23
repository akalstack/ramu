import { ActionError } from './Screen'
import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { Settings2 } from '../icons'
import { SETTINGS_MENU } from '@ramu/shared/settingsMenu'
import { readableSettingValue, type SettingsChangeCard as Card } from '@ramu/shared/settingsChanges'
import { font, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { T } from './ui'
import { RowAction, RowActions, RowText, TranscriptRow } from './TranscriptRow'
import { saysChanged } from '../runtime/hostSubscription'
import { hostSettingsLink } from '../runtime/hostSettingsLink'

const STATE_LABEL = {
  waiting: 'Waiting for you',
  applied: 'Applied',
  dismissed: 'Dismissed',
  undone: 'Undone',
} as const

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * Settings an agent asked to change, to apply, open in Settings, dismiss or undo from the phone. Applying needs this
 * phone's Change settings permission on the host, which the host checks.
 */
export function SettingsChangeCard({ computerId, cardId }: { computerId: string; cardId: string }) {
  const say = useSay()
  const store = useStore()
  // Stable across store changes, so the card reads once rather than on every streamed update.
  const { invoke, subscribe } = store
  const router = useRouter()
  const { c } = useTheme()
  const [card, setCard] = useState<Card | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const read = useCallback(
    () =>
      invoke(computerId, 'settings.changeCard.get', cardId)
        .then(setCard)
        .catch(() => setCard(null)),
    [invoke, computerId, cardId],
  )
  const readRef = useRef(read)
  readRef.current = read
  useEffect(() => {
    void read()
    // The card changes as it is applied on this phone or elsewhere; the host announces it with the thread lists.
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = subscribe(computerId, (...[channel]) => {
      if (!saysChanged(channel, 'workspace:changed')) return
      clearTimeout(timer)
      timer = setTimeout(() => void readRef.current(), 400)
    })
    return () => {
      clearTimeout(timer)
      off()
    }
  }, [read, subscribe, computerId])

  if (card === undefined) return null
  if (card === null)
    return (
      <TranscriptRow
        label={say('This settings card is gone.')}
        icon={<Settings2 size={14} color={c.text2} />}
        title={say('This settings card is gone.')}
      />
    )

  const run = async (
    method: 'settings.changeCard.apply' | 'settings.changeCard.undo' | 'settings.changeCard.dismiss',
  ) => {
    setBusy(true)
    setError(null)
    try {
      setCard(await invoke(computerId, method, card.id))
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const first = card.rows[0]
  const page = first && SETTINGS_MENU.find((entry) => entry.id === first.section)
  const openSettings =
    first && page?.phone
      ? () => router.push(hostSettingsLink(store, computerId, first.section, first.title))
      : undefined
  const problem = error ?? card.error
  const heading =
    card.rows.length === 1 ? say('Change a setting') : say('Change {0} settings', { '0': card.rows.length })
  const changes = card.rows.map((row) => (
    <View key={row.path} style={{ gap: 2 }}>
      <T size={font.cardTitle} weight="500">
        {say(row.title)}
        <T size={font.caption} tone="text2">
          {' · '}
          {say(SETTINGS_MENU.find((entry) => entry.id === row.section)?.label ?? row.section)}
        </T>
      </T>
      <T size={font.caption} tone="text2">
        {readableSettingValue(row.before, (text) => say(text))} → {readableSettingValue(row.value, (text) => say(text))}
      </T>
    </View>
  ))

  const waiting = card.state === 'waiting'
  const title = `${heading}: ${card.rows.map((row) => say(row.title)).join(', ')}`
  return (
    <TranscriptRow
      label={`${say(STATE_LABEL[card.state])} · ${title}`}
      {...(waiting ? { glyph: 'needs-you' as const } : { icon: <Settings2 size={14} color={c.text2} /> })}
      state={{
        text: say(STATE_LABEL[card.state]),
        tone: waiting ? 'warn' : card.state === 'applied' ? 'good' : 'muted',
      }}
      title={title}
      titleLines={waiting ? 2 : 1}
      ongoing={waiting}
      asks={waiting}
      memoryKey={`settings-change:${card.id}`}
      actions={
        card.state === 'applied' ? (
          <RowAction label={say('Undo')} busy={busy} onPress={() => void run('settings.changeCard.undo')} />
        ) : null
      }
      // What Apply would change is read before it is pressed.
      below={
        waiting || problem ? (
          <View style={{ gap: space.s }}>
            {waiting ? changes : null}
            {problem ? <ActionError size={font.caption}>{problem}</ActionError> : null}
            {waiting ? (
              <RowActions>
                <RowAction label={say('Dismiss')} busy={busy} onPress={() => void run('settings.changeCard.dismiss')} />
                <RowAction
                  label={say('Apply')}
                  primary
                  busy={busy}
                  onPress={() => void run('settings.changeCard.apply')}
                />
              </RowActions>
            ) : null}
          </View>
        ) : undefined
      }
    >
      <RowText>{card.reason}</RowText>
      {waiting ? null : changes}
      {openSettings ? (
        <RowActions>
          <RowAction label={say('Open in Settings')} onPress={openSettings} />
        </RowActions>
      ) : null}
    </TranscriptRow>
  )
}
