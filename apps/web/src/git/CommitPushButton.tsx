import { errorText } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
import { useState } from 'react'
import { ChevronDown, CloudUpload, GitMerge, GitPullRequest, LoaderCircle } from '@/icons'
import { Button } from '@/components/desktop-button'
import { formatKeys } from '../commands'
import { Menu } from '../Menu'
import { t, useLanguage } from '../i18n'
import { useWorkspace } from '../workspace/workspace'
import { GHOST_TEXT_BUTTON_CLASS } from '../views/agent/styles'
import { commitAndPush } from './commitShortcut'
import { useAnyGitBusy } from './gitBusy'
import { useGitChangeCount } from './useGitChangeCount'
import { useAnyPullRequestSupport } from './usePullRequestSupport'
import { useHost } from '../workspace/HostProvider'
import { deliverThread, threadDeliverable } from '../workspace/deliverThread'

/** The commit and push report their own failures; this is for anything around them, which would otherwise end in silence. */
const failed = (reason: unknown) => notifyError(errorText(reason), t('Commit & Push'))

/**
 * The header's Git action for a chat's or project's checkout. While the thread has committed work its base branch does
 * not hold, its main part is **Deliver**, with Commit & Push in its menu; otherwise it is Source Control's Commit & push,
 * shown only while there are changes, with the same smart commit as the shortcut.
 */
export function CommitPushButton({ taskId }: { taskId: string }) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [delivering, setDelivering] = useState(false)
  const bindings = (ws.bindings[taskId] ?? []).filter((binding) => !binding.folderOnly)
  const changes = useGitChangeCount(taskId, bindings)
  // Spinning only while git is really working; choosing in the popup, or cancelling it, leaves the button alone.
  const busy = useAnyGitBusy(
    taskId,
    bindings.map((binding) => binding.repoId),
  )
  const canCreatePr = useAnyPullRequestSupport(
    taskId,
    bindings.map((binding) => binding.repoId),
  )
  const task = ws.tasks.find((entry) => entry.id === taskId)
  const deliverable = !!task && threadDeliverable(task)
  if (!changes && !busy && !deliverable) return null
  const deliver = () => {
    setDelivering(true)
    void deliverThread(invoke, taskId)
      .catch((reason: unknown) => notifyError(errorText(reason), t('Deliver')))
      .finally(() => setDelivering(false))
  }
  const commitItems = [
    ...(changes || busy
      ? [
          {
            key: 'push',
            label: (
              <>
                <CloudUpload size={14} />
                {t('Commit & Push')}
              </>
            ),
            onSelect: () => void commitAndPush(ws, taskId, false, invoke).catch(failed),
          },
        ]
      : []),
    ...(canCreatePr && (changes || busy)
      ? [
          {
            key: 'pull-request',
            label: (
              <>
                <GitPullRequest size={14} />
                {t('Commit, Push & PR')}
              </>
            ),
            onSelect: () => void commitAndPush(ws, taskId, true, invoke).catch(failed),
          },
        ]
      : []),
  ]
  const items = deliverable
    ? commitItems
    : [
        {
          key: 'push',
          label: (
            <>
              <CloudUpload size={14} />
              {t('Commit & Push')}
            </>
          ),
          onSelect: () => void commitAndPush(ws, taskId, false, invoke).catch(failed),
        },
        ...commitItems.filter((item) => item.key !== 'push'),
      ]
  return (
    // One control in two parts: pointing at either lights the whole of it, with a line between, so the arrow reads
    // as belonging to the button rather than as a stray icon beside it.
    <span
      className="commit-push-group group/split inline-flex items-stretch rounded-(--radius-s) transition-colors hover:bg-fill-hover focus-within:bg-fill-hover has-[[aria-expanded=true]]:bg-fill-hover"
      data-git-action={deliverable ? 'deliver' : 'commit-push'}
    >
      {deliverable ? (
        <Button
          variant="ghost"
          size="sm"
          className={`${GHOST_TEXT_BUTTON_CLASS} commit-push-chip gap-1.5 ${items.length ? 'rounded-r-none pr-2' : ''} text-foreground`}
          disabled={delivering}
          title={t('Deliver this thread along the project’s delivery')}
          onClick={deliver}
        >
          {delivering ? (
            <LoaderCircle size={13} className="spin [animation:spin_0.9s_linear_infinite]" />
          ) : (
            <GitMerge size={13} />
          )}
          <span className="header-label">{t('Deliver')}</span>
        </Button>
      ) : (
        <Button
          variant="ghost"
          size="sm"
          className={`${GHOST_TEXT_BUTTON_CLASS} commit-push-chip gap-1.5 rounded-r-none pr-2 text-muted-foreground`}
          disabled={busy}
          title={`${t('Commit & Push')} (${formatKeys('mod+alt+p')})`}
          onClick={() => void commitAndPush(ws, taskId, false, invoke).catch(failed)}
        >
          {busy ? (
            <LoaderCircle size={13} className="spin [animation:spin_0.9s_linear_infinite]" />
          ) : (
            <CloudUpload size={13} />
          )}
          <span className="header-label">{t('Commit & Push')}</span>
        </Button>
      )}
      {items.length > 0 && (
        <>
          <span
            aria-hidden
            className="my-1.5 w-px flex-none bg-transparent transition-colors group-hover/split:bg-(--line-2) group-focus-within/split:bg-(--line-2)"
          />
          <Menu
            disabled={busy}
            label={deliverable ? t('Commit actions') : t('More commit actions')}
            icon={<ChevronDown size={12} />}
            className={`${GHOST_TEXT_BUTTON_CLASS} h-auto rounded-l-none px-1.5 text-muted-foreground`}
            align="end"
            items={items}
          />
        </>
      )}
    </span>
  )
}
