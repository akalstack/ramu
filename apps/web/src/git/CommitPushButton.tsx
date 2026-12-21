import { errorText } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
import { ChevronDown, CloudUpload, GitPullRequest, LoaderCircle } from '@/icons'
import { Button } from '@/components/desktop-button'
import { formatKeys } from '../commands'
import { Menu } from '../Menu'
import { t, useLanguage } from '../i18n'
import { SplitRow } from '../workspace/summaryParts'
import { useWorkspace } from '../workspace/workspace'
import { GHOST_TEXT_BUTTON_CLASS } from '../views/agent/styles'
import { commitAndPush } from './commitShortcut'
import { useAnyGitBusy } from './gitBusy'
import { useGitChangeCount } from './useGitChangeCount'
import { useAnyPullRequestSupport } from './usePullRequestSupport'
import { useHost } from '../workspace/HostProvider'

/** The commit and push report their own failures; this is for anything around them, which would otherwise end in silence. */
const failed = (reason: unknown) => notifyError(errorText(reason), t('Commit & Push'))

/**
 * The header's Git action for a chat's or project's checkout: Source Control's Commit & push, shown only while there
 * are changes, with the same smart commit as the shortcut. In the thread summary it is a row of that card.
 */
export function CommitPushButton({ taskId, summary = false }: { taskId: string; summary?: boolean }) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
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
  if (!changes && !busy) return null
  const run = (pullRequest: boolean) => void commitAndPush(ws, taskId, pullRequest, invoke).catch(failed)
  const title = `${t('Commit & Push')} (${formatKeys('mod+alt+p')})`
  const pullRequestItem = {
    key: 'pull-request',
    label: (
      <>
        <GitPullRequest size={14} />
        {t('Commit, Push & PR')}
      </>
    ),
    onSelect: () => run(true),
  }
  if (summary)
    return (
      <div data-git-action="commit-push">
        <SplitRow
          icon={
            busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <CloudUpload aria-hidden="true" />
          }
          busy={busy}
          title={title}
          onClick={() => run(false)}
          menuLabel={t('More commit actions')}
          items={canCreatePr ? [pullRequestItem] : []}
        >
          {t('Commit & Push')}
        </SplitRow>
      </div>
    )
  const items = canCreatePr
    ? [
        {
          key: 'push',
          label: (
            <>
              <CloudUpload size={14} />
              {t('Commit & Push')}
            </>
          ),
          onSelect: () => run(false),
        },
        pullRequestItem,
      ]
    : []
  return (
    // One control in two parts: pointing at either lights the whole of it, with a line between, so the arrow reads
    // as belonging to the button rather than as a stray icon beside it.
    <span
      className="commit-push-group group/split inline-flex items-stretch rounded-(--radius-s) transition-colors hover:bg-fill-hover focus-within:bg-fill-hover has-[[aria-expanded=true]]:bg-fill-hover"
      data-git-action="commit-push"
    >
      <Button
        variant="ghost"
        size="sm"
        className={`${GHOST_TEXT_BUTTON_CLASS} commit-push-chip gap-1.5 ${items.length ? 'rounded-r-none pr-2' : ''} text-muted-foreground`}
        disabled={busy}
        title={title}
        onClick={() => run(false)}
      >
        {busy ? (
          <LoaderCircle size={13} className="spin [animation:spin_0.9s_linear_infinite]" />
        ) : (
          <CloudUpload size={13} />
        )}
        <span className="header-label">{t('Commit & Push')}</span>
      </Button>
      {items.length > 0 && (
        <>
          <span
            aria-hidden
            className="my-1.5 w-px flex-none bg-transparent transition-colors group-hover/split:bg-(--line-2) group-focus-within/split:bg-(--line-2)"
          />
          <Menu
            disabled={busy}
            label={t('More commit actions')}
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
