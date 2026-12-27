import { useRef } from 'react'
import type { ReportPullRequest } from '@ramu/shared/chat/threadReport'
import { Dialog } from '../Menu'
import { t, useLanguage } from '../i18n'
import { notifyError } from '../chat/Notifications'
import { MergeBlock, mergeLabel, useMergeForm } from './PullRequestMerge'
import { MergeWaitNotice, useMergeWait } from './PullRequestMergeWait'

/** Merge from a thread's report card: the pull request's own merge choices, without leaving the chat. */
export function ReportMergeDialog({
  taskId,
  pr,
  onClose,
}: {
  taskId: string
  pr: ReportPullRequest
  onClose: () => void
}) {
  useLanguage()
  const held = useMergeWait(taskId, pr.repoId, pr.url)
  const dismissed = useRef(false)
  const close = () => {
    dismissed.current = true
    onClose()
  }
  const form = useMergeForm({
    taskId,
    repoId: pr.repoId,
    url: pr.url,
    offer: pr.whenReady && held.holds ? 'when-ready' : 'now',
    holds: held.holds,
    threadTaskId: taskId,
    enabled: true,
    onMerged: onClose,
    onFailed: (message) => {
      if (dismissed.current) notifyError(message, t('Merge pull request #{0}', { 0: pr.number }))
    },
  })
  const waiting = held.wait?.state === 'waiting'
  return (
    <Dialog
      title={t('Merge pull request #{0}', { 0: pr.number })}
      confirmLabel={waiting ? t('Close') : mergeLabel(form)}
      cancellable={!waiting}
      confirmDisabled={!waiting && !form.ready}
      onConfirm={() => (waiting ? close() : void form.merge())}
      onCancel={close}
    >
      {held.wait ? (
        <MergeWaitNotice
          wait={held.wait}
          taskId={taskId}
          repoId={pr.repoId}
          onChanged={held.refresh}
          onCancel={held.cancel}
          onRetry={held.retry}
        />
      ) : null}
      {!waiting && <MergeBlock form={form} button="none" />}
    </Dialog>
  )
}
