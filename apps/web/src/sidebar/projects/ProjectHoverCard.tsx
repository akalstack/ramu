import { useQueries, useQuery } from '@tanstack/react-query'
import { contextKey, type ChatContextEntry, type ChatContextItem } from '@ramu/shared/chat/chatContext'
import { threadBoard, threadBoardCounts } from '@ramu/shared/chat/threadBoard'
import type { Task } from '@ramu/shared/types'
import { ProjectIcon } from '@/components/project-icon'
import { ProjectMark } from '@/components/project-mark'
import { FolderClosed, Info, Layers, ListTree } from '@/icons'
import { t, useLanguage } from '../../i18n'
import { useChatWork } from '../../work/useChatWork'
import { useComputers } from '../../workspace/computers'
import { useHost } from '../../workspace/HostProvider'
import { workHosts } from '../../workspace/useWorkContents'
import { contextQuery, doneCountQuery } from './hoverCardData'
import { CardGroup, CardPath, CardRow, CardText, CardTitle, RowCard } from './HoverCardParts'

/** How much of a project's context the card lists; the rest is a count. */
const CONTEXT_SHOWN = 4

type CardProps = {
  task: Task
  offline: boolean
  viewOnly: boolean
  /** Runs before anything the card opens, to put the card away. */
  onAct: () => void
  /** Each left out where it cannot be done from here. */
  onPin?: () => void
  onThreads?: () => void
  onFiles?: (item: ChatContextItem) => void
  onContext?: () => void
  onDetails?: () => void
}

/** A project beside its row: how its threads stand, the repositories and folders it was given, and its details. */
export function ProjectHoverCard({ instant, ...props }: CardProps & { instant?: boolean }) {
  return (
    <RowCard instant={instant}>
      <ProjectCardBody {...props} />
    </RowCard>
  )
}

/** Every thread the project started: those this window holds as they stand, and the done ones as their hosts count them. */
function useThreadCounts(task: Task, offline: boolean) {
  const { id: host } = useHost()
  const threads = useChatWork().of(host, task.id)
  const computers = useComputers()?.computers
  const places = workHosts(host, task.id, task, threads, computers)
  const counted = useQueries({
    queries: places.map(({ id, online, scope }) => ({
      ...doneCountQuery(id, scope),
      enabled: online && !(offline && id === host),
    })),
  })
  const sections = threadBoard(threads.map((thread) => thread.task))
  const held = new Set(sections.find(({ group }) => group === 'done')?.threads)
  const done = places.reduce((sum, { id }, index) => {
    const here = threads.filter((thread) => thread.host === id && held.has(thread.task)).length
    // An older host cannot count them, and one out of reach does not answer.
    return sum + Math.max(here, counted[index]?.data ?? 0)
  }, 0)
  return threadBoardCounts(sections, done)
}

function ProjectCardBody({
  task,
  offline,
  viewOnly,
  onAct,
  onPin,
  onThreads,
  onFiles,
  onContext,
  onDetails,
}: CardProps) {
  useLanguage()
  const { id: host } = useHost()
  const counts = useThreadCounts(task, offline)
  const given = viewOnly ? 0 : (task.contextItems ?? 0)
  const context = useQuery({ ...contextQuery(host, task.id), enabled: !!given && !offline })
  // Until it is read, as many rows as the project says it has, so the card keeps its height.
  const entries: (ChatContextEntry | null)[] = context.data ?? Array.from({ length: given }, () => null)
  const more = entries.length - CONTEXT_SHOWN
  const then = (act: (() => void) | undefined) =>
    act &&
    (() => {
      onAct()
      act()
    })
  const states = [
    offline ? t('Offline') : '',
    task.paused ? t('Paused') : '',
    ...counts.map((part) => t(part.text, part.values)),
  ].filter(Boolean)
  const standing = states.length ? states.join(' · ') : t('No threads yet')
  return (
    <>
      <CardGroup>
        <CardTitle
          icon={<ProjectMark task={task} size={14} aria-hidden="true" />}
          title={task.title}
          pinned={!!task.pinnedAt}
          pinLabel={task.pinnedAt ? t('Unpin project') : t('Pin project')}
          onPin={onPin && then(onPin)}
        />
        <CardRow
          icon={<ListTree aria-hidden="true" />}
          name={t('Threads')}
          title={standing}
          onOpen={counts.length ? then(onThreads) : undefined}
        >
          <CardText className="tabular-nums">{standing}</CardText>
        </CardRow>
      </CardGroup>
      {entries.length > 0 && !(offline && !context.data) && (
        <CardGroup>
          {entries
            .slice(0, CONTEXT_SHOWN)
            .map((entry, index) =>
              entry ? (
                <ContextRow key={contextKey(entry)} entry={entry} onOpen={onFiles && then(() => onFiles(entry))} />
              ) : (
                <CardRow key={index}>{null}</CardRow>
              ),
            )}
          {more > 0 && (
            <CardRow icon={<Layers aria-hidden="true" />} name={t('Context')} onOpen={then(onContext)}>
              <CardText className="text-muted-foreground">{t('{0} more', { 0: more })}</CardText>
            </CardRow>
          )}
        </CardGroup>
      )}
      {onDetails && (
        <CardGroup>
          <CardRow icon={<Info aria-hidden="true" />} onOpen={then(onDetails)}>
            <CardText>{t('Project details')}</CardText>
          </CardRow>
        </CardGroup>
      )}
    </>
  )
}

/** One repository or folder of the project's context, which opens its files. */
function ContextRow({ entry, onOpen }: { entry: ChatContextEntry; onOpen?: () => void }) {
  const repository = entry.kind === 'repository'
  return (
    <CardRow
      icon={repository ? <ProjectIcon project={entry} size={14} /> : <FolderClosed aria-hidden="true" />}
      name={repository ? t('Repository') : t('Folder')}
      title={[entry.name, entry.path].filter(Boolean).join('\n')}
      onOpen={onOpen}
    >
      {repository ? <CardText>{entry.name}</CardText> : <CardPath path={entry.path ?? entry.name} />}
    </CardRow>
  )
}
