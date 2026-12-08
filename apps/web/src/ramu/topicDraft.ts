// **+ New topic** opens a draft: the start of a topic's chat with nothing made on the host yet. The topic is made only
// when its first message is sent, so a New topic the person leaves without writing leaves nothing behind.
import { useSyncExternalStore } from 'react'
import type { Attachment, FileContext, RamuTopic, TopicFolder } from '@ramu/shared/types'
import { nextTopicName } from '@ramu/shared/topicEmoji'
import { listLayout } from '@ramu/shared/topicList'
import type { ramu } from '../ipc'
import { t } from '../i18n'
import { arrangement, dropTopic } from './topicLayout'

/** The open draft: on which host, and the folder whose New topic opened it, if any. */
export interface TopicDraft {
  hostId: string
  folderId: string | null
}

let current: TopicDraft | null = null
const listeners = new Set<() => void>()
const changed = () => {
  for (const listener of listeners) listener()
}

/** Opens the draft in place of the chat on screen; another one open is let go. */
export function openTopicDraft(hostId: string, folderId: string | null = null): void {
  current = { hostId, folderId }
  changed()
}

/** Lets the draft go: choosing another chat, leaving Ramu's page, or Escape. */
export function discardTopicDraft(): void {
  if (!current) return
  current = null
  changed()
}

export const topicDraft = (): TopicDraft | null => current

/** The draft open on `hostId`, followed as it changes. */
export function useTopicDraft(hostId: string): TopicDraft | null {
  const draft = useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }, topicDraft)
  return draft?.hostId === hostId ? draft : null
}

type Invoke = typeof ramu.invoke

/** What the draft's first message carries. */
export interface FirstMessage {
  text: string
  attachments: Attachment[]
  context: FileContext[]
}

/**
 * Makes the draft's topic and sends it its first message: named as + New topic names one, put in the folder whose New
 * topic opened the draft, then the message submitted to the topic's own chat, which names it and picks its emoji.
 * `sent` is false when the topic was made but its message did not go out, with `error` saying why.
 */
export async function startDraftTopic(
  invoke: Invoke,
  draft: Pick<TopicDraft, 'folderId'>,
  message: FirstMessage,
  folders: readonly TopicFolder[],
): Promise<{ topic: RamuTopic; sessionId: string | null; sent: boolean; error?: unknown }> {
  const open = await invoke('ramuChat.topics')
  const topic = await invoke('ramuChat.topicCreate', { title: nextTopicName(open.map((entry) => entry.title)) })
  if (draft.folderId) {
    // Out of place is not worth losing the message over: the topic then stays at the top of the list.
    try {
      const topics = await invoke('ramuChat.topics')
      const into = { kind: 'folder', id: draft.folderId } as const
      const next = dropTopic(listLayout(topics, [...folders]), topic.id, into, () => false)
      if (next) await invoke('ramuChat.topicArrange', arrangement(next))
    } catch {}
  }
  let sessionId: string | null = null
  try {
    sessionId = (await invoke('agent.list', topic.taskId)).filter((entry) => !entry.parentId).at(-1)?.id ?? null
    if (!sessionId) throw new Error(t('The topic’s chat did not start. Open it and send your message again.'))
    await invoke(
      'agent.submit',
      sessionId,
      message.text,
      'queue',
      message.attachments.map((file) => file.id),
      message.context,
    )
    return { topic, sessionId, sent: true }
  } catch (error) {
    return { topic, sessionId, sent: false, error }
  }
}
