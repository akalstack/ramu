import type { Project } from '@ramu/shared/types'
import { type IssueHome, type ProjectIssue } from '@ramu/shared/issueStart'
import { StartNotice } from '../composer/StartNotice'
import { ExistingCheckout } from '../git/ExistingCheckout'
import { t, useLanguage } from '../i18n'
import { useAddProject } from '../workspace/addProject'

/**
 * Where the issue's repository is, when the new project cannot just work in it: on another host, on none, or named by
 * no one. The project can start either way; nothing is cloned or picked without a click.
 */
export function IssueNotice({
  issue,
  home,
  hostId,
  hostName,
  onPlace,
  onStartThere,
}: {
  issue: ProjectIssue
  home: IssueHome<Pick<Project, 'id' | 'name' | 'repository'>>
  hostId: string
  hostName: (host: string) => string
  /** Its repository is on this host now. */
  onPlace: (projectId: string) => void
  onStartThere: (host: string, projectId: string) => void
}) {
  useLanguage()
  const adding = useAddProject(hostId, { stay: true, onAdded: onPlace })
  if (home.kind === 'here') return null
  if (home.kind === 'unknown')
    return (
      <StartNotice>
        {t('{0} names no repository. Add one as context, or go on without.', { 0: issue.row.issue.key })}
      </StartNotice>
    )
  if (home.kind === 'elsewhere')
    return (
      <StartNotice action={{ label: t('Start it there'), onSelect: () => onStartThere(home.host, home.project.id) }}>
        {t('{0} is on {1}.', { 0: home.repository.name, 1: hostName(home.host) })}
      </StartNotice>
    )
  const { repository } = home
  return (
    <>
      <StartNotice
        action={{
          label: t('Clone repository'),
          disabled: adding.busy,
          onSelect: () => void adding.cloneProject(repository.name, repository.cloneUrl),
        }}
      >
        {t('{0} is not on {1}. You can plan now and add it later.', { 0: repository.name, 1: hostName(hostId) })}
      </StartNotice>
      <div className="flex flex-wrap items-center gap-1 px-1 pb-1">
        <ExistingCheckout
          repository={repository.name}
          origin={repository.origin}
          cloneUrl={repository.cloneUrl}
          onConnected={({ projectId }) => onPlace(projectId)}
        />
      </div>
    </>
  )
}
