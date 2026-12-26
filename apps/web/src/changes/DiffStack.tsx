import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { notify } from '@/components/app-toaster'
import { isLargeDiff } from '@ramu/shared/largeDiff'
import { nextUnviewed } from '@ramu/shared/review/nextUnviewed'
import { fileInView, fileToStep, useDiffSteps, useDiffViewed, type DiffStep } from '../git/diffSteps'
import { enterReviewFile } from '../git/ReviewDiff'
import { TOAST_MS } from '../chat/notificationCenter'
import { t, useLanguage } from '../i18n'
import { DeferredReviewFile } from './DeferredReviewFile'
import type { StackFile } from './DiffCard'
import { LargeDiffBanner } from './LargeDiffBanner'
import { useReviewLayout } from './useReviewLayout'

const send = (event: string, detail: object) => window.dispatchEvent(new CustomEvent(event, { detail }))

/**
 * Changed files read one under another, whichever changes they are: uncommitted, a branch's, a commit's or a run's.
 * Each file's header stays pinned while its diff scrolls past, steps go from change to change across files, and a tick
 * goes on to the next file not viewed. A large change shows one file at a time.
 */
export function DiffStack<F extends StackFile>({
  files,
  viewedFiles,
  onViewed,
  prepare,
  reveal,
  visible,
  bar,
  intro,
  after,
  card,
  children,
}: {
  files: readonly F[]
  viewedFiles: ReadonlySet<string>
  onViewed?: (file: F, viewed: boolean) => void
  /** Reads the file likely to be shown next, so it is there at once. */
  prepare?: (file: F) => void
  /** The file picked in the list beside this; a new `request` brings it into view again. */
  reveal?: { fileId: string; request: unknown } | null
  visible: boolean
  /** The strip above the files, which stays while they scroll. */
  bar?: ReactNode
  /** What comes before the files and scrolls with them. */
  intro?: ReactNode
  after?: ReactNode
  card: (
    file: F,
    state: { viewed: boolean; onViewed?: (viewed: boolean) => void; sideBySide: boolean; visible: boolean },
  ) => ReactNode
  /** Shown in place of the files. */
  children?: ReactNode
}) {
  useLanguage()
  const [activeFileId, setActiveFileId] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const page = useRef<HTMLDivElement | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const { split, measure } = useReviewLayout()
  const attachPage = useCallback(
    (element: HTMLDivElement | null) => {
      page.current = element
      measure(element)
    },
    [measure],
  )
  const changedLines = useMemo(
    () => files.reduce((sum, file) => sum + (file.addedLines ?? 0) + (file.removedLines ?? 0), 0),
    [files],
  )
  const large = isLargeDiff(files.length, changedLines)
  const oneAtATime = large && !showAll
  const activeIndex = Math.max(
    0,
    files.findIndex((file) => file.id === activeFileId),
  )
  const shown = oneAtATime && files.length ? [files[activeIndex]!] : files
  useEffect(() => {
    const activate = (event: Event) => {
      const fileId = (event as CustomEvent).detail?.fileId
      if (fileId) setActiveFileId(fileId)
    }
    window.addEventListener('ramu:review-file', activate)
    window.addEventListener('ramu:review-line', activate)
    return () => {
      window.removeEventListener('ramu:review-file', activate)
      window.removeEventListener('ramu:review-line', activate)
    }
  }, [])
  const cardOf = (fileId: string) =>
    root.current?.querySelector<HTMLElement>(`[data-file-id="${CSS.escape(fileId)}"]`) ?? null
  /** Opens a file and, once it is there, brings its header to the top. */
  const show = (fileId: string) => {
    send('ramu:review-file', { fileId })
    bringUp(fileId)
  }
  const bringUp = (fileId: string) => cardOf(fileId)?.scrollIntoView({ block: 'start', behavior: 'instant' })

  const revealed = useRef<unknown>(null)
  const revealId = reveal && files.some((file) => file.id === reveal.fileId) ? reveal.fileId : null
  const request = reveal?.request
  useEffect(() => {
    if (!revealId || revealed.current === request) return
    revealed.current = request
    send('ramu:review-file', { fileId: revealId })
    const frame = requestAnimationFrame(() => bringUp(revealId))
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per request, when its file is listed
  }, [revealId, request])

  /** Goes on into a file: to its first (or last) change, or to its header while it has no lines to step through. */
  const enter = (fileId: string, direction: DiffStep) => {
    send('ramu:review-file', { fileId })
    const landed = enterReviewFile(fileId, direction)
    requestAnimationFrame(() => {
      const next = cardOf(fileId)
      if (!landed) next?.scrollIntoView({ block: 'start', behavior: 'instant' })
      // Focus follows, so the shortcut and a second press of the button act on this file rather than the one left.
      const from = document.activeElement?.closest<HTMLElement>('[data-file-id]')
      if (from && root.current?.contains(from) && from.dataset.fileId !== fileId)
        (next?.querySelector<HTMLElement>(`.review-nav[data-step="${direction}"]`) ?? root.current).focus({
          preventScroll: true,
        })
    })
  }
  const goOn = (fileId: string, direction: DiffStep) => {
    const next = fileToStep(files, viewedFiles, fileId, direction)
    if (next) return enter(next, direction)
    notify.add({
      id: 'diff-end',
      type: 'info',
      timeout: TOAST_MS.info,
      title: direction === 'next' ? t('That was the last change.') : t('That was the first change.'),
    })
  }
  const step = (fileId: string, direction: DiffStep, button = false) => {
    const at = cardOf(fileId)
    if (!at || !files.some((file) => file.id === fileId)) return
    if (at.querySelector('.review-diff')) send('ramu:review-nav', { fileId, direction })
    // The buttons of a folded file open it. The shortcut passes it by, as it does a file drawn or without text.
    else if (button && at.querySelector('[data-folded]')) enter(fileId, direction)
    else goOn(fileId, direction)
  }
  const handlers = useRef({ goOn, step })
  handlers.current = { goOn, step }
  useEffect(() => {
    const pressed = (event: Event) => {
      const { fileId, direction, button } = (event as CustomEvent).detail
      handlers.current.step(fileId, direction, button)
    }
    // Sent by a diff stepped past its last or first change.
    const left = (event: Event) => {
      const { fileId, direction } = (event as CustomEvent).detail
      if (cardOf(fileId)) handlers.current.goOn(fileId, direction)
    }
    window.addEventListener('ramu:review-step', pressed)
    window.addEventListener('ramu:review-nav-file', left)
    return () => {
      window.removeEventListener('ramu:review-step', pressed)
      window.removeEventListener('ramu:review-nav-file', left)
    }
  }, [])
  /** The card holding focus, else the one at the top of the view: what the step and Viewed shortcuts act on. */
  const currentFile = () => {
    const scroller = root.current
    // Past 80px of a card it is the one being read, not the one scrolled away.
    const at = scroller && fileInView(scroller, '[data-file-id]', scroller.getBoundingClientRect().top + 40)
    return files.find((file) => file.id === at?.dataset.fileId)
  }
  useDiffSteps(page, (direction) => {
    const file = currentFile()
    if (file) step(file.id, direction)
  })

  const setViewed = (file: F, viewed: boolean) => {
    if (!onViewed) return
    const next = viewed ? nextUnviewed(files, viewedFiles, file.id) : null
    // Folding this file and going to the next one is drawn in one step: a frame between them read as a flicker.
    flushSync(() => {
      onViewed(file, viewed)
      send('ramu:review-ticked', { fileId: file.id, viewed })
      if (next) send('ramu:review-file', { fileId: next })
    })
    if (!next) return
    // Focus stays with the review, not on the file just left, so the next shortcut acts on the file now in view.
    root.current?.focus({ preventScroll: true })
    bringUp(next)
  }
  useDiffViewed(page, () => {
    const file = currentFile()
    if (file) setViewed(file, !viewedFiles.has(file.id))
  })

  const upNext = oneAtATime
    ? (files.find((file) => file.id === nextUnviewed(files, viewedFiles, files[activeIndex]!.id)) ??
      files[activeIndex + 1])
    : undefined
  const preparing = useRef(prepare)
  preparing.current = prepare
  useEffect(() => {
    if (visible && upNext) preparing.current?.(upNext)
  }, [visible, upNext])

  return (
    <div
      ref={attachPage}
      data-diff-steps
      className="review-page isolate flex h-full min-h-0 w-full min-w-0 flex-1 flex-col bg-surface [container-type:inline-size]"
    >
      {bar}
      {/* Apart from what scrolls, so it stays still whichever file comes in under it. */}
      {large && !children && (
        <LargeDiffBanner
          oneAtATime={oneAtATime}
          activeIndex={activeIndex}
          count={files.length}
          onStep={(delta) => show(files[activeIndex + delta]!.id)}
          onToggleAll={() => setShowAll(!showAll)}
        />
      )}
      <OverlayScrollArea
        className="min-h-0 flex-1"
        viewportClassName="changes-page pair-review changes-tab h-full"
        viewportRef={root}
        viewportProps={{ tabIndex: -1 }}
        contentClassName="flex flex-col min-h-full"
      >
        {intro}
        <div className="review-main min-w-0 flex flex-col">
          {children ?? (
            <div className="review-file-stack flex flex-col">
              {shown.map((file) => (
                <DeferredReviewFile key={file.id} file={file} visible={visible} now={oneAtATime}>
                  {card(file, {
                    viewed: viewedFiles.has(file.id),
                    onViewed: onViewed && ((viewed) => setViewed(file, viewed)),
                    sideBySide: split,
                    visible,
                  })}
                </DeferredReviewFile>
              ))}
            </div>
          )}
          {after}
        </div>
      </OverlayScrollArea>
    </div>
  )
}
