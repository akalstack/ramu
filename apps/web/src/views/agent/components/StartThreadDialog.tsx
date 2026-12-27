import { useState } from 'react'
import { repositoryGroups, repositorySections } from '@ramu/shared/workspace/repositoryGroups'
import { Button } from '@/components/desktop-button'
import { ProjectIcon } from '@/components/project-icon'
import { RowButton } from '@/components/row-button'
import { t as translate, useLanguage } from '../../../i18n'
import { Dialog } from '../../../Menu'
import { useWorkspace } from '../../../workspace/workspace'

/**
 * **Start a thread from this**, on a reply in a chat: the person picks the project the work belongs to, and a thread
 * starts there with the reply as its brief. It reports back to the chat. **Fork chat** stays for the person who wants
 * the conversation itself in a new chat.
 */
export function StartThreadDialog({
  chatId,
  busy,
  error,
  onCancel,
  onStart,
  onFork,
}: {
  chatId: string
  busy: boolean
  error: string | null
  onCancel: () => void
  onStart: (projectId: string) => void
  onFork?: () => void
}) {
  useLanguage()
  // Read here, not in the thread view: the list is only needed while the dialog is open.
  const { projects, tasks, task } = useWorkspace()
  const sections = repositorySections(repositoryGroups(chatId, tasks, projects, task(chatId)?.context))
  const [chosen, setChosen] = useState<string | null>(projects.length === 1 ? projects[0]!.id : null)
  return (
    <Dialog
      title={translate('Start a thread from this')}
      confirmLabel={translate('Start thread')}
      confirmDisabled={!chosen}
      busy={busy}
      error={error}
      extraActions={
        onFork && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={onFork}>
            {translate('Fork project')}
          </Button>
        )
      }
      onCancel={() => {
        if (!busy) onCancel()
      }}
      onConfirm={() => {
        if (chosen) onStart(chosen)
      }}
    >
      <p className="text-muted-foreground">
        {translate('The thread works on this reply in the repository you pick, and reports back to this project.')}
      </p>
      {projects.length ? (
        <div className="mt-2 flex max-h-64 flex-col gap-0.5 overflow-y-auto" role="listbox">
          {sections.map(({ title, repositories }) => (
            <div
              key={title ?? ''}
              role="group"
              aria-label={title ? translate(title) : undefined}
              className="flex flex-col gap-0.5"
            >
              {title && (
                <div aria-hidden className="px-2 pt-1.5 text-caption text-muted-foreground">
                  {translate(title)}
                </div>
              )}
              {repositories.map((project) => (
                <RowButton
                  key={project.id}
                  size="sm"
                  role="option"
                  aria-selected={chosen === project.id}
                  disabled={busy}
                  onClick={() => setChosen(project.id)}
                >
                  <ProjectIcon project={project} size={14} className="flex-none" />
                  <span className="min-w-0 truncate text-foreground">{project.name}</span>
                </RowButton>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-2">{translate('Add a repository first: a thread works in one.')}</p>
      )}
    </Dialog>
  )
}
