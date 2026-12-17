import type { GitStash, RepositoryBinding } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { ArchiveRestore, Copy, Trash2 } from '@/icons'
import { Dialog } from '../Menu'
import { t, useLanguage } from '../i18n'
import { StashRow } from '../sidebar/StashRow'
import { ICON_BUTTON } from '../sidebar/scm/classes'

/** The repository's stashes: apply, pop or delete each, and open the files it holds. */
export function StashesDialog({
  taskId,
  binding,
  stashes,
  busy,
  onApply,
  onPop,
  onDrop,
  onClose,
}: {
  taskId: string
  binding: RepositoryBinding
  stashes: GitStash[]
  busy: boolean
  onApply: (stash: GitStash) => void
  onPop: (stash: GitStash) => void
  onDrop: (stash: GitStash) => void
  onClose: () => void
}) {
  useLanguage()
  const action = (label: string, title: string, icon: React.ReactNode, run: () => void) => (
    <Button
      variant="ghost"
      size="icon-xs"
      className={ICON_BUTTON}
      disabled={busy}
      aria-label={label}
      title={title}
      onClick={() => {
        onClose()
        run()
      }}
    >
      {icon}
    </Button>
  )
  return (
    <Dialog title={t('Stashes')} confirmLabel={t('Close')} cancellable={false} onConfirm={onClose} onCancel={onClose}>
      {stashes.length ? (
        <div className="git-stashes text-left">
          {stashes.map((stash) => (
            <StashRow key={stash.oid} taskId={taskId} binding={binding} stash={stash} onOpen={onClose}>
              <span className="stash-actions">
                {action(t('Apply {0}', { '0': stash.subject }), t('Apply (keep the stash)'), <Copy size={13} />, () =>
                  onApply(stash),
                )}
                {action(
                  t('Pop {0}', { '0': stash.subject }),
                  t('Pop (apply and remove)'),
                  <ArchiveRestore size={13} />,
                  () => onPop(stash),
                )}
                {action(t('Delete {0}', { '0': stash.subject }), t('Delete stash'), <Trash2 size={13} />, () =>
                  onDrop(stash),
                )}
              </span>
            </StashRow>
          ))}
        </div>
      ) : (
        <p>{t('No saved stashes.')}</p>
      )}
    </Dialog>
  )
}
