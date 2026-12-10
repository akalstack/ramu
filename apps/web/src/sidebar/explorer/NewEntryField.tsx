import type { RefObject } from 'react'
import { File, Folder } from '@/icons'
import { Input } from '@/components/desktop-input'
import { useHostWriteAccess } from '../../composer/useHostWriteAccess'
import { VIEW_ONLY_WRITE_NOTICE } from '../../composer/viewerAccess'
import { t, useLanguage } from '../../i18n'

/**
 * A new file or folder is named in place, as a row of the folder it goes in: Enter creates it, Escape (or leaving the
 * field empty) cancels, and a problem shows under the field so the name can be fixed without starting again.
 */
export function NewEntryField({
  kind,
  depth,
  name,
  setName,
  nameInput,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  kind: 'file' | 'dir'
  depth: number
  name: string
  setName: (name: string) => void
  nameInput: RefObject<HTMLInputElement | null>
  busy: boolean
  error: string | null
  onCancel: () => void
  onConfirm: () => void
}) {
  useLanguage()
  const { viewOnly, canWrite } = useHostWriteAccess()
  const Icon = kind === 'file' ? File : Folder
  // The caret's gutter stays empty, so the name lines up with the names of the rows beside it.
  const indent = 4 + depth * 12 + 18
  return (
    <div className="relative">
      <span className="tree-row-guides" aria-hidden="true">
        {Array.from({ length: depth }, (_, index) => (
          <span key={index} className="tree-row-guide" style={{ left: 14 + index * 12 }} />
        ))}
      </span>
      <div className="flex h-7 items-center gap-1.5 pr-2" style={{ paddingLeft: indent }}>
        <Icon size={14} className="flex-none text-muted-foreground" />
        <Input
          ref={nameInput}
          size="inline"
          aria-label={kind === 'file' ? t('New file') : t('New folder')}
          aria-invalid={!!error || undefined}
          readOnly={viewOnly}
          disabled={busy}
          value={name}
          maxLength={255}
          className="h-[22px] min-h-[22px] flex-1 rounded-(--radius-chip) bg-transparent px-1.5 text-[length:var(--font-control)] shadow-[inset_0_0_0_1px_var(--line-2),0_0_0_3px_var(--hover)]"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              onCancel()
            } else if (event.key === 'Enter' && !busy && canWrite()) onConfirm()
          }}
          onBlur={() => {
            if (!name.trim()) onCancel()
          }}
        />
      </div>
      {(error || viewOnly) && (
        <p role="alert" className="m-0 pb-1 pr-2 text-caption text-bad" style={{ paddingLeft: indent + 20 }}>
          {error ?? t(VIEW_ONLY_WRITE_NOTICE)}
        </p>
      )}
    </div>
  )
}
