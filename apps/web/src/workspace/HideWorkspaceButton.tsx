import { PanelRightClose } from '@/icons'
import { Button } from '@/components/desktop-button'
import { t } from '../i18n'

export function HideWorkspaceButton({ onHide }: { onHide: () => void }) {
  return (
    <Button variant="ghost" size="icon-sm" className="flex-none" aria-label={t('Hide workspace')} onClick={onHide}>
      <PanelRightClose data-icon="inline-start" />
    </Button>
  )
}
