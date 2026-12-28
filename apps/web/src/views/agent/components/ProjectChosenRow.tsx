import { useState } from 'react'
import { AUTO_PROJECT, type AgentEvent } from '@ramu/shared/types'
import { visibleMessage } from '@ramu/shared/chat/visibleMessage'
import { hasStartedThreads } from '@ramu/shared/workspace/startAcrossRepositories'
import { Button } from '@/components/desktop-button'
import { MessageCircle } from '@/icons'
import { isAttachmentList } from '../../../composer/pendingAttachments'
import { draftKey, draftStore, loadDraft, loadJsonDraft, saveDraft, saveJsonDraft } from '../../../composer/drafts'
import { withRecalled } from '../../../composer/pendingThreads'
import { saveRouteChoice } from '../../../composer/routeChoice'
import { notifyError } from '../../../chat/Notifications'
import { TranscriptRow } from '../../../chat/TranscriptRow'
import { t, useLanguage } from '../../../i18n'
import { errorText } from '../../../lib/errors'
import { useHost } from '../../../workspace/HostProvider'
import { useHostSelection } from '../../../workspace/HostSelection'
import { useWorkspace } from '../../../workspace/workspace'

/**
 * Why New thread's Choose for me started a project, with the way back: until its first thread, the message returns to
 * New thread, which asks which one repository it is for.
 */
export function ProjectChosenRow({
  event,
  taskId,
  readOnly,
}: {
  event: Extract<AgentEvent, { kind: 'project-chosen' }>
  taskId: string
  readOnly: boolean
}) {
  useLanguage()
  const host = useHost()
  const { select } = useHostSelection()
  const ws = useWorkspace()
  const [leaving, setLeaving] = useState(false)
  const names = event.repositories.map(({ name }) => name)
  const words = t('This needs {0} and {1}, so it started as a project', {
    0: names.slice(0, -1).join(', '),
    1: names.at(-1) ?? '',
  })
  const goOnInOne = async () => {
    setLeaving(true)
    try {
      const message = await host.invoke('chats.useOne', taskId)
      const key = draftKey.newChat(AUTO_PROJECT)
      const store = draftStore(host.id)
      const draft = loadDraft(key, store)
      const text = withRecalled(draft, visibleMessage(message.text))
      saveDraft(key, text, store)
      const files = loadJsonDraft(`${key}:files`, host.id, isAttachmentList, [])
      saveJsonDraft(`${key}:files`, host.id, [...files, ...message.attachments], (list) => !list.length)
      // A draft that waited there joins the message, so what was sent no longer says it all.
      const whole = draft.trim() ? undefined : message.text
      saveRouteChoice(
        store,
        text,
        event.repositories.map(({ id }) => ({ projectId: id, reason: t('Needed for this request') })),
        Date.now(),
        whole,
      )
      select(host.id, { kind: 'new', projectId: AUTO_PROJECT })
      await ws.refresh()
    } catch (error) {
      notifyError(errorText(error))
      setLeaving(false)
    }
  }
  return (
    <TranscriptRow
      label={words}
      role="status"
      icon={<MessageCircle />}
      title={words}
      actions={
        readOnly || hasStartedThreads(taskId, ws.tasks) ? null : (
          <Button variant="ghost" size="xs" disabled={leaving} onClick={() => void goOnInOne()}>
            {t('Use one repository instead')}
          </Button>
        )
      }
    />
  )
}
