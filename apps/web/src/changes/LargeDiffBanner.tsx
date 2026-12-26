import { ChevronLeft, ChevronRight, Info } from '@/icons'
import { Button } from '@/components/desktop-button'
import { t } from '../i18n'
import { ICON_BUTTON_CLASS, TEXT_BUTTON_CLASS } from './styles'

export function LargeDiffBanner({
  oneAtATime,
  activeIndex,
  count,
  onStep,
  onToggleAll,
}: {
  oneAtATime: boolean
  activeIndex: number
  count: number
  onStep: (delta: -1 | 1) => void
  onToggleAll: () => void
}) {
  const words = oneAtATime ? t('This diff is large, showing one file at a time') : t('This diff is large')
  return (
    <div
      className="review-large-banner [&_>_svg:first-child]:text-brand [&_>_svg:first-child]:flex-none flex h-9 flex-none items-center gap-2 bg-surface p-[0_8px_0_12px] [border-bottom:1px_solid_var(--line)] text-muted-foreground text-control"
      role="status"
    >
      <Info size={15} />
      <span className="min-w-0 flex-1 truncate text-left" title={words}>
        {words}
      </span>
      {oneAtATime && (
        <>
          <span className="muted text-muted-foreground small text-caption">
            {activeIndex + 1} / {count}
          </span>
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            aria-label={t('Previous file')}
            disabled={activeIndex === 0}
            onClick={() => onStep(-1)}
          >
            <ChevronLeft size={15} />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            aria-label={t('Next file')}
            disabled={activeIndex >= count - 1}
            onClick={() => onStep(1)}
          >
            <ChevronRight size={15} />
          </Button>
        </>
      )}
      <Button variant="ghost" size="sm" className={TEXT_BUTTON_CLASS} onClick={() => onToggleAll()}>
        {oneAtATime ? t('Show all files') : t('One file at a time')}
      </Button>
    </div>
  )
}
