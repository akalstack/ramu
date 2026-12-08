import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { Hash, Undo2 } from '../icons'
import type { TopicChangeCard as Card } from '@ramu/shared/topicChanges'
import { font, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { Button, Card as Surface, Divider, T } from './ui'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** What an agent set on a topic in one call, with Undo from the phone. */
export function TopicChangeCard({ computerId, cardId }: { computerId: string; cardId: string }) {
  const say = useSay()
  const store = useStore()
  const { invoke, subscribe } = store
  const { c } = useTheme()
  const [card, setCard] = useState<Card | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const read = useCallback(
    () =>
      invoke(computerId, 'ramuChat.topicChangeCard', cardId)
        .then(setCard)
        .catch(() => setCard(null)),
    [invoke, computerId, cardId],
  )
  const readRef = useRef(read)
  readRef.current = read
  useEffect(() => {
    void read()
    // Undone on another device, the host announces it with the thread lists.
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
        {say('This topic card is gone.')}
      </T>
    )

  const undo = async () => {
    setBusy(true)
    setError(null)
    try {
      setCard(await invoke(computerId, 'ramuChat.topicChangeUndo', card.id))
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const problem = error ?? card.error

  return (
    <Surface style={{ marginVertical: space.s, padding: space.m, gap: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <Hash size={16} color={c.text} />
        <T weight="600" numberOfLines={1} style={{ flex: 1 }}>
          {say('Set up {0}', { '0': card.topic })}
        </T>
        <T size={font.caption} tone={card.state === 'applied' ? 'ok' : 'text2'}>
          {say(card.state === 'undone' ? 'Undone' : 'Applied')}
        </T>
      </View>
      {card.rows.map((row) => (
        <View key={row.field} style={{ gap: 2 }}>
          <Divider />
          <T weight="500">{say(row.label)}</T>
          <T size={font.caption} tone="text2">
            {row.before || say('None')} → {row.after || say('None')}
          </T>
        </View>
      ))}
      {problem ? (
        <T size={font.caption} tone="bad" accessibilityRole="alert">
          {problem}
        </T>
      ) : null}
      {card.state === 'applied' ? (
        <View style={{ flexDirection: 'row' }}>
          <Button title={say('Undo')} icon={Undo2} kind="secondary" disabled={busy} onPress={() => void undo()} />
        </View>
      ) : null}
    </Surface>
  )
}
