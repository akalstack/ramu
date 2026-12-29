import { useState, type ReactNode } from 'react'
import { isConversation } from '@ramu/shared/chat/conversations'
import type { RepositoryBinding, Task } from '@ramu/shared/types'
import { sameProjectOn } from '@ramu/shared/repositoryIdentity'
import { rowHostName } from '@ramu/shared/hostLabel'
import { folderName } from '@ramu/shared/workspace/hostFolders'
import {
  ArrowUpRight,
  Copy,
  Folder,
  FolderInput,
  FolderOpen,
  GitBranch,
  Layers,
  Monitor,
  Network,
  NewThreadGlyph,
  ProjectGlyph,
  RepositoryGlyph,
  SquareTerminal,
} from '@/icons'
import { MiddleCut } from '@/components/middle-cut'
import { openChatContext } from '../chat/openInstructions'
import { useStartProjectOn } from '../chat/newChat'
import { notifyError } from '../chat/Notifications'
import { revealLabel } from '../lib/systemNames'
import { queryInvokerFor } from '../git/hostQuery'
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
import { publishedStore, useWorkspace } from '../workspace/workspace'
import { openWorktreeManager } from '../workspace/WorktreeManagerHost'

const CHIP =
  'ghost h-6 min-w-0 max-w-full flex-initial justify-start gap-1.5 rounded-(--radius-s) border-transparent bg-transparent px-1.5 text-caption font-normal text-muted-foreground hover:bg-hover hover:text-foreground popup-open:bg-hover popup-open:text-foreground'

/** A name about this long never needs cutting, so its chip keeps its width; 80px holds fewer letters than this. */
const SHORT_NAME = 14
/**
 * The folder and the host: whole up to 220px, and cut no further than 80px of text beside the icon. Before that they
 * go down to the icon, the host first, at the row widths where both would no longer have their least.
 */
const placeChip = (name: string, least: string) =>
  `${CHIP} ${name.length > SHORT_NAME ? `${least} max-w-[220px]` : 'flex-none!'}`
const HOST_LEAST = 'min-w-[113px] @max-[266px]:min-w-[26px]'
const HOST_NAME = 'min-w-0 truncate @max-[266px]:hidden'
const FOLDER_LEAST = 'min-w-[113px] @max-[174px]:min-w-[26px]'
const FOLDER_NAME = 'min-w-0 truncate @max-[174px]:hidden'

const row = (key: string, icon: ReactNode, label: string, onSelect: () => void): MenuEntry => ({
  key,
  label: (
    <>
      {icon} <span className="min-w-0 max-w-64 truncate">{label}</span>
    </>
  ),
  onSelect,
})

/**
 * Where an open thread works, as one quiet row under its message box: its folder, its host and its branch. Each opens
 * the menu of what can be done with it, which the thread's own menu then leaves out (`placeRow` in `threadMenu`).
 */
export function ThreadPlaceRow({ task }: { task: Task }) {
  useLanguage()
  return (
    // Without room the branch gives way first, down to its icon, then the host, then the folder.
    <div
      className="@container -mx-2.5 flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden"
      data-thread-place-row=""
    >
      <FolderMenu task={task} />
      <HostMenu task={task} />
      <BranchMenu task={task} />
    </div>
  )
}

function FolderMenu({ task }: { task: Task }) {
  const ws = useWorkspace()
  const { id: hostId, isLocal, invoke } = useHost()
  const [changing, setChanging] = useState(false)
  const place = useTerminalPlaces(task.id)[0]
  const conversation = isConversation(task)
  const project = ws.projectOf(task.id)
  const bindings = ws.bindings[task.id] ?? []
  // Several repositories in one folder have the folder around them, which is known for the repository's own checkout.
  const path = place?.path ?? (task.mode === 'current' && !conversation ? (project?.root ?? undefined) : undefined)
  const only = place?.path && bindings.find((binding) => binding.cwd === place.path)
  const name = conversation ? t('Project folder') : (project?.name ?? (path ? folderName(path) : t('Thread folder')))
  const fail = (error: unknown) => notifyError(errorText(error), t('Folder'))
  const items = (): MenuEntry[] => {
    const look = [
      ...(isLocal && only
        ? [
            row('reveal', <FolderOpen size={14} />, revealLabel(), () => {
              void invoke('files.reveal', task.id, only.repoId, '').catch(fail)
            }),
          ]
        : []),
      ...(path ? [row('copy-path', <Copy size={14} />, t('Copy path'), () => void copyText(path).catch(fail))] : []),
      row('terminal', <SquareTerminal size={14} />, t('Open terminal here'), () =>
        ws.openView(task.id, { kind: 'terminal', ...place?.view }),
      ),
    ]
    const change = [
      ...(conversation
        ? []
        : [
            row('change', <FolderInput size={14} />, t('Change folder…'), () =>
              afterMenuCloses(() => setChanging(true)),
            ),
          ]),
      ...(!conversation && project && bindings.some((binding) => !binding.folderOnly && !binding.notGit)
        ? [
            row('worktrees', <RepositoryGlyph size={14} />, t('Manage worktrees…'), () =>
              afterMenuCloses(() => openWorktreeManager(project)),
            ),
          ]
        : []),
      ...(task.contextItems !== undefined
        ? [
            row('context', <Layers size={14} />, t('Context…'), () =>
              afterMenuCloses(() => openChatContext({ hostId, taskId: task.id })),
            ),
          ]
        : []),
    ]
    return [...look, ...(change.length ? [{ key: 'sep', separator: true as const }, ...change] : [])]
  }
  return (
    <>
      <Menu
        label={path ? `${t('Folder')}: ${path}` : t('Folder')}
        className={placeChip(name, FOLDER_LEAST)}
        icon={
          <>
            <Folder size={13} className="flex-none" aria-hidden="true" />
            <span className={FOLDER_NAME}>{name}</span>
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
  const conversation = isConversation(task)
  const projects = useStartProjectOn(conversation ? others.map((computer) => computer.id) : [])
  const Icon = !current || current.local ? Monitor : Network
  const name = current ? rowHostName(current) : t('This computer')
  /** New thread on another host, in the repository there that is this thread's, when that host has it. */
  const startThreadOn = async (host: string) => {
    const here = ws.projectOf(task.id)
    // A host whose list cannot be read still opens New thread, where the person picks the repository.
    const there =
      here && (publishedStore(host)?.projects ?? (await queryInvokerFor(host)('projects.list').catch(() => [])))
    const same = sameProjectOn(here, there ?? [])
    select(host, { kind: 'new', ...(same ? { projectId: same.id } : {}) })
  }
  const targets = conversation ? others.filter((computer) => projects.takes(computer.id)) : others
  const items = (): MenuEntry[] => [
    conversation
      ? row('new', <ProjectGlyph size={14} />, t('New project'), () => projects.start(hostId))
      : row('new', <NewThreadGlyph size={14} />, t('New thread'), () => ws.newTask(task.projectId)),
    ...(targets.length
      ? [
          {
            key: 'new-on',
            label: (
              <>
                <Network size={14} /> {conversation ? t('New project on') : t('New thread on')}
              </>
            ),
            submenu: targets.map((computer) => ({
              ...row(computer.id, <Network size={14} />, computer.name, () =>
                conversation ? projects.start(computer.id) : void startThreadOn(computer.id),
              ),
              pick: true,
            })),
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
      label={`${t('Host')}: ${current?.ownName ?? current?.name ?? name}`}
      className={placeChip(name, HOST_LEAST)}
      icon={
        <>
          <Icon size={13} className="flex-none" aria-hidden="true" />
          <span className={HOST_NAME}>{name}</span>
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
  if (!repositories.length) return null
  const several = repositories.length > 1
  const places = repositories.map((binding) => {
    const read = changes.statuses.find((entry) => entry.repoId === binding.repoId)
    // The host names what is checked out with the repositories, so it shows before Git's status is read.
    const known = several ? (read ? read.status.branch : (binding.taskBranch ?? binding.checkedOut)) : changes.branch
    return { binding, branch: known ?? (several ? null : task.branch) }
  })
  const named = (branch: string | null | undefined) => branch ?? t('Detached HEAD')
  const shown = places
    .map(({ binding, branch }) => (several ? `${binding.repoName}: ${named(branch)}` : named(branch)))
    .join(', ')
  // The menu lists each repository with its branch, so the row says only how many there are and what they share.
  const [first] = places
  const shared = places.every(({ branch }) => branch === first!.branch)
  const count = several ? t('{count} repositories', { count: places.length }) : ''
  const items = (): MenuEntry[] =>
    places.flatMap(({ binding, branch }): MenuEntry[] => [
      ...(several ? [{ key: `repo-${binding.repoId}`, heading: `${binding.repoName} · ${named(branch)}` }] : []),
      row(`switch-${binding.repoId}`, <GitBranch size={14} />, t('Switch branch…'), () =>
        afterMenuCloses(() => setSwitching(binding)),
      ),
      ...(branch
        ? [
            row(`copy-branch-${binding.repoId}`, <Copy size={14} />, t('Copy branch name'), () => {
              void copyText(branch).catch((error) => notifyError(errorText(error), t('Branch')))
            }),
          ]
        : []),
    ])
  return (
    <>
      {/* What the folder and the host leave, so the chip inside knows its room and is only as wide as its name. */}
      <div className="@container/branch flex min-w-[26px] flex-1">
        <Menu
          label={`${t('Branch')}: ${shown}`}
          className={CHIP}
          icon={
            <>
              <GitBranch size={13} className="flex-none" aria-hidden="true" />
              <span className="flex min-w-0 @max-[110px]/branch:hidden">
                {shared ? <MiddleCut text={named(first!.branch)} tail={8} /> : count}
                {shared && several && (
                  <span className="flex-none whitespace-pre @max-[220px]/branch:hidden"> · {count}</span>
                )}
              </span>
            </>
          }
          items={items}
        />
      </div>
      {switching && <SwitchBranch taskId={task.id} binding={switching} onClose={() => setSwitching(null)} />}
    </>
  )
}
