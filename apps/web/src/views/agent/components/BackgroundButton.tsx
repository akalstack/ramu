import { useContext, useLayoutEffect, useState } from 'react'
import { Button } from '@/components/desktop-button'
import { t as translate, useLanguage } from '@/i18n'
import { RowButtons } from '../lib/shownButtons'
import { WORK_ROW_TAG_CLASS } from '../styles'

/**
 * "Run in background". Claude can take a few seconds to hand the command over, so the button says it is moving in the
 * same place until the call answers; a failure is reported by the view and the button returns. Both labels share one
 * cell, so it keeps the wider one's width and nothing beside it moves. On the row of the command `rowOf`, the line at
 * the end of the chat leaves the button to it.
 */
export function BackgroundButton({
  onBackground,
  rowOf,
}: {
  onBackground: () => void | Promise<void>
  rowOf?: string
}) {
  useLanguage()
  const rows = useContext(RowButtons)
  // Before the page is painted, so the button is never seen in both places.
  useLayoutEffect(() => (rowOf === undefined ? undefined : rows.show(rowOf)), [rows, rowOf])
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
