import type { TaskPullRequest } from '@ramu/shared/types'
import { forgeRepoOf } from '@ramu/shared/forgeLinks'
import { outsideRepoId, outsideRepository } from '@ramu/shared/pullRequests'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { QuietNote } from '@/components/quiet-note'
import { GitPullRequest } from '@/icons'
import { showPullRequest } from '../git/PullRequestsPage'
import { PullRequestView } from '../git/PullRequestView'
import { t } from '../i18n'
import { BorrowedCheckout } from './BorrowedCheckout'
import { besidePlaces } from './besideThreads'
import { HostContent } from './HostContent'
import { useHost } from './HostProvider'
import { useWorkspace, type WorkspaceApi } from './workspace'
import { projectCtx } from './workspaceModel'

/** A pull request open in a chat's Pull requests tab, read through the thread that links it. */
export interface PullRequestPlace {
  host: string
  threadId: string
  repoId?: string
  url: string
  number: number
  title: string
  /** Merged or closed, for one the list does not hold yet. */
  done: boolean
}

/** Where a row of a project's pull requests opens. */
export const placeOfPull = ({
  host,
  pullRequest: { repoId, url, number, title, state },
  threadId,
}: {
  host: string
  pullRequest: TaskPullRequest
  threadId: string
}): PullRequestPlace => ({
  host,
  threadId,
  ...(repoId ? { repoId } : null),
  url,
  number,
  title,
  done: state !== 'open',
})

export const besidePulls = besidePlaces<PullRequestPlace>('ramu.beside-pulls')

/** Whose checkout reads it: the thread's, else that of a project holding the repository, else the service alone. */
export function readsThrough(
  ws: Pick<WorkspaceApi, 'bindings' | 'projects'>,
  { threadId, repoId, url }: Pick<PullRequestPlace, 'threadId' | 'repoId' | 'url'>,
): { taskId: string; repoId: string } | null {
  const repository = forgeRepoOf(url)
  if (repoId) {
    const held = ws.bindings[threadId]
    // Not read yet, the view reads them.
    if (!held || outsideRepository(repoId) || held.some((binding) => binding.repoId === repoId))
      return { taskId: threadId, repoId }
    const named = repository && `${repository.host}/${repository.repo}`.toLowerCase()
    const project = ws.projects.find(
      ({ id, repository: remote }) =>
        ws.bindings[projectCtx(id)]?.some((binding) => binding.repoId === repoId) ||
        (!!named && remote?.toLowerCase() === named),
    )
    if (project) return { taskId: projectCtx(project.id), repoId }
  }
  return repository?.host === 'github.com' ? { taskId: threadId, repoId: outsideRepoId(repository.repo) } : null
}

/** One pull request in a chat's Pull requests tab, as in a tab of its own. */
export function PullRequestBeside({
  chatId,
  place,
  onOpen,
}: {
  chatId: string
  place: PullRequestPlace
  /** Shows another pull request of the same repository in its place, such as a layer of its stack. */
  onOpen: (place: PullRequestPlace) => void
}) {
  const { id: host } = useHost()
  const inside = <Contents place={place} pane={place.host === host ? chatId : null} onOpen={onOpen} />
  // The chat's own host is already around this tab.
  if (place.host === host) return inside
  return (
    <HostContent host={place.host} fallback={<LoadingLine />}>
      {inside}
    </HostContent>
  )
}

function Contents({
  place,
  pane,
  onOpen,
}: {
  place: PullRequestPlace
  pane: string | null
  onOpen: (place: PullRequestPlace) => void
}) {
  const ws = useWorkspace()
  const { url, number, title } = place
  const read = readsThrough(ws, place)
  if (!read)
    return (
      <QuietNote
        icon={GitPullRequest}
        action={
          <Button variant="secondary" size="sm" onClick={() => showPullRequest(ws, url, place.done)}>
            {t('Open on the Pull requests page')}
          </Button>
        }
      >
        {t('No thread or repository here can read this pull request.')}
      </QuietNote>
    )
  const view = (
    <PullRequestView
      taskId={read.taskId}
      view={{ kind: 'pull-request', id: `pull-request:${url}`, repoId: read.repoId, url, number, title }}
      onOpenPullRequest={(next) => onOpen({ ...place, ...next, repoId: read.repoId })}
      inTab
    />
  )
  return pane ? (
    <BorrowedCheckout owner={read.taskId} pane={pane}>
      {view}
    </BorrowedCheckout>
  ) : (
    view
  )
}
