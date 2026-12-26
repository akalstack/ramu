import { BookOpen } from '@/icons'
import { TranscriptRow } from '../../../chat/TranscriptRow'
import { t, useLanguage } from '../../../i18n'
import { TOOL_CARD_CLASS } from '../styles'
import { ToolPrinted } from '../../../chat/ToolText'

/** The turn's combined diff, folded under "Changes in this turn". */
export function TurnDiff({ diff }: { diff: string }) {
  useLanguage()
  return (
    <TranscriptRow label={t('Changes in this turn')} icon={<BookOpen />} title={t('Changes in this turn')} holds={diff}>
      <div className={`${TOOL_CARD_CLASS} w-full`}>
        <div className="p-2.5">
          <ToolPrinted text={diff} />
        </div>
      </div>
    </TranscriptRow>
  )
}
