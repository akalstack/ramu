import { useState } from 'react'
import { ChevronDown, ChevronUp } from '@/icons'
import { DONE_PAGE } from '@ramu/shared/doneThreads'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../../i18n'
import { ThreadList, type ThreadListRow } from './ThreadList'

/** Finished threads pile up, so the list previews the newest few, then shows them a page at a time. */
export const DONE_PREVIEW = 5

/**
 * Which finished threads a Done list shows: the preview (page -1) or page `page` of `DONE_PAGE`, and whether it can go to
 * newer or older ones. Older pages may still be on the hosts (`remaining`) and are read when the person goes there. A
 * list without a preview starts on page 0, which has nothing newer.
 */
export function donePage(loaded: number, remaining: number, page: number, preview = true) {
  if (page < 0) return { start: 0, end: DONE_PREVIEW, newer: false, older: loaded > DONE_PREVIEW || remaining > 0 }
  const start = page * DONE_PAGE
  return {
    start,
    end: start + DONE_PAGE,
    newer: preview || page > 0,
    older: loaded > start + DONE_PAGE || remaining > 0,
  }
}

type DoneHost = { doneRemaining: number; loadOlderDone(): Promise<void> }

export function DoneThreadList({
  rows,
  hosts,
  preview = true,
  arrange,
}: {
  rows: ThreadListRow[]
  hosts: DoneHost[]
  /** Starts on the newest few with Show more, as the sidebar does; without it the list starts on a full page. */
  preview?: boolean
  /** Lays out the page shown, such as adding a heading for each day. */
  arrange?: (page: ThreadListRow[]) => ThreadListRow[]
}) {
  useLanguage()
  const [page, setPage] = useState(preview ? -1 : 0)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const remaining = hosts.reduce((sum, host) => sum + host.doneRemaining, 0)
  // A page past what is loaded (threads were cleaned up or a host went away) falls back to the last one there is.
  const lastPage = Math.max(0, Math.ceil(rows.length / DONE_PAGE) - 1)
  const shown = page > lastPage && !loading ? lastPage : page
  const { start, end, newer, older } = donePage(rows.length, remaining, shown, preview)
  const goOlder = () => {
    const next = shown + 1
    const waiting = hosts.filter((host) => host.doneRemaining > 0)
    // The next page is read from the hosts only when what is loaded cannot fill it.
    if (rows.length >= (next + 1) * DONE_PAGE || !waiting.length) {
      setPage(next)
      return
    }
    setLoading(true)
    setFailed(false)
    void Promise.all(waiting.map((host) => host.loadOlderDone()))
      .then(() => setPage(next))
      .catch(() => setFailed(true))
      .finally(() => setLoading(false))
  }
  return (
    <ThreadList
      rows={arrange ? arrange(rows.slice(start, end)) : rows.slice(start, end)}
      footer={
        (newer || older) && (
          <div className="flex items-center">
            {newer && (
              <Button
                variant="tree"
                onClick={() => setPage(shown - 1)}
                className="h-[30px] min-h-[30px] gap-2 px-2 text-body leading-5 hover:bg-accent"
              >
                <ChevronUp className="size-3.5 flex-none" />
                {shown === 0 ? t('Show less') : t('Newer')}
              </Button>
            )}
            {older && (
              <Button
                variant="tree"
                disabled={loading}
                onClick={goOlder}
                className="h-[30px] min-h-[30px] gap-2 px-2 text-body leading-5 hover:bg-accent"
              >
                {loading
                  ? t('Loading…')
                  : failed
                    ? t('Could not load older threads. Try again')
                    : shown < 0
                      ? t('Show more')
                      : t('Older')}
                {!loading && <ChevronDown className="size-3.5 flex-none" />}
              </Button>
            )}
          </div>
        )
      }
    />
  )
}
