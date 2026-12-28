import { useEffect, useState } from 'react'
import { contextLine, type ChatContextItem } from '@ramu/shared/chat/chatContext'
import type { AgentEvent } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { RepositoryGlyph } from '@/icons'
import { notifyError } from '../../../chat/Notifications'
import { TranscriptRow } from '../../../chat/TranscriptRow'
import { t, useLanguage } from '../../../i18n'
import { errorText } from '../../../lib/errors'
import { useHost } from '../../../workspace/HostProvider'

/** Repositories that joined the project's Context because it works there, with Undo, or an offer to add them. */
export function ProjectContextRow({
  event,
  taskId,
  readOnly,
}: {
  event: Extract<AgentEvent, { kind: 'project-context' }>
  taskId: string
  readOnly: boolean
}) {
  useLanguage()
  const { invoke } = useHost()
  const [items, setItems] = useState<ChatContextItem[] | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    let current = true
    void invoke('chats.context', taskId).then(
      (list) => current && setItems(list),
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [invoke, taskId])
  const names = event.repositories.map(({ name }) => name).join(', ')
  const words = event.suggested
    ? t('This project’s threads worked in {0}. Add to Context to use it by default.', { 0: names })
    : t('Added {0} to this project’s Context', { 0: names })
  const { held } = contextLine(items ?? [], event.repositories)
  const offer = !!event.suggested
  const change = async () => {
    setSaving(true)
    try {
      // Read again: the list may have changed since this line was drawn.
      const line = contextLine(await invoke('chats.context', taskId), event.repositories)
      setItems(await invoke('chats.setContext', taskId, offer ? line.with : line.without))
    } catch (error) {
      notifyError(errorText(error))
    } finally {
      setSaving(false)
    }
  }
  return (
    <TranscriptRow
      label={words}
      role="status"
      icon={<RepositoryGlyph />}
      title={words}
      actions={
        items && !readOnly && held !== offer ? (
          <Button variant="ghost" size="xs" disabled={saving} onClick={() => void change()}>
            {offer ? t('Add to Context') : t('Undo')}
          </Button>
        ) : null
      }
    />
  )
}
