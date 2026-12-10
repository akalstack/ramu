import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { t } from '../i18n'
import { SETTINGS_SECTIONS, type SettingsSection } from './SettingsPage'

export type ResetTarget = SettingsSection | 'models' | 'sizes'

/**
 * Asks once before archived threads start being deleted sooner, which removes threads (and their worktrees) that the
 * longer window kept. `days` is the shorter window; Cancel keeps the saved one.
 */
export function ShorterDeleteDialog({
  days,
  onCancel,
  onConfirm,
}: {
  days: number | null
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <AlertDialog
      open={days !== null}
      onOpenChange={(open) => {
        if (!open) onCancel()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('Delete archived threads sooner?')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t(
              'Archived threads older than {0} days are deleted, with their worktrees once everything in them is pushed. Deleted threads cannot be restored.',
              { 0: days ?? 0 },
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            {t('Delete sooner')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function ResetDialog({
  reset,
  onCancel,
  onConfirm,
}: {
  reset: ResetTarget | null
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <AlertDialog
      open={reset !== null}
      onOpenChange={(open) => {
        if (!open) onCancel()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {reset === 'sizes'
              ? t('Reset layout sizes?')
              : reset
                ? t('Reset {0} to defaults?', {
                    '0': t(
                      reset === 'models'
                        ? 'Model presets'
                        : SETTINGS_SECTIONS.find((entry) => entry.id === reset)!.label,
                    ),
                  })
                : ''}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {reset === 'sizes'
              ? t(
                  'The sidebar width, editor/thread split and terminal height go back to default in every workspace. This applies right away.',
                )
              : t(
                  'Every setting on this page goes back to its default at once. Undo puts them back for a few seconds.',
                )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{t('Reset')}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
