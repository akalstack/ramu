import { useState } from 'react'
import { MousePointerClick, X } from '@/icons'
import type { PickedElement } from '@ramu/shared/browserPick'
import { elementAttachmentLabel } from '@ramu/shared/chat/elementContext'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { copyText } from '../ipc'

/**
 * An element picked in the browser, going out with a message or that went out with one. A press shows what the agent
 * reads about it; × in the message box takes it off, with its picture.
 */
export function ElementAttachmentChip({
  element,
  onRemove,
  sent,
}: {
  element: PickedElement
  onRemove?: () => void
  /** Under a sent message: quieter, and nothing to remove. */
  sent?: boolean
}) {
  useLanguage()
  const [open, setOpen] = useState(false)
  const label = elementAttachmentLabel(element)
  const styles = Object.entries(element.styles)
  return (
    <span
      className={`inline-flex h-6 max-w-[280px] min-w-0 items-center rounded-(--radius-s) text-caption ${sent ? 'bg-raised text-muted-foreground' : 'bg-hover'} ${onRemove ? 'pr-0.5' : ''}`}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              size="xs"
              type="button"
              className="min-w-0 shrink gap-1.5 bg-transparent font-normal hover:bg-transparent"
              aria-label={t('Picked element, {0}', { '0': label })}
            />
          }
        >
          <MousePointerClick size={13} className="flex-none text-muted-foreground" aria-hidden />
          <span className={`min-w-0 truncate font-mono ${sent ? 'text-foreground' : ''}`}>{label}</span>
        </PopoverTrigger>
        <PopoverContent align="start" sideOffset={6} className="w-[min(520px,calc(100vw-16px))] gap-2 p-3">
          <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-caption">
            <dt className="text-muted-foreground">{t('Selector')}</dt>
            <dd className="m-0 font-mono break-all">{element.selector}</dd>
            {element.component && (
              <>
                <dt className="text-muted-foreground">{t('Component')}</dt>
                <dd className="m-0 font-mono break-all">
                  {element.component.name}
                  {element.component.source ? ` · ${element.component.source}` : ''}
                </dd>
              </>
            )}
            <dt className="text-muted-foreground">{t('Size')}</dt>
            <dd className="m-0 font-mono">
              {element.box.width}×{element.box.height} @ {element.box.x},{element.box.y}
            </dd>
            <dt className="text-muted-foreground">{t('Page')}</dt>
            <dd className="m-0 truncate" title={element.url}>
              {element.title || element.url}
            </dd>
          </dl>
          <pre
            className="m-0 max-h-56 overflow-y-auto rounded-(--radius-s) bg-hover p-2.5 font-mono text-caption whitespace-pre-wrap text-muted-foreground"
            aria-label={t('What the agent reads')}
            tabIndex={0}
          >
            {element.html}
            {styles.length > 0 && `\n\n${styles.map(([key, value]) => `${key}: ${value};`).join('\n')}`}
          </pre>
          <div className="flex flex-wrap items-center justify-end gap-1">
            <Button size="sm" variant="ghost" onClick={() => void copyText(element.selector)}>
              {t('Copy selector')}
            </Button>
            {onRemove && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setOpen(false)
                  onRemove()
                }}
              >
                {t('Remove')}
              </Button>
            )}
          </div>
        </PopoverContent>
      </Popover>
      {onRemove && (
        <Button
          variant="ghost"
          size="icon-xs"
          type="button"
          className="size-5 flex-none rounded-full"
          aria-label={t('Remove {0} from this message', { '0': label })}
          onClick={onRemove}
        >
          <X size={11} />
        </Button>
      )}
    </span>
  )
}
