import { useEffect, useRef, useState } from 'react'
import * as pdfjs from 'pdfjs-dist'
// After the library: the page view reads it from the global the library sets. Imported plainly, since awaiting it here
// would make the bundler split the window's startup code into dozens of files.
import * as pages from 'pdfjs-dist/web/pdf_viewer.mjs'
import { FileLock, Search } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { t, useLanguage } from '../i18n'
import { FindBar } from '../chat/FindBar'
import { VIEWER_TOOL_CLASS } from '../chat/ViewerDialog'
import { DocumentToolbar, MAX_ZOOM, MIN_ZOOM, stepZoom, zoomKey } from './DocumentToolbar'
import { ViewerDivider } from '../chat/ViewerDialog'
import type { DocumentProps } from './documentProps'
import { openPdf } from './pdfAssets'
import './pdf.css'

/** Names each page for a screen reader; the library's own words come in English only. */
const labels = {
  getLanguage: () => 'en',
  getDirection: () => 'ltr',
  get: (_ids: unknown, _args: unknown, fallback?: string) => Promise.resolve(fallback ?? ''),
  translate: () => Promise.resolve(),
  translateOnce: () => Promise.resolve(),
  destroy: () => Promise.resolve(),
  pause() {},
  resume() {},
} as unknown as InstanceType<typeof pages.GenericL10n>

function createView(container: HTMLDivElement) {
  const bus = new pages.EventBus()
  const links = new pages.PDFLinkService({
    eventBus: bus,
    // A new window, which the app never opens: it hands the address to the person's own choice for links.
    externalLinkTarget: pages.LinkTarget.BLANK,
    externalLinkRel: 'noopener noreferrer nofollow',
  })
  const finder = new pages.PDFFindController({ eventBus: bus, linkService: links })
  const viewer = new pages.PDFViewer({
    container,
    eventBus: bus,
    linkService: links,
    findController: finder,
    l10n: labels,
    // Form fields are drawn as they were filled in, not as fields to fill.
    annotationMode: pdfjs.AnnotationMode.ENABLE,
    imagesRightClickMinSize: -1,
  })
  links.setViewer(viewer)
  return { bus, links, finder, viewer }
}

/** A PDF's pages, drawn only near where it is being read, with text to select, search and follow links in. */
export default function PdfViewer({ bytes, name, navigation, onState }: DocumentProps) {
  useLanguage()
  const container = useRef<HTMLDivElement>(null)
  const view = useRef<ReturnType<typeof createView> | null>(null)
  const [page, setPage] = useState(1)
  const [typedPage, setTypedPage] = useState<string | null>(null)
  const [count, setCount] = useState(0)
  const [scale, setScale] = useState<number | null>(null)
  const [fitted, setFitted] = useState(true)
  const password = useRef<string | null>(null)
  const [asking, setAsking] = useState<{ wrong: boolean; answer: (password: string) => void } | null>(null)
  const [finding, setFinding] = useState(false)
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState({ current: 0, total: 0 })
  const field = useRef<HTMLInputElement>(null)
  const report = useRef(onState)
  useEffect(() => {
    report.current = onState
  })

  useEffect(() => {
    const element = container.current!
    const created = createView(element)
    view.current = created
    const { bus, viewer } = created
    bus.on('pagechanging', ({ pageNumber }: { pageNumber: number }) => setPage(pageNumber))
    bus.on('scalechanging', ({ scale, presetValue }: { scale: number; presetValue?: string }) => {
      setScale(scale)
      setFitted(presetValue === 'page-width' || presetValue === 'auto')
    })
    const counted = ({ matchesCount }: { matchesCount: { current: number; total: number } }) => setMatches(matchesCount)
    bus.on('updatefindmatchescount', counted)
    bus.on('updatefindcontrolstate', counted)
    bus.on('pagerendered', ({ source, pageNumber }: { source: { div: HTMLElement }; pageNumber: number }) =>
      source.div.setAttribute('aria-label', t('Page {0}', { '0': pageNumber })),
    )
    // Pages fitted to the width stay fitted as the pane is resized.
    const observer = new ResizeObserver(() => {
      // A tab out of sight has no width to fit.
      if (!element.clientWidth) return
      const value = viewer.currentScaleValue
      if (viewer.pagesCount && (value === 'page-width' || value === 'auto')) viewer.currentScaleValue = value
      viewer.update()
    })
    observer.observe(element)
    // A trackpad pinch arrives as a wheel with Ctrl held. React listens passively, which cannot stop the page zooming.
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const factor = Math.exp(-Math.max(-60, Math.min(60, event.deltaY)) * 0.01)
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, viewer.currentScale * factor))
      viewer.updateScale({
        scaleFactor: next / viewer.currentScale,
        drawingDelay: 300,
        origin: [event.clientX, event.clientY],
      })
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      observer.disconnect()
      element.removeEventListener('wheel', onWheel)
      view.current = null
      created.finder.setDocument(undefined as never)
      created.links.setDocument(null)
      viewer.setDocument(null as never)
      viewer.cleanup()
    }
  }, [])

  const opened = useRef<(() => void) | null>(null)
  useEffect(() => {
    let active = true
    const { task, close } = openPdf(bytes)
    let tried = false
    task.onPassword = (answer: (password: string) => void, reason: number) => {
      if (!active) return
      // A file that changed on disk usually keeps its password.
      if (password.current !== null && !tried) {
        tried = true
        return answer(password.current)
      }
      report.current({ ready: true })
      setAsking({
        wrong: reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD,
        answer: (typed) => {
          password.current = typed
          tried = true
          answer(typed)
        },
      })
    }
    task.promise.then(
      (document) => {
        const current = view.current
        if (!active || !current) return close()
        const element = container.current!
        const { viewer, links, finder, bus } = current
        const before = opened.current
          ? { value: viewer.currentScaleValue, top: element.scrollTop, left: element.scrollLeft }
          : null
        bus.on(
          'pagesinit',
          () => {
            // `auto` fits the width without blowing a page up past 125% in a wide window.
            viewer.currentScaleValue = before?.value || 'auto'
            element.scrollTo({ top: before?.top ?? 0, left: before?.left ?? 0, behavior: 'instant' })
          },
          { once: true },
        )
        links.setDocument(document)
        finder.setDocument(document)
        viewer.setDocument(document)
        // The pages on screen stay until the new ones take their place.
        opened.current?.()
        opened.current = close
        setCount(document.numPages)
        setPage(viewer.currentPageNumber)
        setAsking(null)
        report.current({ ready: true })
      },
      () => {
        close()
        if (active) report.current({ problem: 'broken' })
      },
    )
    return () => {
      active = false
      if (opened.current !== close) close()
    }
  }, [bytes])
  useEffect(() => () => opened.current?.(), [])

  const find = (value: string, step?: 1 | -1) =>
    view.current?.bus.dispatch('find', {
      source: null,
      type: step ? 'again' : '',
      query: value,
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious: step === -1,
      matchDiacritics: false,
    })
  const openFind = () => {
    setFinding(true)
    requestAnimationFrame(() => {
      field.current?.focus()
      field.current?.select()
    })
  }
  const closeFind = () => {
    setFinding(false)
    view.current?.bus.dispatch('findbarclose', { source: null })
    container.current?.focus({ preventScroll: true })
  }
  const zoom = (value: number) => {
    if (view.current && count) view.current.viewer.currentScale = value
  }
  const fit = () => {
    if (view.current && count) view.current.viewer.currentScaleValue = 'page-width'
  }
  const goToTyped = () => {
    const number = Number(typedPage)
    if (typedPage?.trim() && Number.isInteger(number) && view.current)
      view.current.viewer.currentPageNumber = Math.max(1, Math.min(count, number))
    setTypedPage(null)
  }

  return (
    <div
      className="ramu-pdf relative min-h-0 min-w-0 flex-1 bg-surface"
      onKeyDown={(event) => {
        if (asking) return
        if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f')
          openFind()
        else if (!zoomKey(event, { onStep: (direction) => scale && zoom(stepZoom(scale, direction)), onFit: fit }))
          return
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      <div
        ref={container}
        tabIndex={0}
        role="region"
        aria-label={name}
        className="absolute inset-0 overflow-auto outline-none"
        style={{ visibility: asking ? 'hidden' : undefined }}
      >
        <div className="pdfViewer" />
      </div>
      {finding && !asking && (
        <FindBar
          label={t('Find in document')}
          field={field}
          query={query}
          count={matches.total}
          current={matches.current - 1}
          onQuery={(value) => {
            setQuery(value)
            find(value)
          }}
          onStep={(direction) => find(query, direction)}
          onClose={closeFind}
        />
      )}
      {asking ? (
        <PasswordForm wrong={asking.wrong} onAnswer={asking.answer} />
      ) : (
        <DocumentToolbar
          scale={count ? scale : null}
          onScale={zoom}
          onFit={fit}
          fitted={fitted}
          navigation={navigation}
        >
          <Input
            size="sm"
            className="w-12 px-1! text-center tabular-nums"
            inputMode="numeric"
            aria-label={t('Page number')}
            disabled={!count}
            value={typedPage ?? String(page)}
            onChange={(event) => setTypedPage(event.target.value)}
            onFocus={(event) => event.target.select()}
            onBlur={goToTyped}
            onKeyDown={(event) => {
              if (event.key === 'Enter') goToTyped()
            }}
          />
          <span className="px-1.5 text-control whitespace-nowrap text-muted-foreground tabular-nums">
            {t('of {0}', { '0': count || '…' })}
          </span>
          <ViewerDivider />
          <Button
            variant="ghost"
            size="icon-sm"
            round
            className={VIEWER_TOOL_CLASS}
            aria-label={t('Find in document')}
            title={t('Find in document (⌘F)')}
            disabled={!count}
            onClick={openFind}
          >
            <Search size={15} />
          </Button>
        </DocumentToolbar>
      )}
    </div>
  )
}

function PasswordForm({ wrong, onAnswer }: { wrong: boolean; onAnswer: (password: string) => void }) {
  const [value, setValue] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [wrong])
  return (
    <Empty className="absolute inset-0 bg-surface">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FileLock />
        </EmptyMedia>
        <EmptyTitle>{t('This PDF has a password')}</EmptyTitle>
        <EmptyDescription>{t('Enter it to open the file. Ramu does not keep it.')}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <form
          className="flex w-full max-w-72 flex-col gap-1.5"
          onSubmit={(event) => {
            event.preventDefault()
            if (value) onAnswer(value)
          }}
        >
          <div className="flex gap-2">
            <Input
              ref={input}
              type="password"
              autoComplete="off"
              aria-label={t('Password')}
              aria-invalid={wrong || undefined}
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
            <Button type="submit" size="lg" disabled={!value}>
              {t('Open')}
            </Button>
          </div>
          {wrong && (
            <p className="m-0 text-left text-caption text-bad" role="alert">
              {t('That password didn’t work.')}
            </p>
          )}
        </form>
      </EmptyContent>
    </Empty>
  )
}
