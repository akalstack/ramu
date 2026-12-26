import { useState, type ComponentProps, type ReactNode } from 'react'
import type { ChangeFile, ReviewComment } from '@ramu/shared/types'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ReviewDiff } from '../git/ReviewDiff'
import { t, useLanguage } from '../i18n'
import { ReviewBinaryNote } from './ReviewImageDiff'

const NO_COMMENTS: ReviewComment[] = []
const ignore = () => {}

/**
 * A changed file's diff inside its card. Pictures, prose, tables, notebooks and models open drawn (`drawn`), as
 * GitHub's rich diffs do; when the file is also text (an SVG, Markdown, CSV, a notebook) its source diff is one switch
 * away.
 */
export function DiffBody({
  file,
  drawn,
  comments = NO_COMMENTS,
  ...diff
}: {
  file: ChangeFile
  drawn?: ReactNode
  comments?: ReviewComment[]
} & Pick<ComponentProps<typeof ReviewDiff>, 'visible' | 'sideBySide' | 'onComment' | 'inlineBlocks' | 'picked'>) {
  useLanguage()
  const [source, setSource] = useState(false)
  return (
    <>
      {drawn && !file.binary && (
        <ToggleGroup
          size="sm"
          spacing={0.5}
          value={[source ? 'source' : 'rendered']}
          onValueChange={(next) => next[0] && setSource(next[0] === 'source')}
          aria-label={t('Show the file drawn or as source')}
          className="px-3 py-2"
        >
          <ToggleGroupItem value="rendered">{t('Rendered')}</ToggleGroupItem>
          <ToggleGroupItem value="source">{t('Source')}</ToggleGroupItem>
        </ToggleGroup>
      )}
      {drawn && (file.binary || !source) ? (
        drawn
      ) : file.binary ? (
        <ReviewBinaryNote file={file} />
      ) : (
        <ReviewDiff {...diff} file={file} comments={comments} flow onSelect={ignore} />
      )}
    </>
  )
}
