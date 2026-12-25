import { ActionError } from './Screen'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Lightbulb } from '../icons'
import { reasonCopy, type ToolSuggestionView } from '@ramu/shared/toolSuggestions'
import { font, useTheme } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { RowAction, RowText, TranscriptRow } from './TranscriptRow'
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
  const next =
    settled || error
      ? ''
      : card.tool.kind === 'plugin'
        ? say('Review its permissions in Customize → Browse on the desktop.')
        : canTurnOn
          ? status.state === 'sign-in'
            ? say('Sign in to {0} to finish turning it on.', { 0: card.title })
            : say('Turn it on from Ramu on the desktop.')
          : canAnswer
            ? say(ADMINISTER_REFUSAL)
            : ''
  const waits = canAnswer && !settled
  const state =
    status.state === 'on'
      ? say('On')
      : status.state === 'dismissed'
        ? say('Hidden for this repository')
        : say('Suggested tool')
  return (
    <TranscriptRow
      label={`${state} · ${card.title}`}
      icon={<Lightbulb size={14} color={c.text2} />}
      // While it waits, its second line says what it is.
      state={waits ? undefined : { text: state, tone: status.state === 'on' ? 'good' : 'muted' }}
      asks={waits}
      meta={[say('Suggested tool')]}
      title={card.title}
      note={card.description}
      ongoing={!settled}
      memoryKey={`tool-suggestion:${card.id}`}
      actions={
        canAnswer && status.state === 'open' ? (
          <RowAction label={say('Not now')} busy={busy} onPress={() => void dismiss()} />
        ) : null
      }
      below={
        error ? <ActionError size={font.caption}>{error}</ActionError> : next ? <RowText>{next}</RowText> : undefined
      }
    >
      {card.description ? <RowText>{card.description}</RowText> : null}
      <RowText>{say(reason.text, reason.values)}</RowText>
    </TranscriptRow>
  )
}
