import { AlertDialogCancel, AlertDialogFooter } from '@/components/ui/alert-dialog'
import { t } from '../i18n'
import { Button } from './desktop-button'

/** A confirmation's Cancel and confirm, drawn as every other dialog's buttons are. */
export function ConfirmFooter({
  label,
  destructive = false,
  onConfirm,
}: {
  label: string
  destructive?: boolean
  onConfirm: () => void
}) {
  return (
    <AlertDialogFooter>
      <AlertDialogCancel render={<Button />}>{t('Cancel')}</AlertDialogCancel>
      <Button variant={destructive ? 'destructive' : 'default'} onClick={onConfirm}>
        {label}
      </Button>
    </AlertDialogFooter>
  )
}
