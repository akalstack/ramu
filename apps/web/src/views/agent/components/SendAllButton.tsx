import { Button } from '@/components/desktop-button'
import { t as translate } from '../../../i18n'

/** Sends every message waiting in this conversation; words alone, so each message's own Send now stands out more. */
export function SendAllButton({ disabled, onClick }: { disabled?: boolean; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="font-normal text-muted-foreground"
      title={translate('Send every waiting message now, in order')}
      disabled={disabled}
      onClick={onClick}
    >
      {translate('Send all')}
    </Button>
  )
}
