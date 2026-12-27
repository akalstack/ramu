import { useRef, type MouseEvent } from 'react'
import { cn } from 'cn'
import { foldText, type DoneLine, type FoldText, type ThreadsFold } from '@ramu/shared/chat/threadFold'
import { Button } from '@/components/desktop-button'
import { formatCount, t, useLanguage } from '../i18n'
import { releasePointerFocus } from '../lib/pointerFocus'
import { useFoldRows } from './RowGlide'

/** Where the text of a list's rows starts, which its line lines up with. */
const TITLE_AT = {
  threads: 8,
  // Past the chat's mark, which leads each row.
  chats: 36,
}

type Place = keyof typeof TITLE_AT

/** A small button's side and edge: its hover fill takes that room, and its text lines up with the titles. */
const SIDE = 9

/**
 * The one slim line that ends a sidebar list's open rows and holds what the list keeps back: "10 more · 32 done", each
 * half its own button. Opened, a half reads "Show less" or "Hide done" in the same place, and the line keeps to the
 * edge of the view while its rows scroll past, so the way back is always in reach. Folding leaves the line where it was
 * pressed. Nothing held back draws nothing.
 */
export function ThreadFoldLine({
  fold,
  place,
  onMore,
  onDone,
}: {
  fold: ThreadsFold | null
  place: Place
  onMore: () => void
  onDone?: () => void
}) {
  useLanguage()
  const foldRows = useFoldRows()
  const line = useRef<HTMLDivElement>(null)
  if (!fold) return null
  const { more, done } = fold
  const half = (
    key: string,
    words: FoldText,
    { open, current }: { open: boolean; current?: true },
    act: () => void,
  ) => (
    <FoldButton key={key} open={open} current={current} onClick={() => foldRows(act, line.current)}>
      {t(words.text, words.values)}
    </FoldButton>
  )
  return (
    <div
      ref={line}
      role="group"
      className={cn(
        'fold-line flex h-6 min-w-0 flex-none items-center',
        (more?.open || done?.open) && 'sticky z-5 bg-(--sidebar)',
        // The Chats list's line has other chats' groups after it, so it holds only the lower edge.
        (more?.open || done?.open) && 'bottom-0',
        (more?.open || done?.open) && place !== 'chats' && 'top-0',
      )}
      style={{ paddingLeft: TITLE_AT[place] - SIDE }}
    >
      {more && half('more', foldText.more(more, formatCount), more, onMore)}
      {more && done && (
        <span aria-hidden="true" className="flex-none text-caption text-(--text-3)">
          ·
        </span>
      )}
      {done && onDone && half('done', foldText.done(done, formatCount), done, onDone)}
    </div>
  )
}

/**
 * After the done threads that show: the next step of a long list, read in place. It says when that failed, to try again
 * by the same press, and which hosts' older threads are `missing` for now.
 */
export function MoreDoneLine({
  next,
  missing,
  place,
  onMore,
}: {
  next: DoneLine | null
  missing: readonly string[]
  place: Place
  onMore: () => void
}) {
  useLanguage()
  const foldRows = useFoldRows()
  const line = useRef<HTMLDivElement>(null)
  const away = foldText.missingDone(missing)
  const note = missing.length ? (
    <p
      className="truncate py-1 text-caption text-(--text-3)"
      style={{ paddingLeft: TITLE_AT[place] }}
      title={t(away.text, away.values)}
    >
      {t(away.text, away.values)}
    </p>
  ) : null
  if (!next) return note
  const words = foldText.moreDone(next, formatCount)
  const button = (
    <div
      ref={line}
      className="fold-line flex h-6 min-w-0 flex-none items-center"
      style={{ paddingLeft: TITLE_AT[place] - SIDE }}
    >
      <FoldButton
        busy={next.state === 'loading'}
        onClick={(event) => {
          const list = line.current?.parentElement
          foldRows(onMore, null)
          // The last step takes this button away; the keyboard goes on from the line that folds them.
          if (!line.current && event.detail === 0)
            list?.querySelector<HTMLElement>('.fold-line button:last-of-type')?.focus()
        }}
      >
        {t(words.text, words.values)}
      </FoldButton>
    </div>
  )
  return note ? (
    <>
      {button}
      {note}
    </>
  ) : (
    button
  )
}

function FoldButton({
  open,
  current,
  busy,
  onClick,
  children,
}: {
  open?: boolean
  /** The thread on screen is held in here, so the button takes the selected row's text colour. */
  current?: boolean
  /** Its press is being carried out; it keeps the focus and takes no other. */
  busy?: boolean
  onClick: (event: MouseEvent<HTMLElement>) => void
  children: string
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-expanded={open}
      aria-current={current}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      className="min-w-0 shrink font-normal text-(--text-3) tabular-nums aria-expanded:bg-transparent aria-expanded:text-(--text-3) hover:aria-expanded:bg-fill-hover hover:aria-expanded:text-foreground aria-[current=true]:text-foreground focus-visible:ring-2 focus-visible:ring-inset"
      onClick={(event) => {
        releasePointerFocus(event)
        onClick(event)
      }}
    >
      <span className="truncate" title={children}>
        {children}
      </span>
    </Button>
  )
}
