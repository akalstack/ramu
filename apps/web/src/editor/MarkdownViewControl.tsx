import { Code2, Eye, Pencil } from 'lucide-react'
import { SegmentedControl, SegmentedItem } from '@/components/choice-group'
import { DEFAULT_APP_PREFERENCES, type AppPreferences } from '@ramu/shared/types'
import { t } from '../i18n'

/** Short enough for the control, with its track, to leave room above and below it in the file's header. */
const ITEM_CLASS = 'h-6 min-w-7'

type MarkdownView = AppPreferences['defaultMarkdownView']

export function initialMarkdownView(preferred: MarkdownView | undefined, hasSelection: boolean): MarkdownView {
  return hasSelection ? 'source' : (preferred ?? DEFAULT_APP_PREFERENCES.defaultMarkdownView)
}

export function MarkdownViewControl({
  mode,
  onChange,
  diagram = false,
}: {
  mode: MarkdownView
  onChange: (mode: MarkdownView) => void
  /** A Mermaid file: its source or its diagram, with no rendered editor. */
  diagram?: boolean
}) {
  return (
    <SegmentedControl
      size="sm"
      className="flex-none"
      aria-label={diagram ? t('Diagram view') : t('Markdown view')}
      value={[mode]}
      onValueChange={(values) => {
        const next = values[0]
        if (next === 'source' || next === 'edit' || next === 'preview') onChange(next)
      }}
    >
      <SegmentedItem value="source" className={ITEM_CLASS} aria-label={t('Source')} title={t('Source')}>
        <Code2 />
      </SegmentedItem>
      {!diagram && (
        <SegmentedItem value="edit" className={ITEM_CLASS} aria-label={t('Edit')} title={t('Edit rendered Markdown')}>
          <Pencil />
        </SegmentedItem>
      )}
      <SegmentedItem
        value="preview"
        className={ITEM_CLASS}
        aria-label={t('Preview')}
        title={diagram ? t('Show diagram') : t('Preview Markdown without editing')}
      >
        <Eye />
      </SegmentedItem>
    </SegmentedControl>
  )
}
