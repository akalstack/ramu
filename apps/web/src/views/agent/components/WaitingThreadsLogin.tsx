import { useMemo, useState } from 'react'
import { threadsOnEarlierLogin } from '@ramu/shared/chat/bulkModelChange'
import type { AgentSettings } from '@ramu/shared/types'
import { LocalInlineAction } from '@/components/inline-action'
import { BulkModelDialog } from '../../../chat/LazyBulkModelDialog'
import { t, useLanguage } from '../../../i18n'
import { useHost } from '../../../workspace/HostProvider'
import { useWorkspace } from '../../../workspace/workspace'

/**
 * Under the line that says the person changed a chat's login: the threads it started before that still wait on another
 * one, with a button that opens the change dialog on them. Nothing moves until the person applies it there.
 */
export function WaitingThreadsLogin({
  taskId,
  settings,
  at,
}: {
  taskId: string
  settings: AgentSettings
  at: number | undefined
}) {
  useLanguage()
  const { id: hostId } = useHost()
  const { tasks } = useWorkspace()
  const [changing, setChanging] = useState<Parameters<typeof BulkModelDialog>[0]['target'] | null>(null)
  const chat = tasks.find((task) => task.id === taskId)
  const move = useMemo(
    () => (chat ? threadsOnEarlierLogin(chat, { settings, ...(at ? { at } : {}) }, tasks, () => hostId) : null),
    [chat, settings, at, tasks, hostId],
  )
  return (
    <>
      {chat && move && (
        <small role="status" data-waiting-threads-login="">
          {move.taskIds.length === 1
            ? t('1 waiting thread is still on another login.')
            : t('{0} waiting threads are still on another login.', { 0: move.taskIds.length })}{' '}
          <LocalInlineAction onClick={() => setChanging({ kind: 'chat', hostId, task: chat, move })}>
            {t('Change login…')}
          </LocalInlineAction>
        </small>
      )}
      {changing && <BulkModelDialog target={changing} onClose={() => setChanging(null)} />}
    </>
  )
}
