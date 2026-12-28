import { useState, type ReactNode } from 'react'
import { CommandGroup } from 'cmdk'
import { AUTO_PROJECT, NO_PROJECT, type Task, type ThreadFolder } from '@ramu/shared/types'
import { worktreeMatches } from '@ramu/shared/workspace/worktreePath'
import { notify } from '@/components/app-toaster'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/dialog'
import { COMMAND_GROUP_CLASS } from '@/components/button-classes'
import { MiddleCut } from '@/components/middle-cut'
import { ProjectIcon } from '@/components/project-icon'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Check, FolderPlus, RepositoryGlyph } from '@/icons'
import { TOAST_MS } from '../chat/notificationCenter'
import { notifyError } from '../chat/Notifications'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useAddProject } from './addProject'
import { useHost } from './HostProvider'
import { CheckoutPlace, WorktreePlace, worktreeTitle } from './WorktreePlace'
import { useWorkspace } from './workspace'

/**
 * **Change folder**: a thread goes on in another repository, in a worktree of its own repository, or in a folder that
 * is added now. Its conversation goes along; the folder it leaves stays as it is.
 */
export function ChangeFolderDialog({ task, onClose }: { task: Task; onClose: () => void }) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)

  const move = async (folder: ThreadFolder) => {
    if (busy) return
    setBusy(true)
    try {
      const { waits } = await invoke('threads.changeFolder', task.id, folder)
      if (waits)
        notify.add({
          type: 'info',
          title: t('This thread changes folder when the agent finishes'),
          timeout: TOAST_MS.info,
        })
      await ws.refresh()
      onClose()
    } catch (error) {
      notifyError(errorText(error), t('Change folder'))
      setBusy(false)
    }
  }
  const other = useAddProject(undefined, { onAdded: (projectId) => void move({ projectId }) })

  const wanted = query.trim().toLowerCase()
  const repositories = ws.projects.filter(
    (project) =>
      project.id !== NO_PROJECT &&
      project.id !== AUTO_PROJECT &&
      (!wanted || `${project.name} ${project.root ?? ''}`.toLowerCase().includes(wanted)),
  )
  const worktrees = ws.workspaces.filter(
    (entry) => entry.projectId === task.projectId && (!wanted || worktreeMatches(entry, query.trim())),
  )
  const choice = (
    folder: ThreadFolder,
    {
      name,
      icon,
      place,
      title,
      missing,
    }: { name: string; icon: ReactNode; place: ReactNode; title: string; missing?: boolean },
  ) => {
    const current = folder.projectId === task.projectId && (folder.workspaceId ?? null) === (task.workspaceId ?? null)
    return (
      <CommandItem
        key={folder.workspaceId ?? folder.projectId}
        value={folder.workspaceId ?? folder.projectId}
        disabled={busy || missing}
        title={title}
        // Choosing where it is already takes back a change that waits for the agent.
        onSelect={() => void move(folder)}
      >
        {icon}
        <span className="flex min-w-0 flex-1 flex-col text-left">
          <MiddleCut text={name} />
          {missing ? <span className="text-caption text-muted-foreground">{t('Folder missing')}</span> : place}
        </span>
        {current && <Check size={14} className="flex-none" aria-label={t('Current folder')} />}
      </CommandItem>
    )
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[min(480px,calc(100vw-48px))] gap-2 p-2">
        <DialogHeader className="px-1.5 pt-1">
          <DialogTitle>{t('Change folder')}</DialogTitle>
          <DialogDescription>
            {t('The conversation goes on there. The folder it leaves, with its files, stays as it is.')}
          </DialogDescription>
        </DialogHeader>
        <Command className="p-0" label={t('Change folder')} shouldFilter={false} loop>
          <CommandInput
            autoFocus
            placeholder={t('Search repositories and folders…')}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList className="max-h-80">
            {!repositories.length && !worktrees.length && <CommandEmpty>{t('No matches')}</CommandEmpty>}
            {repositories.length > 0 && (
              <CommandGroup className={COMMAND_GROUP_CLASS} heading={t('Repositories')}>
                {repositories.map((project) =>
                  choice(
                    { projectId: project.id },
                    {
                      name: project.name,
                      icon: <ProjectIcon project={project} size={14} className="flex-none" />,
                      place: project.root && <CheckoutPlace path={project.root} />,
                      title: project.root ?? project.name,
                      missing: project.reachable === false,
                    },
                  ),
                )}
              </CommandGroup>
            )}
            {worktrees.length > 0 && (
              <CommandGroup
                className={COMMAND_GROUP_CLASS}
                heading={t('Worktrees of {0}', { 0: ws.projectOf(task.id)?.name ?? '' })}
              >
                {worktrees.map((entry) =>
                  choice(
                    { projectId: entry.projectId, workspaceId: entry.id },
                    {
                      name: entry.name,
                      icon: <RepositoryGlyph size={14} className="flex-none text-muted-foreground" aria-hidden />,
                      place: <WorktreePlace worktree={entry} />,
                      title: worktreeTitle(entry),
                    },
                  ),
                )}
              </CommandGroup>
            )}
            <CommandGroup>
              <CommandItem value="other" disabled={busy || other.busy} onSelect={() => void other.add()}>
                <FolderPlus size={14} />
                {t('Choose another folder…')}
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
