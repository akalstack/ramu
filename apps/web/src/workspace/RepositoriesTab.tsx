import { narrowing } from '@ramu/shared/chat/workViews'
import { matchesWords, searchWords } from '@ramu/shared/listView'
import { projectRepositories } from '@ramu/shared/workspace/projectPlace'
import { Row } from '@/components/list-row'
import { ProjectIcon } from '@/components/project-icon'
import { QuietNote } from '@/components/quiet-note'
import { FolderGit2 } from '@/icons'
import { t, useLanguage } from '../i18n'
import { useKeptState } from '../lib/folds'
import { useHost } from './HostProvider'
import { NoMatches, TabList, TabTools } from './TabList'
import { useWorkspace } from './workspace'

const VIEW = { query: '' }

/** The repositories a project's threads have used, the one worked in last first; each opens that repository. */
export function RepositoriesTab({ taskId }: { taskId: string }) {
  useLanguage()
  const ws = useWorkspace()
  const { id: host } = useHost()
  const [view, setView] = useKeptState(`work-repositories:${host}:${taskId}`, VIEW)
  const used = projectRepositories(taskId, ws.tasks, ws.projects)
  const words = searchWords(view.query)
  const shown = used.filter(({ name, root }) => matchesWords(`${name} ${root ?? ''}`, words))
  return (
    <TabList
      label={t('Repositories')}
      tools={
        <TabTools
          label={t('Search repositories')}
          total={used.length}
          view={view}
          empty={VIEW}
          narrowed={narrowing(view)}
          filters={[]}
          onChange={setView}
        />
      }
      note={
        shown.length ? undefined : used.length ? (
          <NoMatches icon={FolderGit2} onClear={() => setView(VIEW)}>
            {t('No matches')}
          </NoMatches>
        ) : (
          <QuietNote icon={FolderGit2}>{t('No repositories yet')}</QuietNote>
        )
      }
    >
      {shown.map((project) => (
        <Row
          key={project.id}
          lines={2}
          lead={<ProjectIcon project={project} size={16} />}
          title={project.name}
          reason={project.root ?? ''}
          onClick={() => ws.openProject(project.id)}
        />
      ))}
    </TabList>
  )
}
