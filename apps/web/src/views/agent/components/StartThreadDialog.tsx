import { useState } from 'react'
import { Button } from '@/components/desktop-button'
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
  busy,
  error,
  onCancel,
  onStart,
  onFork,
}: {
  busy: boolean
  error: string | null
  onCancel: () => void
  onStart: (projectId: string) => void
  onFork?: () => void
}) {
  useLanguage()
  // Read here, not in the thread view: the list is only needed while the dialog is open.
  const { projects } = useWorkspace()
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
        <ul className="m-0 mt-2 flex max-h-64 list-none flex-col gap-0.5 overflow-y-auto p-0" role="listbox">
          {projects.map((project) => (
            <li key={project.id}>
              <RowButton
                size="sm"
                role="option"
                aria-selected={chosen === project.id}
                disabled={busy}
                onClick={() => setChosen(project.id)}
              >
                <span className="min-w-0 truncate text-foreground">{project.name}</span>
              </RowButton>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2">{translate('Add a repository first: a thread works in one.')}</p>
      )}
    </Dialog>
  )
}
