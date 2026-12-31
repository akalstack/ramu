import type { ReactNode, RefObject } from 'react'
import { Download } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { t } from '../i18n'

/** Where the downloads open: from their own button, or, with `menu`, from the ⋯ menu that has their line. */
export interface DownloadsPlace {
  open: boolean
  onOpenChange: (open: boolean) => void
  menu: RefObject<HTMLElement | null> | null
}

export function BrowserDownloadsPopover({
  open,
  onOpenChange,
  menu,
  children,
}: DownloadsPlace & { children: ReactNode }) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      {!menu && (
        <PopoverTrigger
          render={
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t('Downloads')} title={t('Downloads')} />
          }
        >
          <Download size={14} />
        </PopoverTrigger>
      )}
      <PopoverContent
        align="end"
        anchor={menu ?? undefined}
        finalFocus={menu ? () => menu.current?.querySelector('button') ?? true : undefined}
        className="w-96 max-w-[calc(100vw-2rem)]"
      >
        <PopoverTitle>{t('Downloads')}</PopoverTitle>
        <div className="max-h-80 overflow-y-auto text-caption">{children}</div>
      </PopoverContent>
    </Popover>
  )
}
