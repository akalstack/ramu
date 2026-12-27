import { useState, type ReactNode } from 'react'
import { isConversation } from '@ramu/shared/chat/conversations'
import type { RepositoryBinding, Task } from '@ramu/shared/types'
import { folderName } from '@ramu/shared/workspace/hostFolders'
import { placeParts, type PlacePart } from '@ramu/shared/workspace/projectPlace'
import {
  ArrowUpRight,
  Copy,
  Folder,
  FolderOpen,
  FolderInput,
  GitBranch,
  Monitor,
  Network,
  Plus,
  SquareTerminal,
} from '@/icons'
import { notifyError } from '../chat/Notifications'
import { SwitchBranch } from '../git/SwitchBranch'
import { useGitChanges } from '../git/useGitChangeCount'
import { t, useLanguage } from '../i18n'
import { copyText } from '../ipc'
import { errorText } from '../lib/errors'
import { afterMenuCloses, Menu, type MenuEntry } from '../Menu'
import { ChangeFolderDialog } from '../workspace/ChangeFolderDialog'
import { useComputers } from '../workspace/computers'
import { useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { useTerminalPlaces } from '../workspace/terminalPlaces'
import { askThread } from '../workspace/threadScreen'
import { useWorkspace } from '../workspace/workspace'

const CHIP =
  'ghost h-6 min-w-0 max-w-full flex-initial justify-start gap-1.5 rounded-(--radius-s) border-transparent bg-transparent px-1.5 text-caption font-normal text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover aria-expanded:text-foreground'

const row = (key: string, icon: ReactNode, label: string, onSelect: () => void): MenuEntry => ({
  key,
  label: (
    <>
      {icon} <span className="min-w-0 max-w-64 truncate">{label}</span>
    </>
  ),
  onSelect,
})

/** What the row under this thread's message box names; nothing for a project on the only host there is. */
export function usePlaceParts(task: Task | null | undefined): PlacePart[] {
  const hosts = useComputers()?.computers.length ?? 1
  return task ? placeParts(isConversation(task), hosts) : []
}

/**
 * Where an open thread works, as one quiet row under its message box: its folder, its host and its branch. Each opens
 * the menu of what can be done with it, which the thread's own menu then leaves out (`placeRow` in `threadMenu`). A
 * project has no checkout, so it names its host alone; its folder and repositories are in its details.
 */
export function ThreadPlaceRow({ task, parts }: { task: Task; parts: readonly PlacePart[] }) {
  useLanguage()
  return (
    // Without room the folder and the branch give way before the host, whose name is short.
    <div className="-mx-2.5 flex min-w-0 flex-1 items-center gap-0.5" data-thread-place-row="">
      {parts.includes('folder') && <FolderMenu task={task} />}
      {parts.includes('host') && <HostMenu task={task} />}
      {parts.includes('branch') && <BranchMenu task={task} />}
    </div>
  )
}

function FolderMenu({ task }: { task: Task }) {
  const ws = useWorkspace()
  const { isLocal, invoke } = useHost()
  const [changing, setChanging] = useState(false)
  const place = useTerminalPlaces(task.id)[0]
  const project = ws.projectOf(task.id)
  const bindings = ws.bindings[task.id] ?? []
  // Several repositories in one folder have the folder around them, which is known for the repository's own checkout.
  const path = place?.path ?? (task.mode === 'current' ? (project?.root ?? undefined) : undefined)
  const only = place?.path && bindings.find((binding) => binding.cwd === place.path)
  const name = project?.name ?? (path ? folderName(path) : t('Thread folder'))
  const fail = (error: unknown) => notifyError(errorText(error), t('Folder'))
  const items = (): MenuEntry[] => {
    const look = [
      ...(isLocal && only
        ? [
            row('reveal', <FolderOpen size={14} />, t('Reveal in Finder'), () => {
              void invoke('files.reveal', task.id, only.repoId, '').catch(fail)
            }),
          ]
        : []),
      ...(path ? [row('copy-path', <Copy size={14} />, t('Copy path'), () => void copyText(path).catch(fail))] : []),
      row('terminal', <SquareTerminal size={14} />, t('Open terminal here'), () =>
        ws.openView(task.id, { kind: 'terminal', ...place?.view }),
      ),
    ]
    return [
      ...look,
      { key: 'sep', separator: true as const },
      row('change', <FolderInput size={14} />, t('Change folder…'), () => afterMenuCloses(() => setChanging(true))),
    ]
  }
  return (
    <>
      <Menu
        label={path ? `${t('Folder')}: ${path}` : t('Folder')}
        className={CHIP}
        icon={
          <>
            <Folder size={13} className="flex-none" aria-hidden="true" />
            <span className="min-w-0 truncate">{name}</span>
          </>
        }
        items={items}
      />
      {changing && <ChangeFolderDialog task={task} onClose={() => setChanging(false)} />}
    </>
  )
}

function HostMenu({ task }: { task: Task }) {
  const ws = useWorkspace()
  const { id: hostId } = useHost()
  const { select } = useHostSelection()
  const computers = useComputers()?.computers ?? []
  const current = computers.find((computer) => computer.id === hostId)
  const others = computers.filter((computer) => computer.id !== hostId && computer.status === 'connected')
  const Icon = !current || current.local ? Monitor : Network
  const items = (): MenuEntry[] => [
    row('new', <Plus size={14} />, t('New thread'), () =>
      ws.newTask(isConversation(task) ? undefined : task.projectId),
    ),
    ...(others.length
      ? [
          {
            key: 'new-on',
            label: (
              <>
                <Network size={14} /> {t('New thread on')}
              </>
            ),
            submenu: others.map((computer) =>
              row(computer.id, <Network size={14} />, computer.name, () => select(computer.id, { kind: 'new' })),
            ),
          },
        ]
      : []),
    ...(others.length
      ? [
          { key: 'sep', separator: true as const },
          row('continue', <ArrowUpRight size={14} />, t('Continue on another host…'), () =>
            afterMenuCloses(() => askThread(task.id, 'continue-host')),
          ),
        ]
      : []),
  ]
  return (
    <Menu
      label={`${t('Host')}: ${current?.name ?? t('This computer')}`}
      // The host keeps its name while the longer folder and branch are cut.
      className={`${CHIP} [flex-shrink:0.25]!`}
      icon={
        <>
          <Icon size={13} className="flex-none" aria-hidden="true" />
          <span className="min-w-0 truncate">{current?.name ?? t('This computer')}</span>
        </>
      }
      items={items}
    />
  )
}

function BranchMenu({ task }: { task: Task }) {
  const ws = useWorkspace()
  const [switching, setSwitching] = useState<RepositoryBinding | null>(null)
  const repositories = (ws.bindings[task.id] ?? []).filter(
    (binding) => binding.setupState === 'ready' && !binding.folderOnly && !binding.notGit,
  )
  const changes = useGitChanges(task.id, repositories)
  const branch = changes.branch ?? task.branch
  if (!repositories.length) return null
  const several = repositories.length > 1
  const items = (): MenuEntry[] => [
    ...repositories.map((binding) =>
      row(
        `switch-${binding.repoId}`,
        <GitBranch size={14} />,
        several ? t('Switch branch in {0}…', { 0: binding.repoName }) : t('Switch branch…'),
        () => afterMenuCloses(() => setSwitching(binding)),
      ),
    ),
    ...(branch
      ? [
          row('copy-branch', <Copy size={14} />, t('Copy branch name'), () => {
            void copyText(branch).catch((error) => notifyError(errorText(error), t('Branch')))
          }),
        ]
      : []),
  ]
  return (
    <>
      <Menu
        label={`${t('Branch')}: ${branch ?? t('Detached HEAD')}`}
        className={CHIP}
        icon={
          <>
            <GitBranch size={13} className="flex-none" aria-hidden="true" />
            <span className="min-w-0 truncate">{branch ?? t('Detached HEAD')}</span>
          </>
        }
        items={items}
      />
      {switching && <SwitchBranch taskId={task.id} binding={switching} onClose={() => setSwitching(null)} />}
    </>
  )
}
