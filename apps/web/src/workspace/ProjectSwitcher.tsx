import { WorktreeManager } from './WorktreeManager'
import { type Project } from '@ramu/shared/types'
import { t, useLanguage } from '../i18n'
import { ChevronDown, GitBranch, Settings2 } from '@/icons'
import { useEffect, useRef, useState } from 'react'
import { Menu, type MenuEntry } from '../Menu'
import { projectCtx, worktreeCtx, useWorkspace } from './workspace'
import { worktreeMatches } from './workspaceModel'
import { SearchInput } from '../SearchInput'
import { MiddleCut } from '@/components/middle-cut'
import { hostStorageFor, type HostStorage } from '../hostStorage'
import { useHost } from './HostProvider'

function readLocations(hostStorage: HostStorage): {
  projects: Record<string, string>
  workspaces: Record<string, string>
} {
  try {
    const value = JSON.parse(hostStorage.getItem('ramu.navigation-locations') ?? '{}')
    const strings = (entries: unknown): Record<string, string> =>
      entries && typeof entries === 'object' && !Array.isArray(entries)
        ? Object.fromEntries(Object.entries(entries).filter(([, entry]) => typeof entry === 'string'))
        : {}
    return { projects: strings(value?.projects), workspaces: strings(value?.workspaces) }
  } catch {
    return { projects: {}, workspaces: {} }
  }
}

/**
 * Remembers the last thread open in each project and checkout, so switching checkout in the status bar returns to the
 * thread that was open there. Renders nothing; it stays mounted with the title bar.
 */
export function NavigationMemory() {
  const hostStorage = hostStorageFor(useHost().id)
  const ws = useWorkspace()
  const active = ws.ui.activeTaskId
  const project = active ? ws.projectOf(active) : undefined
  const workspace = active ? ws.workspaceOf(active) : null
  const [locations] = useState(() => readLocations(hostStorage))
  const lastProject = useRef(locations.projects)
  const lastWorkspace = useRef(locations.workspaces)
  useEffect(() => {
    if (active && project && workspace) {
      lastProject.current[project.id] = active
      lastWorkspace.current[workspace] = active
      try {
        hostStorage.setItem(
          'ramu.navigation-locations',
          JSON.stringify({ projects: lastProject.current, workspaces: lastWorkspace.current }),
        )
      } catch {
        /* Keep navigation memory for this session. */
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [active, project?.id, workspace] by design; the values it reads beyond these are current as of that run
  }, [active, project?.id, workspace])
  return null
}

/**
 * The status bar's checkout label, which also switches between the project's checkout and its worktrees. Worktrees are
 * named after their thread, so the label says only which kind is open and the menu names them.
 */
export function CheckoutSwitcher({ taskId, isolated, path }: { taskId: string; isolated: boolean; path: string }) {
  useLanguage()
  const hostStorage = hostStorageFor(useHost().id)
  const ws = useWorkspace()
  const project = ws.projectOf(taskId)
  const label = isolated ? t('Isolated worktree') : t('Current checkout')
  const [query, setQuery] = useState('')
  // The project it was opened for, so deleting the open thread or the last worktree keeps the dialog and its list.
  const [managing, setManaging] = useState<Project | null>(null)
  const manager = managing && (
    <WorktreeManager
      project={ws.projects.find((entry) => entry.id === managing.id) ?? managing}
      onClose={() => setManaging(null)}
    />
  )
  // Newest first: the worktree just made is the one most often wanted.
  const worktrees = project
    ? ws.workspaces.filter((entry) => entry.projectId === project.id).sort((a, b) => b.createdAt - a.createdAt)
    : []
  if (!project || !worktrees.length)
    return (
      <>
        <span className="status-checkout flex-none text-muted-foreground p-[0_6px_2px]" title={path}>
          {label}
        </span>
        {manager}
      </>
    )
  const workspace = ws.workspaceOf(taskId)
  const open = (context: string) => {
    if (context === workspace) return
    const previous = readLocations(hostStorage).workspaces[context]
    const task = previous ? ws.task(previous) : undefined
    ws.openTask(task && task.status !== 'archived' && ws.projectOf(previous!)?.id === project.id ? previous! : context)
  }
  const choice = (context: string, name: string, branch?: string): MenuEntry => ({
    key: context,
    selected: context === workspace,
    title: [name, branch].filter(Boolean).join('\n'),
    // The menu marks the selected entry itself. A worktree is named after its thread, so its branch goes beneath.
    label: (
      <span className="flex min-w-0 flex-1 flex-col text-left">
        <MiddleCut text={name} />
        {branch && (
          <span className="flex min-w-0 items-center gap-1 text-caption text-muted-foreground">
            <GitBranch size={12} aria-hidden className="flex-none" />
            <MiddleCut text={branch} />
          </span>
        )}
      </span>
    ),
    onSelect: () => {
      setQuery('')
      open(context)
    },
  })
  const wanted = query.trim()
  const matching = worktrees.filter((entry) => worktreeMatches(entry, wanted))
  const items: MenuEntry[] = [
    // A search is for a worktree; the project's own checkout is always the first row otherwise.
    ...(wanted
      ? []
      : ([
          choice(projectCtx(project.id), t('Current checkout')),
          { key: 'separator', separator: true },
          { key: 'heading', heading: t('Worktrees · {0}', { 0: worktrees.length }) },
        ] satisfies MenuEntry[])),
    ...matching.map((entry) => choice(worktreeCtx(entry.id), entry.name, entry.branch)),
    ...(matching.length
      ? []
      : ([{ key: 'empty', label: t('No matching worktrees'), disabled: true }] satisfies MenuEntry[])),
    { key: 'separator-manage', separator: true },
    {
      key: 'manage',
      searchChoice: false,
      label: (
        <>
          <Settings2 size={14} />
          {t('Manage worktrees…')}
        </>
      ),
      onSelect: () => setManaging(project),
    },
  ]
  return (
    <>
      <Menu
        label={t('Switch checkout')}
        onOpen={() => setQuery('')}
        // A project gathers a worktree for every thread that asked for one, so the list is searched like branches are.
        header={
          <div className="sticky top-[-4px] z-2 m-[-4px_-4px_4px] p-2 [border-radius:var(--radius-row)_var(--radius-row)_0_0] [background:color-mix(in_srgb,_var(--raised)_50%,_transparent)] [-webkit-backdrop-filter:blur(20px)] [backdrop-filter:blur(20px)] [&_.search-input_>_input]:h-[30px] [&_.search-input_>_input]:min-h-[30px]">
            <SearchInput
              autoFocus
              aria-label={t('Search worktrees')}
              placeholder={t('Search worktrees…')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        }
        className="status-checkout flex-none gap-1 rounded-(--radius-s) border-0 bg-transparent text-caption text-muted-foreground hover:bg-hover hover:text-muted-foreground"
        menuClassName="w-[300px] max-w-[calc(100vw_-_16px)] max-h-[min(420px,_calc(100vh_-_16px))] overflow-y-auto p-1"
        align="start"
        icon={
          <span className="flex items-center gap-1" title={path}>
            {label}
            <ChevronDown size={12} aria-hidden />
          </span>
        }
        items={items}
      />
      {manager}
    </>
  )
}
