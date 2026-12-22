import { ActionError } from './Screen'
import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { Settings2, Undo2 } from '../icons'
import { SETTINGS_MENU } from '@ramu/shared/settingsMenu'
import { readableSettingValue, type SettingsChangeCard as Card } from '@ramu/shared/settingsChanges'
import { font, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { Button, Divider, T } from './ui'
import { CardAction, CardActions, CardBody, CardHeader, TranscriptCard } from './TranscriptCard'
import { ResolvedBox, ResolvedPart, ResolvedRow } from './ResolvedRow'
import { saysChanged } from '../runtime/hostSubscription'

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
      <T size={font.caption} tone="text2" style={{ marginVertical: space.s }}>
        {say('This settings card is gone.')}
      </T>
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
      ? () => router.push({ pathname: '/settings/[section]', params: { section: first.section, target: first.title } })
      : undefined
  const problem = error ?? card.error
  const heading =
    card.rows.length === 1 ? say('Change a setting') : say('Change {0} settings', { '0': card.rows.length })
  const changes = card.rows.map((row) => (
    <View key={row.path} style={{ gap: 2 }}>
      <Divider />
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

  // Decided and nothing went wrong: one line like a tool row, opening to what changed and why, as on the desktop.
  if (card.state !== 'waiting' && !problem)
    return (
      <ResolvedRow
        icon={<Settings2 size={14} color={card.state === 'applied' ? c.ok : c.text2} />}
        label={`${say(STATE_LABEL[card.state])} · ${heading}: ${card.rows.map((row) => say(row.title)).join(', ')}`}
        action={
          card.state === 'applied' ? (
            <Button
              kind="link"
              size="sm"
              title={say('Undo')}
              disabled={busy}
              onPress={() => void run('settings.changeCard.undo')}
            />
          ) : null
        }
      >
        <ResolvedBox>
          <ResolvedPart label={say('Why')}>
            <T size={font.caption} tone="text2">
              {card.reason}
            </T>
          </ResolvedPart>
          <ResolvedPart label={say('Changes')}>{changes}</ResolvedPart>
          {openSettings ? (
            <Button kind="link" size="sm" title={say('Open in Settings')} onPress={openSettings} />
          ) : null}
        </ResolvedBox>
      </ResolvedRow>
    )

  return (
    <TranscriptCard label={say('Settings changes')}>
      <CardHeader
        icon={<Settings2 size={16} color={c.text2} />}
        title={heading}
        trailing={
          <T size={font.caption} tone={card.state === 'applied' ? 'ok' : card.state === 'waiting' ? 'need' : 'text2'}>
            {say(STATE_LABEL[card.state])}
          </T>
        }
      />
      <CardBody>
        <View style={{ paddingLeft: 16 + space.s, gap: space.s }}>
          <T size={font.caption} tone="text2">
            {card.reason}
          </T>
          {changes}
          {problem ? <ActionError size={font.caption}>{problem}</ActionError> : null}
        </View>
      </CardBody>
      {card.state === 'waiting' ? (
        <CardActions align="end">
          <CardAction label={say('Dismiss')} busy={busy} onPress={() => void run('settings.changeCard.dismiss')} />
          {openSettings ? <CardAction label={say('Open in Settings')} busy={busy} onPress={openSettings} /> : null}
          <CardAction label={say('Apply')} primary busy={busy} onPress={() => void run('settings.changeCard.apply')} />
        </CardActions>
      ) : card.state === 'applied' ? (
        <CardActions align="end">
          {problem && openSettings ? (
            <CardAction label={say('Open in Settings')} busy={busy} onPress={openSettings} />
          ) : null}
          <CardAction
            label={say('Undo')}
            icon={Undo2}
            primary
            busy={busy}
            onPress={() => void run('settings.changeCard.undo')}
          />
        </CardActions>
      ) : null}
    </TranscriptCard>
  )
}
