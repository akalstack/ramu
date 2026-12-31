import { useState } from 'react'
import { Button } from '@/components/desktop-button'
import { t as translate, useLanguage } from '@/i18n'
import { WORK_ROW_TAG_CLASS } from '../styles'

/**
 * "Run in background". Claude can take a few seconds to hand the command over, so the button says it is moving in the
 * same place until the call answers; a failure is reported by the view and the button returns. Both labels share one
 * cell, so it keeps the wider one's width and nothing beside it moves.
 */
export function BackgroundButton({ onBackground }: { onBackground: () => void | Promise<void> }) {
  useLanguage()
  const [moving, setMoving] = useState(false)
  return (
    <Button
      variant="ghost"
      size="xs"
      className={WORK_ROW_TAG_CLASS}
      title={translate('Let the agent carry on while this keeps running')}
      aria-busy={moving || undefined}
      onClick={() => {
        if (moving) return
        setMoving(true)
        void Promise.resolve(onBackground()).finally(() => setMoving(false))
      }}
    >
      <span className="grid justify-items-center [&>*]:col-start-1 [&>*]:row-start-1">
        <span className={moving ? 'invisible' : undefined}>{translate('Run in background')}</span>
        <span className={moving ? undefined : 'invisible'}>{translate('Moving to background…')}</span>
      </span>
    </Button>
  )
}
