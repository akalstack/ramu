import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Project } from '@ramu/shared/types'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '../components/desktop-input'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { t, useLanguage } from '../i18n'
import { Dialog } from '../Menu'
import { useHost } from './HostProvider'
import { errorText } from './TaskPane'

/** Renames the repository, and its folder on the host too when the person ticks that: it always starts unticked. */
export function RenameProjectDialog({
  project,
  readOnly,
  onClose,
}: {
  project: Pick<Project, 'id' | 'name'>
  readOnly: boolean
  onClose: () => void
}) {
  useLanguage()
  const { id: hostId, invoke } = useHost()
  const [value, setValue] = useState(project.name)
  const [folder, setFolder] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const name = value.trim()
  const [asked, setAsked] = useState(name)
  useEffect(() => {
    const timer = setTimeout(() => setAsked(name), 200)
    return () => clearTimeout(timer)
  }, [name])
  // A host from before folder renames has no answer, so its dialog changes the name alone.
  const { data: plan } = useQuery({
    queryKey: ipcQueryKeyOn(hostId, 'projects.folderRename', project.id, asked),
    queryFn: () => queryInvokerFor(hostId)('projects.folderRename', project.id, asked),
    enabled: !!asked,
    retry: false,
    placeholderData: (previous) => previous,
  })
  const settled = !!plan && asked === name
  const moves = folder && settled && plan.from !== plan.to
  const blocked = folder && (!settled || !!plan.problem)
  const changed = name !== project.name || moves
  const save = async () => {
    if (busy || readOnly || !name || blocked) return
    if (!changed) return onClose()
    setBusy(true)
    setError(null)
    try {
      if (moves) await invoke('projects.rename', project.id, name, { folder: true })
      else await invoke('projects.rename', project.id, name)
      onClose()
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }
  return (
    <Dialog
      title={t('Rename repository')}
      confirmLabel={t('Rename')}
      confirmDisabled={readOnly || busy || !name || blocked}
      onConfirm={() => void save()}
      onCancel={onClose}
    >
      <Input
        autoFocus
        readOnly={readOnly || busy}
        aria-label={t('Repository name')}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') void save()
        }}
      />
      {plan && (
        <label className="flex items-center gap-2 text-control">
          <Checkbox
            checked={folder}
            disabled={readOnly || busy}
            onCheckedChange={(checked) => setFolder(checked === true)}
          />
          {t('Also rename the folder')}
        </label>
      )}
      {folder && plan && (
        <div className="flex flex-col gap-1 text-caption text-muted-foreground [overflow-wrap:anywhere]">
          <p className="m-0">
            {plan.from} → <span className="text-foreground">{plan.to}</span>
          </p>
          {settled && plan.problem ? (
            <p className="m-0 text-bad">{t(plan.problem.text, plan.problem.values)}</p>
          ) : (
            <p className="m-0">
              {t(
                'Threads, worktrees and terminals follow. The repository online and its remotes stay as they are. Editors and terminals outside Ramu need the new path.',
              )}
            </p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="m-0 text-caption text-bad [overflow-wrap:anywhere]">
          {error}
        </p>
      )}
    </Dialog>
  )
}
