import { useEffect, useRef, useState } from 'react'
import { useLanguage } from '../i18n'
import { showFrameScrollbar } from '../lib/floatingScrollbars'
import { DocumentToolbar, MAX_ZOOM, MIN_ZOOM, stepZoom, zoomKey } from './DocumentToolbar'
import type { DocumentProps } from './documentProps'
import { OfficeError } from './officeArchive'
import { readOffice } from './readOffice'
import { WORD_FRAME, wordLink, wordPages } from './wordPages'

/** Space beside a page fitted to the width. */
const PAGE_MARGIN = 32

/** A Word file's pages, read-only, in a frame that runs nothing and loads nothing. */
export default function WordViewer({ bytes, name, navigation, onState }: DocumentProps) {
  useLanguage()
  const frame = useRef<HTMLIFrameElement>(null)
  // The frame's own page, once it has loaded.
  const [page, setPage] = useState<Document | null>(null)
  const [paper, setPaper] = useState(0)
  const [room, setRoom] = useState(0)
  // Null while fitted, which follows the pane.
  const [chosen, setChosen] = useState<number | null>(null)
  const fitted = paper && room ? Math.max(MIN_ZOOM, Math.min(1.25, (room - PAGE_MARGIN) / paper)) : null
  const scale = paper ? (chosen ?? fitted) : null
  const report = useRef(onState)
  const keys = useRef<(event: KeyboardEvent) => boolean>(() => false)
  const wheel = useRef<(event: WheelEvent) => void>(() => {})
  useEffect(() => {
    report.current = onState
    keys.current = (event) =>
      zoomKey(event, {
        onStep: (direction) => scale && setChosen(stepZoom(scale, direction)),
        onFit: () => setChosen(null),
      })
    wheel.current = (event) => {
      const factor = Math.exp(-Math.max(-60, Math.min(60, event.deltaY)) * 0.01)
      if (scale) setChosen(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, scale * factor)))
    }
  })

  useEffect(() => {
    const element = frame.current!
    const observer = new ResizeObserver(() => {
      // A tab out of sight has no width; its pages keep the one they had.
      if (element.clientWidth) setRoom(element.clientWidth)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // Nothing in the frame runs, so the app answers its clicks and keys.
  useEffect(() => {
    if (!page) return
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('a')
      if (!link) return
      event.preventDefault()
      const to = wordLink(link.getAttribute('href'))
      if (to && 'url' in to) window.open(to.url, '_blank', 'noopener,noreferrer')
      else if (to) page.getElementById(to.place)?.scrollIntoView()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      // A key the viewer has no use for goes on to the app, as from any other pane.
      const { key, code, metaKey, ctrlKey, altKey, shiftKey, repeat } = event
      if (
        keys.current(event) ||
        !frame.current?.dispatchEvent(
          new KeyboardEvent('keydown', {
            key,
            code,
            metaKey,
            ctrlKey,
            altKey,
            shiftKey,
            repeat,
            bubbles: true,
            cancelable: true,
          }),
        )
      )
        event.preventDefault()
    }
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      wheel.current(event)
    }
    page.addEventListener('click', onClick)
    page.addEventListener('auxclick', onClick)
    page.addEventListener('keydown', onKeyDown)
    page.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      page.removeEventListener('click', onClick)
      page.removeEventListener('auxclick', onClick)
      page.removeEventListener('keydown', onKeyDown)
      page.removeEventListener('wheel', onWheel)
    }
  }, [page])

  useEffect(() => {
    if (!page) return
    const stop = new AbortController()
    const draw = async () => {
      const answer = await readOffice('word', bytes, stop.signal)
      if (!('word' in answer)) return
      const nodes = await wordPages(answer.word)
      if (stop.signal.aborted) return
      const scroller = page.scrollingElement
      const top = scroller?.scrollTop ?? 0
      page.body.replaceChildren(...nodes)
      const first = page.querySelector<HTMLElement>('section.docx')
      if (!first) throw new OfficeError('broken')
      setPaper(first.offsetWidth)
      scroller?.scrollTo({ top })
      report.current({ ready: true })
    }
    draw().catch((error: unknown) => {
      if (!stop.signal.aborted) report.current({ problem: error instanceof OfficeError ? error.problem : 'broken' })
    })
    return () => stop.abort()
  }, [page, bytes])

  useEffect(() => (page ? showFrameScrollbar(page) : undefined), [page])

  useEffect(() => {
    if (page && scale) page.body.style.zoom = String(scale)
  }, [page, scale])

  return (
    <div className="relative min-h-0 min-w-0 flex-1 bg-surface">
      <iframe
        ref={frame}
        title={name}
        sandbox="allow-same-origin"
        srcDoc={WORD_FRAME}
        // A frame whose scheme differs from its page's is given an opaque background.
        className="absolute inset-0 h-full w-full border-0 [color-scheme:light]"
        onLoad={(event) => setPage(event.currentTarget.contentDocument)}
      />
      <DocumentToolbar
        scale={scale}
        onScale={setChosen}
        onFit={() => setChosen(null)}
        fitted={chosen === null}
        navigation={navigation}
      />
    </div>
  )
}
