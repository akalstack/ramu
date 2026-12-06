import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { AgentEvent } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { MessagesSquare } from '@/icons'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { ipcQueryKeyOn } from '../dataQueries'
import { t, useLanguage } from '../i18n'
import { CONVERSATION_SEPARATOR_CLASS } from '../views/agent/styles'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { selectTopic } from './topics'
import { TopicNameDialog } from './TopicTabs'
import { topicTitleFrom } from './topicTitle'

/**
 * **Move to a topic** under a message in Ramu's main chat (Everything): the conversation from that message on moves to a
 * new topic, which opens, and the main chat keeps a line that links to it.
 */
export function MoveToTopicButton({
  taskId,
  sessionId,
  seq,
  text,
}: {
  taskId?: string
  sessionId?: string
  seq?: number
  text: string
}) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const queries = useQueryClient()
  const { canWrite } = useHostWriteAccess()
  const [open, setOpen] = useState(false)
  const chat = taskId ? ws.task(taskId) : undefined
  if (chat?.kind !== 'ramu-chat' || chat.topic || !sessionId || seq === undefined) return null
  return (
    <>
      <Button
        variant="ghost"
        size="icon-xs"
        className="text-muted-foreground hover:text-foreground"
        aria-label={t('Move to a topic')}
        title={t('Move the conversation from here to a new topic')}
        onClick={() => canWrite() && setOpen(true)}
      >
        <MessagesSquare size={14} />
      </Button>
      {open && (
        <TopicNameDialog
          title={t('Move to a topic')}
          confirmLabel={t('Move')}
          name={topicTitleFrom(text)}
          onSave={async (title) => {
            const topic = await host.invoke('ramuChat.topicFromMessage', sessionId, seq, title)
            await queries.invalidateQueries({ queryKey: ipcQueryKeyOn(host.id, 'ramuChat.topics') })
            selectTopic(host.id, topic.id)
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

/** The line the main chat keeps where its conversation moved to a topic, opening that topic. */
export function TopicMovedNote({ event }: { event: Extract<AgentEvent, { kind: 'topic-moved' }> }) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  return (
    <div className={CONVERSATION_SEPARATOR_CLASS}>
      <span className="min-w-0">{t('Moved to the topic “{0}”.', { 0: event.title })}</span>
      <Button
        variant="ghost"
        size="xs"
        onClick={() => {
          selectTopic(host.id, event.topicId)
          ws.showRamu()
        }}
      >
        {t('Open topic')}
      </Button>
    </div>
  )
}
