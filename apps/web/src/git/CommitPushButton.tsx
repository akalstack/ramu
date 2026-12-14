import { errorText } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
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
import { DELIVERY_STEP_LABELS } from '@ramu/shared/chat/threadLifecycle'
import { ordinal } from '@ramu/shared/i18n'
import type { DeliveryMode } from '@ramu/shared/ship'
import { deliverThread, threadDeliverable, usePendingDelivery } from '../workspace/deliverThread'
import { deliverMenu, deliverTitle, useDeliverMode } from '../views/agent/components/DeliverFooter'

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
  const pending = usePendingDelivery(taskId)
  const { mode, summary: delivery } = useDeliverMode(task?.projectId)
  const deliverable = !!task && threadDeliverable(task)
  // Delivering: from the moment Deliver is pressed, the header says where it stands and brings its card into view.
  if ((pending && !pending.error) || task?.delivery) return <DeliveryStatus taskId={taskId} />
  if (!changes && !busy && !deliverable) return null
  const deliver = (chosen?: DeliveryMode) =>
    void deliverThread(invoke, taskId, chosen).catch((reason: unknown) => notifyError(errorText(reason), t('Deliver')))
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
    ? [
        ...deliverMenu(mode, deliver),
        ...(commitItems.length ? [{ key: 'commit-separator', separator: true as const }, ...commitItems] : []),
      ]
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
          title={deliverTitle(delivery)}
          aria-label={delivery ? t('Deliver: {0}', { 0: delivery.text }) : undefined}
          onClick={() => deliver()}
        >
          <GitMerge size={13} />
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
            label={deliverable ? t('Deliver another way') : t('More commit actions')}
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

/** The header while a thread delivers: where it stands in a word or two, bringing its card into view when pressed. */
function DeliveryStatus({ taskId }: { taskId: string }) {
  useLanguage()
  const ws = useWorkspace()
  const place = ws.tasks.find((entry) => entry.id === taskId)?.delivery
  const label = !place
    ? t('Delivering · joining the line')
    : place.state === 'landing' && place.step
      ? t(DELIVERY_STEP_LABELS[place.step])
      : place.position > 1
        ? t('Delivering · {2} in line', { 2: ordinal(place.position) })
        : t('Delivering · next in line')
  return (
    <Button
      variant="ghost"
      size="sm"
      className={`${GHOST_TEXT_BUTTON_CLASS} commit-push-chip gap-1.5 text-foreground`}
      title={t('Show the delivery')}
      data-git-action="delivering"
      onClick={() => window.dispatchEvent(new CustomEvent('ramu:show-delivery', { detail: { taskId } }))}
    >
      <LoaderCircle size={13} className="spin [animation:spin_0.9s_linear_infinite]" />
      <span className="header-label">{label}</span>
    </Button>
  )
}
