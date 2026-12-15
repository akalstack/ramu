import { ActionError } from './Screen'
import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { Check, Lightbulb } from '../icons'
import { reasonCopy, type ToolSuggestionView } from '@ramu/shared/toolSuggestions'
import { font, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { Button, Card, T } from './ui'
import { ResolvedBox, ResolvedPart, ResolvedRow } from './ResolvedRow'
import { ADMINISTER_REFUSAL } from '@ramu/shared/devicePermissions'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
/** Channels after which the card may read differently: its own change, or a tool turned on on the host. */
const CHANGES = new Set(['workspace:changed', 'mcp:changed'])

/**
 * A tool Ramu suggests from what this thread did, as on the desktop: what it does and why. Turning it on stays on the
 * computer running the host, as installing does in Customize; Not now hides it for the project from here too.
 */
export function ToolSuggestionCard({ computerId, cardId }: { computerId: string; cardId: string }) {
  const say = useSay()
  const store = useStore()
  // Stable across store changes, so the card reads once rather than on every streamed update.
  const { invoke, subscribe } = store
  const { c } = useTheme()
  const [view, setView] = useState<ToolSuggestionView | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const read = useCallback(
    () =>
      invoke(computerId, 'toolSuggestions.get', cardId)
        .then(setView)
        .catch(() => setView(null)),
    [invoke, computerId, cardId],
  )
  const readRef = useRef(read)
  readRef.current = read
  useEffect(() => {
    void read()
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = subscribe(computerId, (...[channel]) => {
      if (!CHANGES.has(channel)) return
      clearTimeout(timer)
      timer = setTimeout(() => void readRef.current(), 400)
    })
    return () => {
      clearTimeout(timer)
      off()
    }
  }, [read, subscribe, computerId])

  if (!view) return null
  const { card, status, canTurnOn, canAnswer } = view
  const dismiss = async () => {
    setBusy(true)
    setError(null)
    try {
      setView(await invoke(computerId, 'toolSuggestions.dismiss', card.id))
    } catch (cause) {
      setError(message(cause))
    } finally {
      setBusy(false)
    }
  }
  const reason = reasonCopy(card.reason)
  const settled = status.state === 'on' || status.state === 'dismissed'
  // Turned on or hidden: one line like a tool row, opening to what the tool does and why, as on the desktop.
  if (settled && !error)
    return (
      <ResolvedRow
        icon={status.state === 'on' ? <Check size={14} color={c.ok} /> : <Lightbulb size={14} color={c.text2} />}
        label={`${status.state === 'on' ? say('On') : say('Hidden for this project')} · ${say('Suggested tool')}: ${card.title}`}
      >
        <ResolvedBox>
          {card.description ? (
            <ResolvedPart label={card.title}>
              <T size={font.caption} tone="text2">
                {card.description}
              </T>
            </ResolvedPart>
          ) : null}
          <ResolvedPart label={say('Why')}>
            <T size={font.caption} tone="text2">
              {say(reason.text, reason.values)}
            </T>
          </ResolvedPart>
        </ResolvedBox>
      </ResolvedRow>
    )
  return (
    <Card style={{ marginVertical: space.s, padding: space.m, gap: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <Lightbulb size={16} color={c.text} />
        <T size={font.cardTitle} weight="600" numberOfLines={1} style={{ flex: 1 }}>
          {card.title}
        </T>
        {status.state === 'on' ? <Check size={13} color={c.ok} /> : null}
        <T size={font.caption} tone={status.state === 'on' ? 'ok' : 'text2'}>
          {status.state === 'on'
            ? say('On')
            : status.state === 'dismissed'
              ? say('Hidden for this project')
              : say('Suggested tool')}
        </T>
      </View>
      {card.description ? <T>{card.description}</T> : null}
      <T size={font.caption} tone="text2">
        {say(reason.text, reason.values)}
      </T>
      {error ? <ActionError size={font.caption}>{error}</ActionError> : null}
      {card.tool.kind === 'plugin' && !settled ? (
        <T size={font.caption} tone="text2">
          {say('Review its permissions in Customize → Browse on the desktop.')}
        </T>
      ) : null}
      {canTurnOn && status.state === 'sign-in' ? (
        <T size={font.caption} tone="text2">
          {say('Sign in to {0} to finish turning it on.', { 0: card.title })}
        </T>
      ) : null}
      {canTurnOn && !settled && card.tool.kind !== 'plugin' ? (
        <T size={font.caption} tone="text2">
          {say('Turn it on from Ramu on the desktop.')}
        </T>
      ) : null}
      {canAnswer && !settled && !canTurnOn ? (
        <T size={font.caption} tone="text2">
          {say(ADMINISTER_REFUSAL)}
        </T>
      ) : null}
      {canAnswer && status.state === 'open' ? (
        <View style={{ flexDirection: 'row', gap: space.s, flexWrap: 'wrap' }}>
          <Button size="sm" title={say('Not now')} kind="ghost" disabled={busy} onPress={() => void dismiss()} />
        </View>
      ) : null}
    </Card>
  )
}
