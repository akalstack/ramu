import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  AppWindow,
  Archive,
  CircleCheck,
  Ellipsis,
  FolderOpen,
  FolderSearch,
  GitBranch,
  Link2,
  Pencil,
  Route,
  SquarePen,
  GitMerge,
  Target,
  UsersRound,
  X,
} from '@/icons'
import { isRamuChat } from '@ramu/shared/workThreads'
import type { Project } from '@ramu/shared/types'
import { usePageIndex } from '../pages/pageIndex'
import { openPage } from '../pages/openPage'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { VIEW_ONLY_WRITE_NOTICE } from '../composer/viewerAccess'
import { animateThreadListChange } from './threadListMotion'
import { offerThreadUndo } from '../sidebar/projects/threadUndo'
import { t, useLanguage } from '../i18n'
import { invoke } from '../ipc'
import { pickHostFolder } from './addProject'
import { afterMenuCloses, Dialog, Menu, type MenuEntry } from '../Menu'
import { errorText } from './TaskPane'
import { notifyError } from '../chat/Notifications'
import { useWorkspace } from './workspace'
import { ProjectRoutingDialog } from '../sidebar/projects/ProjectRoutingDialog'
import { CiSetupDialog } from '../sidebar/projects/CiSetup'
import { useTopicForProject } from '../ramu/TopicTabs'
import { openDelivery } from '../live/DeliveryDialogs'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { useHost } from './HostProvider'
import { refreshIdentities, useIdentities, useProjectIdentity } from './identities'
import { Input } from '../components/desktop-input'

/**
 * The open project's menu beside its name in the title bar: open it, start a thread in it, and set it up. The sidebar
 * lists every project's threads by state, so the project's own actions live with the project switcher.
 */
export function ProjectActions({ project }: { project: Project }) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const { viewOnly, canWrite } = useHostWriteAccess()
  const topicForProject = useTopicForProject()
  const identity = useProjectIdentity(host.id, project.id)
  const identities = useIdentities(host.id)
  // Artifacts made for this project, found from its menu as well as from Artifacts.
  const projectPages = [...usePageIndex().pages.values()].filter((page) => page.projectId === project.id)
  const repos = ws.repos[project.id] ?? []
  const all = ws.tasks.filter((task) => task.projectId === project.id)
  // Archive threads acts on the project's open threads; pinned and done ones stay.
  const open = all.filter((task) => task.status !== 'archived' && !task.doneAt && !task.pinnedAt && !isRamuChat(task))
  const [renaming, setRenaming] = useState(false)
  const [routing, setRouting] = useState(false)
  const [settingUpCi, setSettingUpCi] = useState(false)
  // A project nobody chose a delivery for shows a dot on Delivery…, once a few minutes at most.
  const delivery = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'ship.project', project.id),
    queryFn: () => queryInvokerFor(host.id)('ship.project', project.id),
    staleTime: 5 * 60_000,
    retry: false,
    enabled: !viewOnly,
  })
  const undecided = delivery.data?.decided === false
  const [removing, setRemoving] = useState(false)
  const [removeBusy, setRemoveBusy] = useState(false)
  const [removeError, setRemoveError] = useState<string | null>(null)

  const connect = async () => {
    if (!canWrite()) return
    try {
      // The native folder picker runs on this machine; another host's folders are picked from that host.
      const dir = host.isLocal ? await invoke('repos.pick', 'repository') : await pickHostFolder(host.id)
      if (!dir || !canWrite()) return
      await host.invoke('repos.add', project.id, dir)
      await ws.refresh()
    } catch (e) {
      notifyError(errorText(e), t('Connect a repository…'))
    }
  }

  const act = async (fn: () => Promise<unknown>, title: string): Promise<boolean> => {
    if (!canWrite()) return false
    try {
      await animateThreadListChange(async () => {
        if (!canWrite()) return
        await fn()
        await ws.refresh()
      })
      return true
    } catch (e) {
      notifyError(errorText(e), title)
      return false
    }
  }

  // A dialog opened while the menu is still closing would close with it.
  const later = (show: () => void) => () => {
    if (canWrite()) afterMenuCloses(show)
  }

  const items: MenuEntry[] = [
    {
      key: 'open',
      label: (
        <>
          <FolderOpen size={14} /> {t('Open project')}
        </>
      ),
      onSelect: () => ws.openProject(project.id),
    },
    {
      key: 'new',
      label: (
        <>
          <SquarePen size={14} /> {t('New thread')}
        </>
      ),
      onSelect: () => ws.newTask(project.id),
    },
    { key: 'sep0', separator: true },
    {
      key: 'rename',
      label: (
        <>
          <Pencil size={14} /> {t(' Rename')}
        </>
      ),
      onSelect: later(() => setRenaming(true)),
    },
    {
      key: 'routing',
      label: (
        <>
          <Route size={14} /> {t(' Names for Auto…')}
        </>
      ),
      onSelect: later(() => setRouting(true)),
    },
    ...(projectPages.length
      ? [
          {
            key: 'artifacts',
            label: (
              <>
                <AppWindow size={14} /> {t(' Artifacts')}
              </>
            ),
            submenu: projectPages.map((page) => ({
              key: page.id,
              label: `${page.icon} ${page.title}`,
              onSelect: () => openPage(page.id, host.id),
            })),
          } as MenuEntry,
        ]
      : []),
    ...(identity && identities
      ? [
          {
            key: 'identity',
            label: (
              <>
                <UsersRound size={14} /> {t(' Identity')}
              </>
            ),
            submenu: [
              ...identities.settings.identities.map((entry) => ({
                key: entry.id,
                label: entry.id === identity.identityId ? `✓ ${entry.name}` : entry.name,
                onSelect: () =>
                  void act(async () => {
                    await host.invoke('identities.pin', project.id, entry.id)
                    await refreshIdentities(host.id)
                  }, t(' Identity')),
              })),
              ...(identity.reason === 'pinned'
                ? [
                    {
                      key: 'rules',
                      label: t('Follow its rules'),
                      onSelect: () =>
                        void act(async () => {
                          await host.invoke('identities.pin', project.id, null)
                          await refreshIdentities(host.id)
                        }, t(' Identity')),
                    },
                  ]
                : []),
            ],
          } as MenuEntry,
        ]
      : []),
    {
      // Every project delivers its threads' work somehow, live app or not, so it stays here as well as on the Live card.
      key: 'delivery',
      label: (
        <>
          <GitMerge size={14} /> {t(' Delivery…')}
          {undecided && (
            <span
              className="ml-auto size-1.5 flex-none rounded-full bg-brand"
              role="img"
              aria-label={t('Not chosen yet')}
            />
          )}
        </>
      ),
      onSelect: later(() => openDelivery(host.id, project.id, project.name)),
    },
    {
      key: 'ci',
      label: (
        <>
          <CircleCheck size={14} /> {t(' Set up CI…')}
        </>
      ),
      onSelect: later(() => setSettingUpCi(true)),
    },
    { key: 'sep1', separator: true },
    {
      key: 'connect',
      label: (
        <>
          <Link2 size={14} /> {t(' Connect a repository…')}
        </>
      ),
      onSelect: () => void connect(),
    },
    {
      key: 'reveal',
      disabled: !host.isLocal,
      label: (
        <>
          <FolderSearch size={14} /> {t(' Reveal in Finder')}
        </>
      ),
      onSelect: () => void act(() => host.invoke('projects.reveal', project.id), t(' Reveal in Finder')),
    },
    ...(repos.length > 1
      ? [
          {
            key: 'repos',
            label: (
              <>
                <GitBranch size={14} /> {t(' Repositories')}
              </>
            ),
            submenu: repos.map((repo) => ({
              key: repo.id,
              label: (
                <>
                  <span className="max-w-[220px] min-w-0 flex-1 truncate">{repo.name}</span>
                  <span className="ml-auto shrink-0 text-muted-foreground">{t('Disconnect')}</span>
                </>
              ),
              onSelect: () => void act(() => host.invoke('repos.remove', repo.id), t(' Repositories')),
            })),
          } as MenuEntry,
        ]
      : []),
    { key: 'sep2', separator: true },
    {
      key: 'topic',
      label: (
        <>
          <Target size={14} /> {t('Start a topic for this project')}
        </>
      ),
      onSelect: () => topicForProject(project.id, project.name),
    },
    {
      key: 'archive',
      label: (
        <>
          <Archive size={14} /> {t(' Archive threads')}
        </>
      ),
      disabled: open.length === 0,
      onSelect: () =>
        void (async () => {
          const archived: string[] = []
          const finished = await act(async () => {
            for (const task of open) {
              if (!canWrite()) return
              await host.invoke('tasks.archive', task.id, true)
              archived.push(task.id)
              ws.forgetTask(task.id)
            }
          }, t(' Archive threads'))
          if (finished && archived.length)
            offerThreadUndo('archived', archived.length, () =>
              act(async () => {
                for (const id of archived) await host.invoke('tasks.archive', id, false)
              }, t(' Archive threads')),
            )
        })(),
    },
    { key: 'sep3', separator: true },
    {
      key: 'remove',
      danger: true,
      label: (
        <>
          <X size={14} /> {t(' Remove project')}
        </>
      ),
      onSelect: () => afterMenuCloses(() => setRemoving(true)),
    },
  ]

  return (
    <>
      <Menu
        label={t('Project actions')}
        align="end"
        icon={<Ellipsis size={14} />}
        items={viewOnly ? items.filter((entry) => entry.key === 'open' || entry.key === 'new') : items}
      />
      {renaming && (
        <RenameProjectDialog
          name={project.name}
          readOnly={viewOnly}
          onCancel={() => setRenaming(false)}
          onSave={(name) => {
            setRenaming(false)
            if (name && name !== project.name)
              void act(() => host.invoke('projects.rename', project.id, name), t(' Rename'))
          }}
        />
      )}
      {routing && (
        <ProjectRoutingDialog
          project={project}
          readOnly={viewOnly}
          onSave={async (aliases, description) => {
            if (!canWrite()) throw new Error(t(VIEW_ONLY_WRITE_NOTICE))
            await host.invoke('projects.setRouting', project.id, aliases, description)
            await ws.refresh()
          }}
          onClose={() => setRouting(false)}
        />
      )}
      {settingUpCi && <CiSetupDialog project={project} repos={repos} onClose={() => setSettingUpCi(false)} />}
      {removing && (
        <Dialog
          title={t('Remove “{0}”?', { 0: project.name })}
          confirmLabel={t('Remove project')}
          confirmDisabled={viewOnly}
          danger
          busy={removeBusy}
          error={removeError}
          onCancel={() => {
            setRemoving(false)
            setRemoveError(null)
          }}
          onConfirm={() =>
            void (async () => {
              if (!canWrite()) return
              setRemoveBusy(true)
              setRemoveError(null)
              try {
                await animateThreadListChange(async () => {
                  await host.invoke('projects.remove', project.id, { deleteThreads: true })
                  await ws.refresh()
                })
                for (const task of all) ws.forgetTask(task.id)
                setRemoving(false)
              } catch (e) {
                setRemoveError(errorText(e))
              } finally {
                setRemoveBusy(false)
              }
            })()
          }
        >
          <p>
            {t(
              'Its threads, archived ones included, are deleted with their agent transcripts, and their running agents and commands stop. Folders, worktrees and branches on the host stay.',
            )}
          </p>
        </Dialog>
      )}
    </>
  )
}

/** Renames the project: its name was edited in place on the sidebar's project row, which the sidebar no longer has. */
function RenameProjectDialog({
  name,
  readOnly,
  onCancel,
  onSave,
}: {
  name: string
  readOnly: boolean
  onCancel: () => void
  onSave: (name: string) => void
}) {
  useLanguage()
  const [value, setValue] = useState(name)
  const save = () => onSave(value.trim())
  return (
    <Dialog
      title={t('Rename project')}
      confirmLabel={t('Rename')}
      confirmDisabled={readOnly || !value.trim()}
      onConfirm={save}
      onCancel={onCancel}
    >
      <Input
        autoFocus
        readOnly={readOnly}
        aria-label={t('Project name')}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && value.trim() && !readOnly) save()
        }}
      />
    </Dialog>
  )
}
