import { useState } from 'react'
import { Dialog, DialogContent } from '@/components/dialog'
import { t, useLanguage } from '../i18n'
import { ListColumnProvider } from '../navigation/SectionLayout'
import { UsageSection } from './UsageSection'

/**
 * Usage over the whole window, the size Settings opens at: its accounts list on the left and plan limits, cost and
 * tokens beside it, with room for the charts and tables that the workspace's center column squeezed.
 */
export function UsageDialog({ onClose }: { onClose: () => void }) {
  useLanguage()
  const [column, setColumn] = useState<HTMLElement | null>(null)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        large
        className="usage-dialog [[data-slot='dialog-content']&]:max-w-[none] [[data-slot='dialog-content']&]:p-0 [[data-slot='dialog-content']&]:gap-0 [&[data-slot='dialog-content']]:w-[min(1440px,_calc(100vw_-_48px))] flex flex-row w-[min(1440px,_100%)] h-[calc(100vh_-_48px)] min-h-0 bg-surface [border:0] rounded-(--radius-m) [box-shadow:var(--shadow-float),_var(--float-highlight)] overflow-hidden"
        showCloseButton={false}
        aria-label={t('Usage')}
        aria-describedby={undefined}
      >
        <aside
          ref={setColumn}
          className="flex w-[280px] flex-none flex-col border-r border-line bg-(--window) pt-2"
          aria-label={t('Accounts')}
        />
        <ListColumnProvider column={column}>
          <UsageSection onClose={onClose} />
        </ListColumnProvider>
      </DialogContent>
    </Dialog>
  )
}
