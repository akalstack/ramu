import { useEffect, type ReactNode } from 'react'
import type { ChangeFile } from '@ramu/shared/types'
import type { FoldChoice } from '@ramu/shared/chat/threadFold'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { ChevronDown, ChevronRight, ChevronUp, ExternalLink } from '@/icons'
import { formatKeys } from '../commands'
import { DIFF_STEP_KEYS, VIEWED_KEYS } from '../git/diffSteps'
import { FileIcon } from '../editor/FileIcon'
import { LineStats } from '../git/LineStats'
import { t, useLanguage } from '../i18n'
import { useKeptState } from '../lib/folds'
import { FilePath } from './FilePath'
import { ICON_BUTTON_CLASS } from './styles'

/** What a stack of changes knows of a file before its diff is read. */
export type StackFile = Pick<ChangeFile, 'id' | 'path' | 'status' | 'binary' | 'addedLines' | 'removedLines'>

/** Where a card's fold is kept: `list` names the review, the comparison or the checkout it is part of. */
export const diffFoldKey = (list: string, fileId: string) => `review-file:${list}:${fileId}`

/**
 * Whether a file's card is folded, kept while the window runs. Until the person folds or ticks it, a viewed file starts
 * folded. `writing` keeps it open when ticked, so a comment being written stays in sight.
 */
export function useDiffFold(
  list: string,
  fileId: string,
  { viewed, writing = false, startOpen = false }: { viewed: boolean; writing?: boolean; startOpen?: boolean },
) {
  const [choice, setChoice] = useKeptState<FoldChoice>(diffFoldKey(list, fileId), undefined)
  useEffect(() => {
    const reveal = (event: Event) => {
      if ((event as CustomEvent).detail?.fileId === fileId) setChoice(true)
    }
    window.addEventListener('ramu:review-file', reveal)
    window.addEventListener('ramu:review-line', reveal)
    return () => {
      window.removeEventListener('ramu:review-file', reveal)
      window.removeEventListener('ramu:review-line', reveal)
    }
  }, [fileId, setChoice])
  useEffect(() => {
    const folded = (event: Event) => {
      const { list: of, open } = (event as CustomEvent<{ list: string; open: boolean }>).detail
      if (of === list) setChoice(open || writing)
    }
    window.addEventListener('ramu:review-fold', folded)
    return () => window.removeEventListener('ramu:review-fold', folded)
  }, [list, setChoice, writing])
  // The person's own tick, by the box or the shortcut, folds the card unless a comment is being written in it.
  useEffect(() => {
    const ticked = (event: Event) => {
      const { fileId: of, viewed: now } = (event as CustomEvent<{ fileId: string; viewed: boolean }>).detail
      if (of === fileId) setChoice(!now || writing)
    }
    window.addEventListener('ramu:review-ticked', ticked)
    return () => window.removeEventListener('ramu:review-ticked', ticked)
  }, [fileId, setChoice, writing])
  return [choice === undefined ? viewed && !startOpen : !choice, (open: boolean) => setChoice(open)] as const
}

/**
 * One changed file of a stack, the same whichever changes are read: a pinned header with its path, size, steps between
 * changes, Viewed and fold, over its diff.
 */
export function DiffCard({
  file,
  id,
  title,
  viewed,
  onViewed,
  collapsed,
  onFold,
  notes,
  actions,
  onOpen,
  children,
}: {
  file: StackFile
  id?: string
  title?: string
  viewed: boolean
  /** Absent where a tick could not be told from one made before the file changed again. */
  onViewed?: (viewed: boolean) => void
  collapsed: boolean
  onFold: (open: boolean) => void
  /** What is worth knowing of the file, after its path. */
  notes?: ReactNode
  actions?: ReactNode
  onOpen: () => void
  children: ReactNode
}) {
  useLanguage()
  const step = (direction: 'previous' | 'next') =>
    window.dispatchEvent(new CustomEvent('ramu:review-step', { detail: { fileId: file.id, direction, button: true } }))
  const words = { previous: t('Previous change'), next: t('Next change') }
  return (
    <section
      id={id}
      data-file-id={file.id}
      data-folded={collapsed || undefined}
      className={`review-file-card [&.viewed_.review-file-title]:text-muted-foreground relative z-0 isolate flex-none bg-surface [border-bottom:1px_solid_var(--line)] ${viewed ? ' viewed' : ''}`}
      aria-label={t('Changes to {0}', { '0': file.path })}
    >
      <header
        className={`review-file-heading [&_>_*]:flex-none [&_.review-file-path]:[flex:0_1_auto] [&_.review-file-path]:mr-1 [&_.review-file-title]:block [&_.review-file-title]:overflow-hidden [&_.review-file-title]:text-ellipsis [&_.review-file-title]:whitespace-nowrap [&_.review-file-title]:[overflow-wrap:normal] [&_.review-file-title]:text-caption [&_.small]:whitespace-nowrap [&_button.small-icon]:text-muted-foreground [&_button.small-icon]:rounded-(--radius-s) [&_.review-file-comment]:text-muted-foreground [&_.review-file-comment]:rounded-(--radius-s) [&_button.small-icon:hover:not(:disabled)]:text-foreground [&_.review-file-title.file-path]:flex [&_>_button.small:not(.icon)]:flex-initial [&_>_button.small:not(.icon)]:min-w-0 [&_>_button.small:not(.icon)]:overflow-hidden [&_>_button.small:not(.icon)]:text-ellipsis [&_>_button.small:not(.icon)]:whitespace-nowrap sticky top-0 z-10 flex items-center flex-nowrap gap-1.5 h-[34px] [box-sizing:border-box] p-[0_8px_0_12px] overflow-hidden rounded-none bg-sunken text-caption [border-bottom:1px_solid_var(--line)]`}
      >
        <FileIcon path={file.path} />
        <div
          className="review-file-path flex font-mono text-caption flex-col min-w-0 gap-0.5 [overflow-wrap:anywhere]"
          title={title ?? file.path}
          // A long path gives way down to a readable part of its name; a short one takes only what it needs.
          style={{ minWidth: `min(96px, ${file.path.length - file.path.lastIndexOf('/')}ch)` }}
        >
          <FilePath
            className="review-file-title font-mono text-caption leading-[18px] [overflow-wrap:anywhere] [&_.file-path-dir]:text-text-3 [&_.file-path-name]:font-semibold"
            path={file.path}
          />
        </div>
        {notes}
        {/* Over the header's own flex-none, so every file's buttons line up at its right end. */}
        <span className="min-w-0 flex-1!" />
        <span className="mr-1 [&_.line-stats]:font-mono">
          <LineStats files={[file]} />
        </span>
        {!file.binary &&
          (['previous', 'next'] as const).map((direction) => (
            <Button
              key={direction}
              variant="ghost"
              size="icon-xs"
              className={`${ICON_BUTTON_CLASS} review-nav`}
              data-step={direction}
              aria-label={words[direction]}
              title={`${words[direction]} (${formatKeys(DIFF_STEP_KEYS[direction])})`}
              onClick={() => step(direction)}
            >
              {direction === 'next' ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
            </Button>
          ))}
        {actions}
        <Button
          variant="ghost"
          size="icon-xs"
          className={ICON_BUTTON_CLASS}
          aria-label={t('Open {0} in editor', { '0': file.path })}
          title={
            file.status === 'deleted'
              ? t('This file was deleted, so there is nothing to open.')
              : t('Open file in editor')
          }
          disabled={file.status === 'deleted'}
          onClick={onOpen}
        >
          <ExternalLink size={14} />
        </Button>
        {onViewed && (
          <label className="review-viewed [&_[data-slot='checkbox']]:cursor-default inline-flex h-6 items-center gap-1.5 px-2 whitespace-nowrap text-muted-foreground cursor-default text-caption">
            <Checkbox
              checked={viewed}
              title={`${t('Mark as viewed and go to the next file')} (${formatKeys(VIEWED_KEYS)})`}
              aria-label={t('Mark {0} as viewed', { '0': file.path })}
              onCheckedChange={(checked) => onViewed(checked === true)}
            />
            <span aria-hidden="true">{t('Viewed')}</span>
          </label>
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          className={ICON_BUTTON_CLASS}
          aria-label={collapsed ? t('Expand {0}', { 0: file.path }) : t('Collapse {0}', { 0: file.path })}
          aria-expanded={!collapsed}
          onClick={() => onFold(collapsed)}
        >
          {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
        </Button>
      </header>
      {!collapsed && children}
    </section>
  )
}

/** A few words about the file in its header; they give way before its path does. */
export function DiffCardNote({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <span className="ml-1.5 min-w-0 flex-[0_1_auto]! truncate text-caption text-text-3" title={title}>
      {children}
    </span>
  )
}
