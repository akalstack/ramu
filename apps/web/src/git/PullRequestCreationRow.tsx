import { useState } from 'react'
import { creationWords } from '@ramu/shared/pullRequestCreation'
import type { PullRequestCreation } from '@ramu/shared/types'
import { GitPullRequest } from '@/icons'
import { Button } from '@/components/desktop-button'
import { TranscriptRow } from '../chat/TranscriptRow'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { errorText } from '../lib/errors'
import { useWorkspace } from '../workspace/workspace'
import { notifyError } from '../chat/Notifications'
import { openCreatePullRequest } from './CreatePullRequestHost'
import { openThreadPullRequest, threadPullRequest } from './openThreadPullRequest'

/** Opens what was created, starts it again or takes a failed try away. */
export function useCreationActions(creation: PullRequestCreation) {
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [dismissing, setDismissing] = useState(false)
  return {
    // The thread may not be linked to it yet, so what was just created says enough to open it.
    open: (url: string) =>
      openThreadPullRequest(
        ws,
        creation.taskId,
        threadPullRequest(ws.task(creation.taskId), url) ?? {
          repoId: creation.number ? creation.repoId : '',
          url,
          number: creation.number ?? 0,
          title: creation.input.title,
          state: 'open',
        },
      ),
    again: () => void openCreatePullRequest(creation.taskId, creation.repoId),
    dismissing,
    dismiss: () => {
      setDismissing(true)
      invoke('forge.dismissPullRequestCreation', creation.id).catch((error: unknown) => {
        setDismissing(false)
        notifyError(errorText(error))
      })
    },
  }
}

/** Where a pull request being created will be: what the host is doing, why it could not, or where it now is. */
export function PullRequestCreationRow({ creation }: { creation: PullRequestCreation }) {
  useLanguage()
  const { open, again, dismissing, dismiss } = useCreationActions(creation)
  const words = creationWords(creation)
  const failed = creation.state === 'failed'
  const running = creation.state === 'running'
  const reason = failed ? errorText(creation.error) : (creation.setupError ?? null)
  return (
    <TranscriptRow
      label={t(words.title, words.values)}
      role={failed ? 'alert' : 'status'}
      glyph={running ? 'running' : failed ? 'failed' : 'done'}
      icon={<GitPullRequest />}
      title={t(words.title, words.values)}
      note={words.note ? t(words.note) : undefined}
      ongoing={running || failed}
      {...(reason ? { line: { text: reason.split('\n')[0]!, tone: failed ? 'bad' : 'muted', preview: true } } : {})}
      actions={
        failed ? (
          <>
            <Button size="xs" variant="secondary" onClick={again}>
              {t('Try again')}
            </Button>
            <Button size="xs" variant="ghost" disabled={dismissing} onClick={dismiss}>
              {t('Dismiss')}
            </Button>
          </>
        ) : creation.url ? (
          <Button size="xs" variant="secondary" onClick={() => open(creation.url!)}>
            {t('Open pull request')}
          </Button>
        ) : undefined
      }
      data-pull-request-creation={creation.state}
    >
      {reason ? (
        <p className="m-0 whitespace-pre-wrap break-words text-caption text-muted-foreground">{reason}</p>
      ) : null}
    </TranscriptRow>
  )
}
