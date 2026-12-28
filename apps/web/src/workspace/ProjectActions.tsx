import { useState } from 'react'
import {
  AppWindow,
  Archive,
  ArrowDown,
  ArrowUp,
  Ellipsis,
  FolderGit2,
  FolderSearch,
  FolderTree,
  GitBranch,
  Image,
  ListTree,
  Pencil,
  Play,
  Route,
  MessagesSquarePlus,
  UsersRound,
  X,
} from '@/icons'
import type { Project, Repository } from '@ramu/shared/types'
import type { RepositoryUse } from '@ramu/shared/workspace/repositoryRemoval'
import { moveProject } from '@ramu/shared/workspace/projectOrder'
import { usePageIndex } from '../pages/pageIndex'
import { openPage } from '../pages/openPage'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { VIEW_ONLY_WRITE_NOTICE } from '../composer/viewerAccess'
import { animateThreadListChange } from './threadListMotion'
import { offerThreadUndo } from '../sidebar/projects/threadUndo'
import { t, useLanguage } from '../i18n'
import { afterMenuCloses, Dialog, Menu, type MenuEntry } from '../Menu'
import { showThreads } from '../sidebar/threadFilters'
import { errorText } from './TaskPane'
import { ManageActionsDialog } from '../WindowActions'
import { notifyError } from '../chat/Notifications'
import { revealLabel } from '../lib/systemNames'
import { useWorkspace } from './workspace'
import { WorktreeManager } from './WorktreeManager'
import { openWorktreeManager } from './WorktreeManagerHost'
import { ProjectRoutingDialog } from '../sidebar/projects/ProjectRoutingDialog'
import { useHost } from './HostProvider'
import { useHostSelection } from './HostSelection'
import { refreshIdentities, useIdentities, useProjectIdentity } from './identities'
import { Input } from '../components/desktop-input'
import { removeProject, removeProjectNotice } from './removeProject'
import { DisconnectRepositoryDialog, readRepositoryUses } from './DisconnectRepositoryDialog'
import { ProjectIconDialog } from './ProjectIconDialog'
import { refreshProjectIcons, useProjectIcons } from '../components/project-icon'

/** The title bar's project menu, for the thread on screen's project (or the one a new thread is being written in). */
export function OpenProjectActions() {
  const ws = useWorkspace()
  const active = ws.ui.activeTaskId
  const project = active ? ws.projectOf(active) : ws.projects.find((entry) => entry.id === ws.composing)
  return project ? <ProjectActions project={project} /> : null
}

/**
 * The open project's menu in the title bar: start a thread in it, show its files, and set it up. The sidebar lists every
 * project's threads by state, so the project's own actions live here.
 */
export function ProjectActions({ project }: { project: Project }) {
  useLanguage()
  const menu = useProjectMenu(project, { manageWorktrees: openWorktreeManager })
  return (
    <>
      <Menu label={t('Repository actions')} align="end" icon={<Ellipsis size={14} />} items={menu.items} />
      {menu.dialogs}
    </>
  )
}

/** What a view-only device can do with a project: look at it. */
const VIEW_ONLY_ENTRIES = ['new', 'files', 'threads', 'worktrees']

/**
 * A project's menu entries and the dialogs they open, on the host of the nearest store: the one menu behind the title
 * bar's ⋯ and each row of Settings → Projects. `leave` runs an entry that shows the project or one of its threads, so
 * Settings can close first. `manageWorktrees` lists its worktrees elsewhere than among the menu's own dialogs.
 */
export function useProjectMenu(
  project: Project,
  {
    leave = (go) => go(),
    manageWorktrees,
  }: { leave?: (go: () => void) => void; manageWorktrees?: (project: Project) => void } = {},
) {
  const ws = useWorkspace()
  const host = useHost()
  const { activeHost, select } = useHostSelection()
  /** Shows something in the project's own store, bringing its host on screen when the window shows another. */
  const go = (show: () => void) =>
    leave(() => {
      show()
      if (host.id !== activeHost) select(host.id, { kind: 'host' })
    })
  const { viewOnly, canWrite } = useHostWriteAccess()
  const identity = useProjectIdentity(host.id, project.id)
  const identities = useIdentities(host.id)
  // Artifacts made for this project, found from its menu as well as from Artifacts.
  const projectPages = [...usePageIndex().pages.values()].filter((page) => page.projectId === project.id)
  const repos = ws.repos[project.id] ?? []
  // Archive threads acts on the project's open threads; pinned and done ones stay.
  const open = ws.tasks.filter(
    (task) => task.projectId === project.id && task.status !== 'archived' && !task.doneAt && !task.pinnedAt,
  )
  const [renaming, setRenaming] = useState(false)
  const [routing, setRouting] = useState(false)
  const [changingIcon, setChangingIcon] = useState(false)
  const icon = useProjectIcons()?.[project.id]
  const [removing, setRemoving] = useState(false)
  const [disconnecting, setDisconnecting] = useState<{ repo: Repository; uses: RepositoryUse[] } | null>(null)
  const [commands, setCommands] = useState(false)
  const [managing, setManaging] = useState(false)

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

  /** Disconnects at once a repository nothing else uses; threads with a copy of it are shown and asked about first. */
  const disconnect = async (repo: Repository) => {
    if (!canWrite()) return
    let uses: RepositoryUse[]
    try {
      uses = await readRepositoryUses(host.invoke, repo.id)
    } catch (e) {
      notifyError(errorText(e), t(' Repositories'))
      return
    }
    if (uses.length) setDisconnecting({ repo, uses })
    else await act(() => host.invoke('repos.remove', repo.id), t(' Repositories'))
  }

  // A dialog opened while the menu is still closing would close with it.
  const later = (show: () => void) => () => {
    if (canWrite()) afterMenuCloses(show)
  }

  // The host's project order, which the project switcher, Settings and the phone follow.
  const order = ws.projects.map((entry) => entry.id)
  const moves = ([-1, 1] as const).flatMap((by): MenuEntry[] => {
    const next = moveProject(order, project.id, by)
    const label = by < 0 ? t('Move up') : t('Move down')
    return next
      ? [
          {
            key: by < 0 ? 'move-up' : 'move-down',
            label: (
              <>
                {by < 0 ? <ArrowUp size={14} /> : <ArrowDown size={14} />} {label}
              </>
            ),
            onSelect: () => void act(() => host.invoke('projects.reorder', next), label),
          },
        ]
      : []
  })
  const items: MenuEntry[] = [
    {
      key: 'new',
      label: (
        <>
          <MessagesSquarePlus size={14} /> {t('New thread')}
        </>
      ),
      onSelect: () => go(() => ws.newTask(project.id)),
    },
    {
      key: 'files',
      label: (
        <>
          <FolderTree size={14} /> {t('Show in Files')}
        </>
      ),
      onSelect: () => go(() => ws.openProject(project.id)),
    },
    {
      key: 'threads',
      label: (
        <>
          <ListTree size={14} /> {t('Show its threads')}
        </>
      ),
      onSelect: () => leave(() => showThreads({ project: project.name, host: host.id })),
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
      key: 'icon',
      label: (
        <>
          <Image size={14} /> {t(' Icon')}
        </>
      ),
      submenu: [
        { key: 'change', label: t('Change icon…'), onSelect: later(() => setChangingIcon(true)) },
        {
          key: 'detected',
          label: t('Use detected icon'),
          disabled: icon?.source === 'detected' || icon?.source === 'none',
          onSelect: () =>
            void act(async () => {
              await host.invoke('projects.setIcon', project.id, { kind: 'detected' })
              await refreshProjectIcons(host.id)
            }, t('Use detected icon')),
        },
        {
          key: 'initials',
          label: t('Use initials'),
          disabled: icon?.source === 'initials',
          onSelect: () =>
            void act(async () => {
              await host.invoke('projects.setIcon', project.id, { kind: 'initials' })
              await refreshProjectIcons(host.id)
            }, t('Use initials')),
        },
      ],
    } as MenuEntry,
    {
      key: 'routing',
      label: (
        <>
          <Route size={14} /> {t('Names for Choose for me…')}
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
              pick: true,
              onSelect: () => leave(() => openPage(page.id, host.id)),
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
    { key: 'sep1', separator: true },
    // Finder shows only this computer's disk; Show in Explorer shows the project's folder on any host.
    ...(host.isLocal
      ? [
          {
            key: 'reveal',
            label: (
              <>
                <FolderSearch size={14} /> {revealLabel()}
              </>
            ),
            onSelect: () => void act(() => host.invoke('projects.reveal', project.id), revealLabel()),
          },
        ]
      : []),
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
              pick: true,
              onSelect: () => void disconnect(repo),
            })),
          } as MenuEntry,
        ]
      : []),
    ...(repos.length
      ? [
          {
            key: 'worktrees',
            label: (
              <>
                <FolderGit2 size={14} /> {t('Manage worktrees…')}
              </>
            ),
            onSelect: () => afterMenuCloses(() => (manageWorktrees ? manageWorktrees(project) : setManaging(true))),
          },
        ]
      : []),
    {
      key: 'commands',
      label: (
        <>
          <Play size={14} /> {t('Saved commands…')}
        </>
      ),
      onSelect: () => afterMenuCloses(() => setCommands(true)),
    },
    { key: 'sep2', separator: true },
    ...moves,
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
          <X size={14} /> {t('Remove repository')}
        </>
      ),
      onSelect: () => afterMenuCloses(() => setRemoving(true)),
    },
  ]

  const dialogs = (
    <>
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
      {changingIcon && (
        <ProjectIconDialog project={project} readOnly={viewOnly} onClose={() => setChangingIcon(false)} />
      )}
      {managing && <WorktreeManager project={project} go={go} onClose={() => setManaging(false)} />}
      {commands && <ManageActionsDialog projectId={project.id} onClose={() => setCommands(false)} />}
      {disconnecting && (
        <DisconnectRepositoryDialog
          key={disconnecting.repo.id}
          {...disconnecting}
          openThread={(taskId) => {
            setDisconnecting(null)
            go(() => ws.openTask(taskId))
          }}
          onClose={() => setDisconnecting(null)}
        />
      )}
      {removing && <RemoveProjectDialog project={project} onClose={() => setRemoving(false)} />}
    </>
  )
  return {
    items: viewOnly ? items.filter((entry) => VIEW_ONLY_ENTRIES.includes(entry.key)) : items,
    dialogs,
  }
}

/** Confirms removing a project from Ramu, saying what goes with it and what stays on the host. */
function RemoveProjectDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const { viewOnly, canWrite } = useHostWriteAccess()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <Dialog
      title={t('Remove “{0}” from Ramu?', { 0: project.name })}
      confirmLabel={t('Remove repository')}
      confirmDisabled={viewOnly}
      danger
      busy={busy}
      error={error}
      onCancel={onClose}
      onConfirm={() =>
        void (async () => {
          if (!canWrite()) return
          setBusy(true)
          setError(null)
          try {
            await animateThreadListChange(() => removeProject(host.invoke, ws, project.id))
            onClose()
          } catch (e) {
            setError(errorText(e))
          } finally {
            setBusy(false)
          }
        })()
      }
    >
      {removeProjectNotice().map((line) => (
        <p key={line}>{line}</p>
      ))}
    </Dialog>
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
      title={t('Rename repository')}
      confirmLabel={t('Rename')}
      confirmDisabled={readOnly || !value.trim()}
      onConfirm={save}
      onCancel={onCancel}
    >
      <Input
        autoFocus
        readOnly={readOnly}
        aria-label={t('Repository name')}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && value.trim() && !readOnly) save()
        }}
      />
    </Dialog>
  )
}
