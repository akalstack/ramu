import { useHostWriteAccess } from '../../composer/useHostWriteAccess'
import { Input } from '@/components/desktop-input'
import { VIEW_ONLY_WRITE_NOTICE } from '../../composer/viewerAccess'
import { t } from '../../i18n'
import { Dialog } from '../../Menu'
import type { Confirmation } from './types'

function confirmTitle(confirmation: Confirmation) {
  switch (confirmation.kind) {
    case 'discard':
      return t('Discard changes?')
    case 'undo':
      return t('Undo last commit?')
    case 'stash':
      return confirmation.paths ? t('Stash selected files') : t('Stash changes')
    default:
      return t('Delete stash?')
  }
}

function confirmLabel(confirmation: Confirmation) {
  switch (confirmation.kind) {
    case 'discard':
      return t('Discard changes')
    case 'undo':
      return t('Undo commit')
    case 'stash':
      return t('Stash')
    default:
      return t('Delete')
  }
}

/** Confirmation (and message prompt for stashes) for destructive or multi-step repository actions. */
export function ConfirmationDialog({
  confirmation,
  busy,
  operationName,
  onOperationName,
  onCancel,
  onConfirm,
}: {
  confirmation: Confirmation
  busy: boolean
  operationName: string
  onOperationName: (name: string) => void
  onCancel: () => void
  onConfirm: () => void
}) {
  const { viewOnly, canWrite } = useHostWriteAccess()
  return (
    <Dialog
      title={confirmTitle(confirmation)}
      confirmLabel={confirmLabel(confirmation)}
      danger={confirmation.kind === 'discard' || confirmation.kind === 'drop-stash'}
      busy={busy}
      confirmDisabled={viewOnly}
      onCancel={onCancel}
      onConfirm={() => {
        if (canWrite()) onConfirm()
      }}
    >
      {viewOnly && <p role="status">{t(VIEW_ONLY_WRITE_NOTICE)}</p>}
      {confirmation.kind === 'discard' ? (
        <>
          <p>
            {t(
              'Tracked edits go back to their staged version. Untracked files are deleted permanently. Staged changes are kept.',
            )}
          </p>
          <pre className="confirm-paths max-h-[240px] overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] p-2.5 [border:1px_solid_transparent] rounded-(--radius-s) text-caption bg-fill">
            {confirmation.paths.join('\n')}
          </pre>
        </>
      ) : confirmation.kind === 'undo' ? (
        <>
          <p>{t('The last local commit will be undone. Its files stay in your checkout and index.')}</p>
          <p className="strong font-semibold">{confirmation.title}</p>
        </>
      ) : confirmation.kind === 'stash' ? (
        <>
          <label className="explorer-name-field [&_input]:w-full flex flex-col items-stretch">
            {t('Stash message')}
            <Input
              readOnly={viewOnly}
              autoFocus
              value={operationName}
              onChange={(event) => onOperationName(event.target.value)}
            />
          </label>
          <p className="muted text-muted-foreground small text-caption">
            {confirmation.paths
              ? t('Saves the changes to these files and removes them from the checkout.')
              : t('Saves tracked and untracked changes. Ignored files stay in place.')}
          </p>
          {confirmation.paths && (
            <pre className="confirm-paths max-h-[240px] overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] p-2.5 [border:1px_solid_transparent] rounded-(--radius-s) text-caption bg-fill">
              {confirmation.paths.join('\n')}
            </pre>
          )}
        </>
      ) : (
        <>
          <p>{t('This saved stash will be permanently removed.')}</p>
          <p className="strong font-semibold">{confirmation.title}</p>
        </>
      )}
    </Dialog>
  )
}
