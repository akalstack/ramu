import { narrowing } from '@ramu/shared/chat/workViews'
import { matchesWords, searchWords } from '@ramu/shared/listView'
import { contextEntryName } from '@ramu/shared/workspace/repositoryGroups'
import { Row } from '@/components/list-row'
import { ProjectIcon } from '@/components/project-icon'
import { QuietNote } from '@/components/quiet-note'
import { Folder, Layers } from '@/icons'
import { t, useLanguage } from '../i18n'
import { useKeptState } from '../lib/folds'
import { useHost } from './HostProvider'
import { AddToContext } from './ProjectPlace'
import { useProjectContext } from './projectContext'
import { NoMatches, TabList, TabTools } from './TabList'
import { useWorkspace } from './workspace'

const VIEW = { query: '' }

/** A project's whole Context: what it was given, then the repositories its threads used that are not in it. */
export function ContextTab({ taskId }: { taskId: string }) {
  useLanguage()
  const task = useWorkspace().task(taskId)
  const { id: host } = useHost()
  const [view, setView] = useKeptState(`work-repositories:${host}:${taskId}`, VIEW)
  const { entries, open, add, adding } = useProjectContext(task)
  const words = searchWords(view.query)
  const pathOf = (entry: (typeof entries)[number]) =>
    (entry.kind === 'folder' ? entry.path : entry.repository.root) ?? ''
  const shown = entries.filter((entry) => matchesWords(`${contextEntryName(entry)} ${pathOf(entry)}`, words))
  return (
    <TabList
      label={t('Context')}
      tools={
        <TabTools
          label={t('Search context')}
          total={entries.length}
          view={view}
          empty={VIEW}
          narrowed={narrowing(view)}
          filters={[]}
          onChange={setView}
        />
      }
      note={
        shown.length ? undefined : entries.length ? (
          <NoMatches icon={Layers} onClear={() => setView(VIEW)}>
            {t('No matches')}
          </NoMatches>
        ) : (
          <QuietNote icon={Layers}>{t('No repositories or folders yet')}</QuietNote>
        )
      }
    >
      {shown.map((entry) => {
        const name = contextEntryName(entry)
        return (
          <Row
            key={entry.kind === 'folder' ? entry.id : entry.repository.id}
            lines={2}
            lead={entry.kind === 'folder' ? <Folder size={16} /> : <ProjectIcon project={entry.repository} size={16} />}
            title={name}
            reason={pathOf(entry)}
            meta={entry.used && t('Used by threads')}
            action={
              entry.used && add && entry.kind === 'repository' ? (
                <AddToContext name={name} disabled={adding !== null} onClick={() => add(entry.repository)} />
              ) : undefined
            }
            onClick={open(entry)}
          />
        )
      })}
    </TabList>
  )
}
