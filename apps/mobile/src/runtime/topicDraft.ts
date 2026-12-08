// + New topic opens a draft: the start of a topic's chat with nothing made on the host yet. The topic is made only when
// its first message is sent, so a New topic the person leaves without writing leaves nothing behind. No React Native in
// here, so it is unit tested.
import { nextTopicName } from '@ramu/shared/topicEmoji'
import type { RamuTopic } from '@ramu/shared/types'

/** The host calls the draft makes, bound to the draft's host. */
export interface DraftHost {
  topics(): Promise<Pick<RamuTopic, 'title'>[]>
  create(title: string): Promise<RamuTopic>
  sessions(taskId: string): Promise<{ id: string; parentId?: string | null }[]>
  submit(sessionId: string, text: string): Promise<unknown>
}

/**
 * Makes the draft's topic, named as + New topic names one, and sends its first message to the topic's own chat, which
 * names it and picks its emoji. A failure to make the topic throws, so the words stay in the box; `sent` is false when
 * the topic was made but its message did not go out, with `error` saying why.
 */
export async function startDraftTopic(
  host: DraftHost,
  text: string,
): Promise<{ topic: RamuTopic; sessionId: string | null; sent: boolean; error?: unknown }> {
  const open = await host.topics()
  const topic = await host.create(nextTopicName(open.map((entry) => entry.title)))
  let sessionId: string | null = null
  try {
    sessionId = (await host.sessions(topic.taskId)).filter((entry) => !entry.parentId).at(-1)?.id ?? null
    if (!sessionId) throw new Error('The topic’s chat did not start. Open it and send your message again.')
    await host.submit(sessionId, text)
    return { topic, sessionId, sent: true }
  } catch (error) {
    return { topic, sessionId, sent: false, error }
  }
}
