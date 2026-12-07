import { useState } from 'react'
import { cn } from 'cn'
import type { DiffBinarySide, DiffContents } from '@ramu/shared/types'
import { formatSize } from '@ramu/shared/formatSize'
import { reviewImageType } from '@ramu/shared/review/reviewImages'
import { Notice } from '@/components/notice'
import { t, useLanguage } from '../i18n'

type Binary = NonNullable<DiffContents['binary']>
type Side = 'original' | 'modified'

/** Before and After when both sides exist; a lone side says whether the file was added or deleted. */
function binarySideLabel(binary: Binary, side: Side): string {
  const both = Boolean(binary.original && binary.modified)
  return side === 'original' ? (both ? t('Before') : t('Deleted')) : both ? t('After') : t('Added')
}

function Label({ binary, side }: { binary: Binary; side: Side }) {
  return (
    <span className={cn('font-medium', side === 'original' ? 'text-bad' : 'text-ok')}>
      {binarySideLabel(binary, side)}
    </span>
  )
}

/**
 * An image or other binary file's change in place of an empty text diff: the pictures side by side when split and
 * stacked when inline, each fit to its half of the pane; any other binary file says it is not shown, with its sizes.
 */
export function DiffBinaryView({ path, binary, split }: { path: string; binary: Binary; split: boolean }) {
  useLanguage()
  const sides = (['original', 'modified'] as const).filter((side) => binary[side])
  const image = Boolean(reviewImageType(path)) && sides.length > 0
  // An image over the preview limit arrives with its size only.
  if (!image || !sides.every((side) => binary[side]?.url))
    return (
      <div className="h-full bg-surface p-3">
        <Notice title={image ? t('This picture is too large.') : t('Binary file — not shown')}>
          <span className="flex flex-wrap gap-x-3">
            {sides.map((side) => (
              <span key={side}>
                <Label binary={binary} side={side} /> {formatSize(binary[side]!.size)}
              </span>
            ))}
          </span>
        </Notice>
      </div>
    )
  return (
    <div
      className={cn(
        'grid h-full min-h-0 gap-3 bg-surface p-3',
        split ? 'auto-cols-[minmax(0,1fr)] grid-flow-col grid-rows-[minmax(0,1fr)]' : 'auto-rows-[minmax(0,1fr)]',
      )}
    >
      {sides.map((side) => (
        <DiffImage key={side} binary={binary} side={side} picture={binary[side]!} />
      ))}
    </div>
  )
}

function DiffImage({ binary, side, picture }: { binary: Binary; side: Side; picture: DiffBinarySide }) {
  const [pixels, setPixels] = useState<string | null>(null)
  return (
    <figure className="m-0 flex min-h-0 min-w-0 flex-col gap-1.5">
      <figcaption className="text-caption">
        <Label binary={binary} side={side} />
      </figcaption>
      <div className="flex min-h-0 flex-1 items-center justify-center rounded-(--radius-s) border border-border p-2">
        <img
          src={picture.url}
          alt={binarySideLabel(binary, side)}
          className="block max-h-full max-w-full object-contain"
          onLoad={({ currentTarget }) => setPixels(`${currentTarget.naturalWidth}×${currentTarget.naturalHeight}`)}
        />
      </div>
      <span className="text-caption text-muted-foreground">
        {[pixels, formatSize(picture.size)].filter(Boolean).join(' · ')}
      </span>
    </figure>
  )
}
