import { useEffect } from 'react'
import { Pencil, X } from '@/icons'
import { Button } from '@/components/desktop-button'
import { t as translate, useLanguage } from '../../../i18n'
import { ICON_BUTTON_CLASS } from '../styles'
import type { QueuedEdit } from '../hooks/useQueuedEdit'

/**
 * Says the message box holds a waiting message being changed (queued, steering, or not yet sent from this device), so
 * Save replaces it in its place instead of sending another. Escape anywhere in the chat cancels, like the inline editor it replaces.
 */
export function QueuedEditChip({ kind, onCancel }: { kind: QueuedEdit['kind']; onCancel: () => void }) {
  useLanguage()
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])
  return (
    <span
      role="status"
      className="m-[4px_0_8px] inline-flex min-w-0 items-center gap-1.5 self-start rounded-(--radius-s) bg-hover py-1 pr-1 pl-2.5 text-control text-muted-foreground"
    >
      <Pencil size={13} className="flex-none text-primary" aria-hidden="true" />
      <span className="truncate">
        {kind === 'steer'
          ? translate('Editing a steering message')
          : kind === 'unsent'
            ? translate('Editing an unsent message')
            : translate('Editing a queued message')}
      </span>
      <span className="text-muted-foreground">· {translate('held until you save')}</span>
      <Button
        variant="ghost"
        size="icon-xs"
        className={ICON_BUTTON_CLASS}
        aria-label={translate('Cancel editing')}
        title={translate('Cancel editing (Esc)')}
        onClick={onCancel}
      >
        <X size={13} />
      </Button>
    </span>
  )
}
