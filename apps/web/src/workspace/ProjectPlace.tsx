import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { isConversation } from '@ramu/shared/chat/conversations'
import { SUMMARY_SHOWN } from '@ramu/shared/chat/threadSummary'
import type { Task } from '@ramu/shared/types'
import { ownFolderNotice, projectNamesHost, type OwnFolder } from '@ramu/shared/workspace/projectPlace'
import { OWN_FOLDER_REPO } from '@ramu/shared/workspace/terminalPlaces'
import { contextEntryName } from '@ramu/shared/workspace/repositoryGroups'
import { Button } from '@/components/desktop-button'
import { ProjectIcon } from '@/components/project-icon'
import { Copy, Ellipsis, Folder, FolderOpen, Layers, Monitor, Network, Plus, SquareTerminal } from '@/icons'
import { openChatContext } from '../chat/openInstructions'
import { notifyError } from '../chat/Notifications'
import { revealLabel } from '../lib/systemNames'
import { StartNotice } from '../composer/StartNotice'
import { useViewOnly } from '../composer/useViewOnly'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { formatCount, t, useLanguage } from '../i18n'
import { copyText } from '../ipc'
import { errorText } from '../lib/errors'
import type { MenuEntry } from '../Menu'
import { useComputers } from './computers'
import { useHost } from './HostProvider'
import { openContextList, openFiles } from './panelOpen'
import { useProjectContext } from './projectContext'
import { setSavedPanelTarget } from './panelTarget'
import { useSummaryActions } from './summaryPane'
import { Row, SplitRow, ViewAllRow } from './summaryParts'
import { useHostRuntime, useWorkspace } from './workspace'

/** How often a folder on a disconnected drive is looked for again, since plugging one in tells Ramu nothing. */
const AWAY_CHECK_MS = 10_000

/** A project's own folder, read again as the host's threads and folders change; undefined for a thread or an older host. */
export function useOwnFolder(task: Task | null | undefined) {
  const { id: host } = useHost()
  const { on } = useHostRuntime()
  const project = !!task && isConversation(task) && task.status !== 'archived'
  const taskId = task?.id ?? ''
  const { data, refetch } = useQuery<OwnFolder>({
    queryKey: ipcQueryKeyOn(host, 'tasks.folder', taskId),
    queryFn: () => queryInvokerFor(host)('tasks.folder', taskId),
    enabled: project,
    // The person puts it back outside Ramu, then comes back to the window.
    refetchOnWindowFocus: 'always',
    refetchInterval: ({ state }) => (state.data?.state === 'away' ? AWAY_CHECK_MS : false),
  })
  useEffect(() => (project ? on('workspace:changed', () => void refetch()) : undefined), [on, project, refetch])
  return { folder: project ? data : undefined, check: () => void refetch() }
}

/** Says above the message box that a project's folder is gone or its drive is not connected; nothing otherwise. */
export function useFolderNotice(task: Task | null | undefined) {
  useLanguage()
  const { folder, check } = useOwnFolder(task)
  const notice = ownFolderNotice(folder)
  return (
    notice && (
      <StartNotice tone="warn" action={{ label: t('Check again'), onSelect: check }}>
        {t(notice.text, notice.values)}
      </StartNotice>
    )
  )
}

/** Opens a project's details (`key`, from `useSummaryActions`) at their top, with the keyboard on the first row that takes it. */
export function showProjectDetails(key: string, setOpen: (open: boolean) => void) {
  setOpen(true)
  // The card is drawn in the next frame.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const row = [...document.querySelectorAll<HTMLElement>('[data-summary-of]')]
        .find((summary) => summary.dataset.summaryOf === key)
        ?.querySelector<HTMLElement>('[data-summary-row] :is(button, [tabindex])')
      row?.focus()
    }),
  )
}

/** The project's own folder: a click opens it in Files, and its menu has what else can be done with it. */
export function ProjectFolderRow({ task }: { task: Task }) {
  useLanguage()
  const { closePopover } = useSummaryActions(task.id)
  const ws = useWorkspace()
  const { id: hostId, isLocal, invoke } = useHost()
  const viewOnly = useViewOnly()
  const { folder } = useOwnFolder(task)
  const path = folder?.path ?? ws.bindings[task.id]?.find((binding) => binding.repoId === OWN_FOLDER_REPO)?.cwd
  const gone = folder?.state === 'missing' ? t('Not there') : folder?.state === 'away' ? t('Not connected') : null
  const icon = <Folder aria-hidden="true" />
  const name = gone ? `${t('Project folder')} · ${gone}` : t('Project folder')
  // A viewer is refused the files by the host.
  if (viewOnly)
    return (
      <Row icon={icon} title={path}>
        <span className="min-w-0 truncate">{name}</span>
      </Row>
    )
  const fail = (error: unknown) => notifyError(errorText(error), t('Folder'))
  const item = (key: string, Icon: typeof Folder, label: string, onSelect: () => void): MenuEntry => ({
    key,
    label: (
      <>
        <Icon size={14} /> {label}
      </>
    ),
    onSelect,
  })
  const open = () => {
    closePopover()
    // Files may be showing a repository; this asks for the project's own folder.
    setSavedPanelTarget(hostId, task.id, null)
    openFiles(ws, task.id)
  }
  return (
    <SplitRow
      icon={icon}
      busy={false}
      title={path ?? t('Project folder')}
      onClick={open}
      menuLabel={t('Project folder')}
      items={[
        item('open', FolderOpen, t('Open'), open),
        ...(isLocal && folder?.state === 'ready'
          ? [
              item('reveal', FolderOpen, revealLabel(), () => {
                void invoke('files.reveal', task.id, OWN_FOLDER_REPO, '').catch(fail)
              }),
            ]
          : []),
        ...(path ? [item('copy-path', Copy, t('Copy path'), () => void copyText(path).catch(fail))] : []),
        item('terminal', SquareTerminal, t('Open terminal here'), () => {
          closePopover()
          ws.openView(task.id, { kind: 'terminal' })
        }),
      ]}
    >
      {name}
    </SplitRow>
  )
}

/** The project's Context: what it was given and what its threads used, a few at most, and the way to change it. */
export function ProjectContextRows({ task }: { task: Task }) {
  useLanguage()
  const { closePopover } = useSummaryActions(task.id)
  const ws = useWorkspace()
  const { id: hostId } = useHost()
  const viewOnly = useViewOnly()
  const { entries, open, add, adding } = useProjectContext(task)
  return (
    <>
      {entries.slice(0, SUMMARY_SHOWN).map((entry) => {
        const go = open(entry)
        const name = contextEntryName(entry)
        return (
          <div key={entry.kind === 'folder' ? entry.id : entry.repository.id} className="flex min-w-0 items-center">
            <Row
              icon={
                entry.kind === 'folder' ? (
                  <Folder aria-hidden="true" />
                ) : (
                  <ProjectIcon project={entry.repository} size={16} />
                )
              }
              title={(entry.kind === 'folder' ? entry.path : entry.repository.root) ?? name}
              className="w-auto flex-1"
              value={entry.used && t('Used by threads')}
              onClick={
                go &&
                (() => {
                  closePopover()
                  go()
                })
              }
            >
              <span className="min-w-0 truncate">{name}</span>
            </Row>
            {entry.used && add && (
              <AddToContext
                name={name}
                disabled={adding !== null}
                onClick={() => add(entry.kind === 'repository' ? entry.repository : entry)}
              />
            )}
          </div>
        )
      })}
      {entries.length > SUMMARY_SHOWN && (
        <ViewAllRow
          icon={<Ellipsis aria-hidden="true" />}
          total={formatCount(entries.length)}
          onClick={() => {
            closePopover()
            openContextList(ws, task.id)
          }}
        />
      )}
      {!viewOnly && task.contextItems !== undefined && (
        <Row quiet icon={<Layers aria-hidden="true" />} onClick={() => openChatContext({ hostId, taskId: task.id })}>
          {task.contextItems ? t('Edit context') : t('Add context')}
        </Row>
      )}
    </>
  )
}

/** Puts a repository the threads used into the project's Context. */
export const AddToContext = (props: { name: string; disabled: boolean; onClick: () => void }) => {
  const { name, ...button } = props
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      className="mr-1 flex-none"
      aria-label={t('Add {0} to Context', { 0: name })}
      title={t('Add to Context')}
      {...button}
    >
      <Plus />
    </Button>
  )
}

/** The host the project or thread is on, named only when it could be another one or can't be reached. */
export function HostRow() {
  useLanguage()
  const { id } = useHost()
  const computers = useComputers()?.computers ?? []
  const current = computers.find((computer) => computer.id === id)
  if (!projectNamesHost(computers.length, !current || current.status === 'connected')) return null
  const Icon = !current || current.local ? Monitor : Network
  return (
    <Row icon={<Icon aria-hidden="true" />} value={t('Host')}>
      <span className="min-w-0 truncate">{current?.name ?? t('This computer')}</span>
    </Row>
  )
}
