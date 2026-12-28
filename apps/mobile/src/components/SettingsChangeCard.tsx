import { ActionError } from './Screen'
import { useState } from 'react'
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
import { useHostCard } from '../runtime/useHostCard'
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
  const { invoke } = store
  const router = useRouter()
  const { c } = useTheme()
  const { card, setCard, failed } = useHostCard<Card>(computerId, cardId, () =>
    invoke(computerId, 'settings.changeCard.get', cardId),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (card === undefined && !failed) return null
  if (!card) {
    const missing = card === null ? say('This settings card is gone.') : say('Couldn’t load')
    return <TranscriptRow label={missing} icon={<Settings2 size={14} color={c.text2} />} title={missing} />
  }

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
          {row.repository ?? say(SETTINGS_MENU.find((entry) => entry.id === row.section)?.label ?? row.section)}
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
