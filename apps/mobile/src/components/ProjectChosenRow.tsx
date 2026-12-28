import { useState } from 'react'
import { useRouter } from 'expo-router'
import { visibleMessage } from '@ramu/shared/chat/visibleMessage'
import { hasStartedThreads } from '@ramu/shared/workspace/startAcrossRepositories'
import { useSay } from '../i18n'
import { MessageCircle } from '../icons'
import { draftForNewThread } from '../runtime/newThreadDraft'
import { useStore } from '../runtime/store'
import type { Chat, TranscriptItem } from '../runtime/types'
import { font, useTheme } from '../theme'
import { ActionError } from './Screen'
import { RowAction, RowActions, TranscriptRow } from './TranscriptRow'

/**
 * Why New thread's Choose for me started a project, with the way back: until its first thread, the message returns to
 * New thread, which asks which one repository it is for.
 */
export function ProjectChosenRow({
  item,
  chat,
}: {
  item: Extract<TranscriptItem, { kind: 'project-chosen' }>
  chat: Chat
}) {
  const { c } = useTheme()
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const [error, setError] = useState('')
  const [leaving, setLeaving] = useState(false)
  const { computerId: host, taskId } = chat
  const names = item.repositories.map(({ name }) => name)
  const words = say('This needs {0} and {1}, so it started as a project', {
    0: names.slice(0, -1).join(', '),
    1: names.at(-1) ?? '',
  })
  const viewer = store.computers.find((pc) => pc.id === host)?.access === 'viewer'
  const led = hasStartedThreads(
    taskId,
    store.chats.filter((other) => other.computerId === host).map((other) => ({ ...other, id: other.taskId })),
  )
  const goOnInOne = async () => {
    setError('')
    setLeaving(true)
    try {
      const message = await store.invoke(host, 'chats.useOne', taskId)
      draftForNewThread(store, host, {
        typed: visibleMessage(message.text),
        whole: message.text,
        attachments: message.attachments,
        candidates: item.repositories.map(({ id }) => ({ projectId: id, reason: say('Needed for this request') })),
      })
      router.replace({ pathname: '/new', params: { computer: host } })
      await store.refresh(host, true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setLeaving(false)
    }
  }
  return (
    <TranscriptRow
      label={words}
      icon={<MessageCircle size={14} color={c.text2} />}
      title={words}
      titleLines={4}
      below={
        <>
          {viewer || led ? null : (
            <RowActions>
              <RowAction label={say('Use one repository instead')} busy={leaving} onPress={() => void goOnInOne()} />
            </RowActions>
          )}
          {error ? <ActionError size={font.caption}>{error}</ActionError> : null}
        </>
      }
    />
  )
}
