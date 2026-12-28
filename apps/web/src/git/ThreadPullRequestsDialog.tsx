import { useEffect, useState } from 'react'
import type { TaskPullRequest } from '@ramu/shared/types'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/dialog'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { X } from '@/icons'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import type { ramu } from '../ipc'
import { taskPullRequestState } from '@ramu/shared/pullRequestState'
import { PullRequestIcon, StateBadge } from './PullRequestIcon'

/**
 * The pull requests a thread works on: linked on their own from its branch, by the agent or here. Linking takes a link
 * or a number from any of the thread's repositories, whatever is checked out; removing keeps the branch from linking
 * it back and ends this thread's watch of it.
 */
export function ThreadPullRequestsDialog({
  taskId,
  title,
  invoke,
  onOpenPullRequest,
  onClose,
}: {
  taskId: string
  title: string
  invoke: typeof ramu.invoke
  onOpenPullRequest: (pr: TaskPullRequest) => void
  onClose: () => void
}) {
  useLanguage()
  const [linked, setLinked] = useState<TaskPullRequest[] | null>(null)
  const [reference, setReference] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void invoke('forge.threadPullRequests', taskId).then(setLinked, (reason: unknown) => {
      setLinked([])
      setError(errorText(reason))
    })
  }, [invoke, taskId])
  const run = async (work: () => Promise<TaskPullRequest[]>) => {
    setBusy(true)
    setError(null)
    try {
      setLinked(await work())
      return true
    } catch (reason) {
      setError(errorText(reason))
      return false
    } finally {
      setBusy(false)
    }
  }
  const link = async () => {
    const wanted = reference.trim()
    if (!wanted) return
    if (await run(() => invoke('forge.attachPullRequest', taskId, wanted))) setReference('')
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{t('Pull requests')}</DialogTitle>
          <DialogDescription>
            {t('What “{0}” works on. Its row, Needs you and the pull request pages show them as this thread’s.', {
              0: title,
            })}
          </DialogDescription>
        </DialogHeader>
        {linked === null ? (
          <p className="m-0 text-caption text-muted-foreground">{t('Loading…')}</p>
        ) : linked.length ? (
          <ul className="m-0 flex min-w-0 list-none flex-col gap-1 p-0" aria-label={t('Linked pull requests')}>
            {[...linked].reverse().map((pr) => (
              <li key={pr.url} className="row-fill flex min-w-0 items-center gap-2 rounded-(--radius-s) px-1 py-1">
                <span className="flex-none">
                  <PullRequestIcon pr={pr} state={taskPullRequestState(pr)} size={14} />
                </span>
                <Button
                  variant="link"
                  className="row-main h-auto min-w-0 flex-1 justify-start px-0 py-0.5 text-left whitespace-normal leading-snug text-foreground [overflow-wrap:anywhere]"
                  title={pr.url}
                  onClick={() => onOpenPullRequest(pr)}
                >
                  #{pr.number} {pr.title}
                </Button>
                <StateBadge state={taskPullRequestState(pr)} />
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="flex-none"
                  disabled={busy}
                  aria-label={t('Remove #{0} from this thread', { 0: String(pr.number) })}
                  title={t('Remove #{0} from this thread', { 0: String(pr.number) })}
                  onClick={() => void run(() => invoke('forge.detachPullRequest', taskId, pr.url))}
                >
                  <X size={14} />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-caption text-muted-foreground">
            {t('No pull requests are linked to this thread yet.')}
          </p>
        )}
        <form
          className="flex min-w-0 items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void link()
          }}
        >
          <Input
            className="min-w-0 flex-1"
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            placeholder={t('Pull request link or number')}
            aria-label={t('Pull request link or number')}
            disabled={busy}
          />
          <Button type="submit" variant="secondary" className="shrink-0" disabled={busy || !reference.trim()}>
            {busy ? t('Linking…') : t('Link')}
          </Button>
        </form>
        {error && (
          <p role="alert" className="m-0 text-caption text-bad">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="default" disabled={busy} onClick={onClose}>
            {t('Done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
