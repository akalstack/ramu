import { useEffect, useState } from 'react'
import { contextLine, type ChatContextItem } from '@ramu/shared/chat/chatContext'
import { RepositoryGlyph } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import type { Chat, TranscriptItem } from '../runtime/types'
import { font, useTheme } from '../theme'
import { ActionError } from './Screen'
import { RowAction, RowActions, TranscriptRow } from './TranscriptRow'

/** Repositories that joined the project's Context because it works there, with Undo, or an offer to add them. */
export function ProjectContextRow({
  item,
  chat,
}: {
  item: Extract<TranscriptItem, { kind: 'project-context' }>
  chat: Chat
}) {
  const { c } = useTheme()
  const say = useSay()
  const { invoke, computers } = useStore()
  const [items, setItems] = useState<ChatContextItem[] | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const { computerId: host, taskId } = chat
  useEffect(() => {
    let current = true
    void invoke(host, 'chats.context', taskId).then(
      (list) => current && setItems(list),
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [invoke, host, taskId])
  const names = item.repositories.map(({ name }) => name).join(', ')
  const offer = !!item.suggested
  const words = offer
    ? say('This project’s threads worked in {0}. Add to Context to use it by default.', { 0: names })
    : say('Added {0} to this project’s Context', { 0: names })
  const { held } = contextLine(items ?? [], item.repositories)
  const viewer = computers.find((pc) => pc.id === host)?.access === 'viewer'
  const change = async () => {
    setError('')
    setSaving(true)
    // Read again: the list may have changed since this line was drawn.
    await invoke(host, 'chats.context', taskId)
      .then((list) => {
        const line = contextLine(list, item.repositories)
        return invoke(host, 'chats.setContext', taskId, offer ? line.with : line.without)
      })
      .then(setItems, (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
    setSaving(false)
  }
  return (
    <TranscriptRow
      label={words}
      icon={<RepositoryGlyph size={14} color={c.text2} />}
      title={words}
      titleLines={4}
      below={
        <>
          {items && !viewer && held !== offer ? (
            <RowActions>
              <RowAction
                label={offer ? say('Add to Context') : say('Undo')}
                busy={saving}
                onPress={() => void change()}
              />
            </RowActions>
          ) : null}
          {error ? <ActionError size={font.caption}>{error}</ActionError> : null}
        </>
      }
    />
  )
}
