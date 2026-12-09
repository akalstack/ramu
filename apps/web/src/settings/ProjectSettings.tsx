import { useState, type ReactNode } from 'react'
import { ProjectIcon } from '../components/project-icon'
import { moveProject } from '@ramu/shared/workspace/projectOrder'
import type { SettingsMenuId } from '@ramu/shared/settingsMenu'
import { ArrowDown, ArrowUp, Ellipsis, FolderPlus, ListTree, Sparkles, SquareTerminal } from '@/icons'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import { t, useLanguage } from '../i18n'
import { Dialog, Menu, type MenuEntry } from '../Menu'
import { ownHostId } from '../hosts'
import { errorText } from '../lib/errors'
import { ipcQueryKeyOn, queryClient } from '../dataQueries'
import { VIEW_ONLY_WRITE_NOTICE } from '../composer/viewerAccess'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { newProjectRequest } from '../composer/newProjectDraft'
import { askDelivery } from '../live/DeliveryDialogs'
import { showThreads } from '../sidebar/threadFilters'
import { ManageActionsDialog } from '../WindowActions'
import { useAddProject } from '../workspace/addProject'
import { StatusDot, statusText, useComputers } from '../workspace/computers'
import { HostContent } from '../workspace/HostContent'
import { useHost } from '../workspace/HostProvider'
import { useHostOverviews } from '../workspace/hostOverview'
import { ProjectParentField, useProjectParent } from '../workspace/ProjectParentField'
import { useProjectMenu } from '../workspace/ProjectActions'
import { useWorkspace } from '../workspace/workspace'
import { SettingsCard, SettingsCardList, SettingsEmpty, SettingsSectionHead, usePaged } from './cards'
import { SETTINGS_FORM_CLASS } from './constants'
import { projectHosts, projectRows, type ProjectHost, type ProjectRow } from './projectList'

/**
 * Settings → Projects: every project on every linked host, grouped by host with this one first, each with its folder,
 * repositories and open threads and the same menu as the project's own. A host that is not connected shows its last
 * known projects, read only. `onLeave` closes Settings before an entry that moves to a project or its threads.
 */
export function ProjectSettings({
  onLeave,
  onOpen,
}: {
  onLeave?: () => void
  onOpen: (section: SettingsMenuId, title: string) => void
}) {
  useLanguage()
  const computers = useComputers()
  const hosts = computers
    ? projectHosts(computers.computers, computers.current)
    : [{ id: ownHostId(), name: t('This host'), status: 'connected' as const, current: true, readOnly: false }]
  return (
    <div className={SETTINGS_FORM_CLASS}>
      <p className="muted text-muted-foreground">
        {t(
          'Each project is a folder on one host. Agents see its name, other names and description when they choose where to work. Removing a project never deletes its files.',
        )}
      </p>
      {hosts.map((host) =>
        host.readOnly ? (
          <OfflineHostProjects key={host.id} host={host} />
        ) : (
          <HostContent
            key={host.id}
            host={host.id}
            fallback={
              <>
                <HostHead host={host} />
                <SettingsEmpty>{t('Loading projects…')}</SettingsEmpty>
              </>
            }
          >
            <HostProjects host={host} onLeave={onLeave} />
          </HostContent>
        ),
      )}
      <SettingsSectionHead title={t('Shared by every project')} />
      <SettingsRow>
        <SettingsLabel
          title={t('Checkout and branches')}
          help={t(
            'New threads use the defaults in Git. A project’s ramu.json can set its own checkout, branch names and commit style, and its test and build commands.',
          )}
        />
        <Button variant="secondary" size="sm" onClick={() => onOpen('git', 'Default workspace for new threads')}>
          {t('Open Git')}
        </Button>
      </SettingsRow>
      <SettingsRow>
        <SettingsLabel
          title={t('Project rules')}
          help={t('Rules that apply to one project, and environment variables, are in Rules and environment.')}
        />
        <Button variant="secondary" size="sm" onClick={() => onOpen('agent-setup', 'Rules')}>
          {t('Open rules')}
        </Button>
      </SettingsRow>
    </div>
  )
}

/** A host's name over its projects, with whether it is this one, its state while not connected, and `action`. */
function HostHead({ host, action }: { host: ProjectHost; action?: ReactNode }) {
  return (
    <SettingsSectionHead
      title={
        <span className="inline-flex min-w-0 items-center gap-2">
          <StatusDot status={host.status} />
          <span className="truncate">{host.name}</span>
          {/* A host nobody named is already called This host. */}
          {host.current && host.name !== t('This host') && <Badge variant="secondary">{t('This host')}</Badge>}
          {host.readOnly && <Badge variant="outline">{statusText(host.status)}</Badge>}
        </span>
      }
      help={host.readOnly ? t('Its projects as last seen, read only until it connects.') : undefined}
      action={action}
    />
  )
}

/** A connected host's projects, read and changed through its store. */
function HostProjects({ host, onLeave }: { host: ProjectHost; onLeave?: () => void }) {
  useLanguage()
  const ws = useWorkspace()
  const { viewOnly } = useHostWriteAccess()
  const addProject = useAddProject(undefined, { stay: true })
  const [creating, setCreating] = useState(false)
  const rows = projectRows(ws.projects, ws.tasks, ws.repos)
  const order = ws.projects.map((project) => project.id)
  const { shown, more } = usePaged(rows)
  return (
    <>
      <HostHead
        host={host}
        action={
          !viewOnly && (
            <span className="flex flex-none items-center gap-1.5">
              <Button variant="secondary" size="sm" disabled={addProject.busy} onClick={() => void addProject.add()}>
                <FolderPlus size={13} />
                {t('Add project…')}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setCreating(true)}>
                <Sparkles size={13} />
                {t('New project…')}
              </Button>
            </span>
          )
        }
      />
      {viewOnly && <p className="muted text-muted-foreground small text-caption">{t(VIEW_ONLY_WRITE_NOTICE)}</p>}
      {rows.length ? (
        <SettingsCardList>
          {shown.map((row) => (
            <ProjectCard key={row.project.id} row={row} order={order} onLeave={onLeave} />
          ))}
        </SettingsCardList>
      ) : (
        <SettingsEmpty>
          {t('No projects on this host yet. Add a folder with a repository in it, or start a new project.')}
        </SettingsEmpty>
      )}
      {more}
      {creating && <NewProjectDialog onClose={() => setCreating(false)} />}
    </>
  )
}

/** A host that is not connected: the projects and threads of its last overview, dimmed and without actions. */
function OfflineHostProjects({ host }: { host: ProjectHost }) {
  useLanguage()
  const [overview] = useHostOverviews([host.id])
  const rows = projectRows(overview?.data?.projects ?? [], overview?.data?.tasks ?? [])
  return (
    <>
      <HostHead host={host} />
      {rows.length ? (
        <SettingsCardList>
          {rows.map((row) => (
            <ProjectCardView key={row.project.id} row={row} className="opacity-60" />
          ))}
        </SettingsCardList>
      ) : (
        <SettingsEmpty>{t('No projects seen on this host yet. They show here once it connects.')}</SettingsEmpty>
      )}
    </>
  )
}

/** One project of a connected host, with the project's menu and Settings' own entries. */
function ProjectCard({ row, order, onLeave }: { row: ProjectRow; order: string[]; onLeave?: () => void }) {
  useLanguage()
  const host = useHost()
  const { project } = row
  const [managingActions, setManagingActions] = useState(false)
  const leave = (go: () => void) => {
    onLeave?.()
    go()
  }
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
            onSelect: () => void menu.act(() => host.invoke('projects.reorder', next), label),
          },
        ]
      : []
  })
  const menu = useProjectMenu(project, {
    leave,
    show: [
      {
        key: 'threads',
        label: (
          <>
            <ListTree size={14} /> {t('Show its threads')}
          </>
        ),
        onSelect: () => leave(() => showThreads({ project: project.name, host: host.id })),
      },
    ],
    manage: [
      { key: 'settings-sep', separator: true },
      {
        key: 'actions',
        label: (
          <>
            <SquareTerminal size={14} /> {t('Manage actions…')}
          </>
        ),
        onSelect: () => setManagingActions(true),
      },
      ...moves,
    ],
  })
  return (
    <>
      <ProjectCardView
        row={row}
        actions={
          <Menu
            label={t('Actions for {0}', { 0: project.name })}
            align="end"
            icon={<Ellipsis size={14} />}
            items={menu.items}
          />
        }
      />
      {menu.dialogs}
      {managingActions && <ManageActionsDialog projectId={project.id} onClose={() => setManagingActions(false)} />}
    </>
  )
}

/** How a project's row reads: its name, a missing folder, its path, repositories, open threads and how agents know it. */
function ProjectCardView({ row, actions, className }: { row: ProjectRow; actions?: ReactNode; className?: string }) {
  const { project } = row
  const repos = row.repos.length > 1 ? row.repos.join(', ') : row.repos.length === 1 ? t('1 repository') : null
  const threads =
    row.openThreads === 0
      ? t('No open threads')
      : row.openThreads === 1
        ? t('1 open thread')
        : t('{0} open threads', { 0: row.openThreads })
  const known = [
    project.aliases?.length ? t('Also called {0}', { 0: project.aliases.join(', ') }) : '',
    project.description ?? '',
  ].filter(Boolean)
  return (
    <SettingsCard
      className={className}
      title={
        <span className="inline-flex min-w-0 items-center gap-2 align-middle">
          <ProjectIcon project={project} size={20} />
          <span className="truncate">{project.name}</span>
        </span>
      }
      badges={row.missing && <Badge variant="destructive">{t('Folder missing')}</Badge>}
      meta={<span title={row.folder ?? undefined}>{row.folder ?? t('No folder')}</span>}
      actions={actions}
    >
      <p className="m-0 truncate text-caption text-muted-foreground">
        {[repos, threads, ...known].filter(Boolean).join(' · ')}
      </p>
    </SettingsCard>
  )
}

/** Creates a named project and starts the first agent thread with the build prompt. */
function NewProjectDialog({ onClose }: { onClose: () => void }) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const { viewOnly, canWrite } = useHostWriteAccess()
  const location = useProjectParent(host.id)
  const [name, setName] = useState('')
  const [brief, setBrief] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const create = async () => {
    if (!name.trim() || !brief.trim() || busy || !canWrite()) return
    setBusy(true)
    setError(null)
    try {
      const { project } = await host.invoke('projects.create', {
        name: name.trim(),
        ...(location.chosen ? { parent: location.chosen } : {}),
      })
      const task = await host.invoke('tasks.create', {
        projectId: project.id,
        title: name.trim(),
        mode: 'current',
        requestId: crypto.randomUUID(),
      })
      const session = await host.invoke(
        'agent.start',
        task.id,
        newProjectRequest({ name: name.trim() }, brief.trim(), null),
        undefined,
        [],
        [],
      )
      await ws.refresh()
      queryClient.setQueryData(ipcQueryKeyOn(host.id, 'agent.get', session.id), session)
      ws.openTask(task.id)
      ws.openView(task.id, { kind: 'agent', sessionId: session.id })
      onClose()
      askDelivery(host.id, project.id)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      title={t('New project')}
      confirmLabel={t('Create project')}
      confirmDisabled={viewOnly || !name.trim() || !brief.trim()}
      busy={busy}
      error={error}
      onCancel={onClose}
      onConfirm={() => void create()}
    >
      <div className="flex flex-col gap-2.5">
        <Input
          autoFocus
          value={name}
          maxLength={100}
          spellCheck={false}
          autoCapitalize="off"
          aria-label={t('Project name')}
          placeholder={t('Project name')}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void create()
          }}
        />
        <Textarea
          value={brief}
          maxLength={20_000}
          aria-label={t('Describe what to build')}
          placeholder={t('Describe what to build')}
          onChange={(event) => setBrief(event.target.value)}
          rows={4}
        />
        <ProjectParentField location={location} disabled={busy} />
        <p className="m-0 text-caption text-muted-foreground">
          {t('The agent asks what it needs and recommends a stack')}
        </p>
      </div>
    </Dialog>
  )
}
