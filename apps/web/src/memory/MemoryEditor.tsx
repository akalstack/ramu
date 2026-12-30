import { useState } from 'react'
import { Input, Textarea } from '@/components/desktop-input'
import { MEMORY_KINDS, type MemoryInput, type MemoryKind, type Project } from '@ramu/shared/types'
import { t, useLanguage } from '../i18n'
import { Dialog, Dropdown } from '../Menu'
import { useLeavable } from '../connectors/hostWork'

export const KIND_LABELS: Record<MemoryKind, string> = {
  user: 'About you',
  feedback: 'Feedback',
  project: 'Repository',
  reference: 'Reference',
}
/** The Scope choice for a note every repository reads. */
export const GLOBAL = 'global'

/** Writes a new note or changes one; `onSave` answers whether it was saved, so a failed save keeps what was typed. */
export function MemoryEditor({
  title,
  start,
  projects,
  note,
  onSave,
  onClose,
}: {
  title: string
  start: MemoryInput
  projects: Project[]
  /** Where it is saved, when there is more than one host. */
  note?: string
  onSave: (input: MemoryInput) => Promise<boolean>
  onClose: () => void
}) {
  useLanguage()
  const [value, setValue] = useState(start)
  const [busy, setBusy] = useState(false)
  const leavable = useLeavable()
  const save = async () => {
    setBusy(true)
    const saved = await onSave(value)
    setBusy(false)
    if (saved && leavable.open()) onClose()
  }
  return (
    <Dialog
      title={title}
      confirmLabel={t('Save memory')}
      confirmDisabled={!value.title.trim() || !value.content.trim()}
      busy={busy}
      leavable
      onConfirm={() => void save()}
      onCancel={onClose}
    >
      <div className="dialog-wide flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Dropdown
            label={t('Kind')}
            value={value.kind}
            options={MEMORY_KINDS.map((kind) => ({ value: kind, label: t(KIND_LABELS[kind]) }))}
            onChange={(kind) => setValue({ ...value, kind: kind as MemoryKind })}
          />
          <Dropdown
            label={t('Scope')}
            value={value.projectId ?? GLOBAL}
            options={[
              { value: GLOBAL, label: t('All repositories') },
              ...projects.map((project) => ({ value: project.id, label: project.name })),
            ]}
            onChange={(scope) => setValue({ ...value, projectId: scope === GLOBAL ? null : scope })}
          />
          <Dropdown
            label={t('Importance')}
            value={String(value.importance ?? 3)}
            options={[
              { value: '1', label: t('Minor') },
              { value: '3', label: t('Normal') },
              { value: '4', label: t('Important') },
              { value: '5', label: t('Essential') },
              ...(value.importance === 2 ? [{ value: '2', label: '2' }] : []),
            ]}
            onChange={(importance) => setValue({ ...value, importance: Number(importance) })}
          />
        </div>
        <Input
          aria-label={t('Title')}
          placeholder={t('Title')}
          value={value.title}
          maxLength={160}
          onChange={(event) => setValue({ ...value, title: event.target.value })}
        />
        <Textarea
          aria-label={t('Memory')}
          placeholder={t('What should every agent remember?')}
          value={value.content}
          maxLength={4000}
          rows={10}
          onChange={(event) => setValue({ ...value, content: event.target.value })}
        />
        {note && <p className="m-0 text-caption text-muted-foreground">{note}</p>}
      </div>
    </Dialog>
  )
}
