import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Attachment, FileContext, TopicFolder } from '@ramu/shared/types'
import { notifyError } from '../chat/Notifications'
import { Composer } from '../composer/Composer'
import { ComposerStack } from '../composer/ComposerStack'
import { draftKey, draftStore, saveDraft } from '../composer/drafts'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { ipcQueryKeyOn } from '../dataQueries'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useEscapeLeavesThread } from '../navigation/leaveThread'
import { COMPOSER_DOCK_CLASS } from '../views/agent/styles'
import { useHost } from '../workspace/HostProvider'
import { TopicDraftStart } from './RamuStart'
import { discardTopicDraft, startDraftTopic, useTopicDraft } from './topicDraft'
import { selectTopic } from './topics'

/**
 * **+ New topic** on Ramu's page: an empty topic's start and its message box, with nothing made on the host. Sending
 * makes the topic, opens it and sends it the message; Esc, or choosing another chat, lets the draft go.
 * `scopeId` is Ramu's main chat, whose files and skills the box suggests, as a topic's own chat does.
 */
export function TopicDraftView({ scopeId }: { scopeId?: string }) {
  useLanguage()
  const host = useHost()
  const queries = useQueryClient()
  const { canWrite } = useHostWriteAccess()
  const draft = useTopicDraft(host.id)
  const [text, setText] = useState('')
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const root = useRef<HTMLDivElement>(null)
  useEscapeLeavesThread(!!draft, discardTopicDraft, root)
  const send = async (context: FileContext[]) => {
    if (!draft || !canWrite()) return
    const folders = queries.getQueryData<TopicFolder[]>(ipcQueryKeyOn(host.id, 'ramuChat.topicFolders')) ?? []
    const result = await startDraftTopic(host.invoke, draft, { text, attachments, context }, folders)
    await Promise.all([
      queries.invalidateQueries({ queryKey: ipcQueryKeyOn(host.id, 'ramuChat.topics') }),
      queries.invalidateQueries({ queryKey: ipcQueryKeyOn(host.id, 'ramuChat.topicFolders') }),
    ])
    // A message that did not go out waits in the topic's own message box, to send from there.
    if (!result.sent) {
      if (result.sessionId) saveDraft(draftKey.chat(result.sessionId), text, draftStore(host.id))
      notifyError(errorText(result.error), t('New topic'))
    }
    selectTopic(host.id, result.topic.id)
  }
  return (
    // The main chat's own frame and dock classes, so the empty-chat rules in chat.css centre the start and box the
    // same way here as in an empty chat.
    <div ref={root} className="agent-main relative flex min-h-0 min-w-0 flex-1 flex-col" aria-label={t('New topic')}>
      <div className="transcript-frame relative flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">
        <TopicDraftStart />
      </div>
      <div className={COMPOSER_DOCK_CLASS}>
        <ComposerStack>
          <Composer
            scopeId={scopeId}
            value={text}
            onChange={setText}
            attachments={attachments}
            onAttachmentsChange={setAttachments}
            autoFocus
            chat
            goals={false}
            disabled={!draft}
            placeholder={t('Ask Ramu')}
            submitLabel="Send"
            onSubmit={send}
          />
        </ComposerStack>
      </div>
    </div>
  )
}
