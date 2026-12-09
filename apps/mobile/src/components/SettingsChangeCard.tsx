import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Settings2, Undo2 } from '../icons'
import { SETTINGS_MENU } from '@ramu/shared/settingsMenu'
import { readableSettingValue, type SettingsChangeCard as Card } from '@ramu/shared/settingsChanges'
import { font, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { Button, Card as Surface, Divider, T } from './ui'
import { ResolvedBox, ResolvedPart, ResolvedRow } from './ResolvedRow'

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
      if (channel !== 'workspace:changed') return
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
      <T weight="500">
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
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              disabled={busy}
              onPress={() => void run('settings.changeCard.undo')}
            >
              <T size={font.caption} tone="accent">
                {say('Undo')}
              </T>
            </Pressable>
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
            <Pressable accessibilityRole="button" hitSlop={8} onPress={openSettings}>
              <T size={font.caption} tone="accent">
                {say('Open in Settings')}
              </T>
            </Pressable>
          ) : null}
        </ResolvedBox>
      </ResolvedRow>
    )

  return (
    <Surface style={{ marginVertical: space.s, padding: space.m, gap: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <Settings2 size={16} color={c.text} />
        <T weight="600" numberOfLines={1} style={{ flex: 1 }}>
          {heading}
        </T>
        <T size={font.caption} tone={card.state === 'applied' ? 'ok' : 'text2'}>
          {say(STATE_LABEL[card.state])}
        </T>
      </View>
      <T size={font.caption} tone="text2">
        {card.reason}
      </T>
      {changes}
      {problem ? (
        <T size={font.caption} tone="bad" accessibilityRole="alert">
          {problem}
        </T>
      ) : null}
      {card.state === 'waiting' ? (
        <View style={{ flexDirection: 'row', gap: space.s, flexWrap: 'wrap' }}>
          <Button
            title={say('Dismiss')}
            kind="ghost"
            disabled={busy}
            onPress={() => void run('settings.changeCard.dismiss')}
          />
          {openSettings ? (
            <Button title={say('Open in Settings')} kind="secondary" disabled={busy} onPress={openSettings} />
          ) : null}
          <Button
            title={say('Apply')}
            disabled={busy}
            style={{ flex: 1 }}
            onPress={() => void run('settings.changeCard.apply')}
          />
        </View>
      ) : card.state === 'applied' ? (
        <View style={{ flexDirection: 'row', gap: space.s, flexWrap: 'wrap' }}>
          {problem && openSettings ? (
            <Button title={say('Open in Settings')} kind="secondary" disabled={busy} onPress={openSettings} />
          ) : null}
          <Button
            title={say('Undo')}
            icon={Undo2}
            kind="secondary"
            disabled={busy}
            onPress={() => void run('settings.changeCard.undo')}
          />
        </View>
      ) : null}
    </Surface>
  )
}
