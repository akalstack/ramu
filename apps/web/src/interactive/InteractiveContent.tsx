import { errorText } from '../lib/errors'
import { useOptionalWorkspace } from '../workspace/workspace'
import { isWorkspaceCtx } from '../workspace/workspaceModel'
import { ContentFrame } from './ContentFrame'
import { measuredHere } from './measuredHere'
import { WholeWindow } from './WholeWindow'
import { usePaneShown } from '../workspace/paneShown'
import { observeContentVisibility } from './contentVisibility'
import { useContentDocument } from './useContentDocument'
import { interactiveExport } from '@ramu/shared/interactiveExport'
import { interactiveVersions, canCopyInteractiveState } from '@ramu/shared/interactiveVersions'
import { t, useLanguage } from '../i18n'
import { claimInteractive } from '@ramu/shared/interactiveLease'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { InteractiveDocument, InteractiveReference, InteractiveState } from '@ramu/shared/interactive'
import { interactiveFollowup, readInteractiveState } from '@ramu/shared/interactive'
import { interactiveStorage } from '@ramu/shared/interactiveStorage'
import { INTERACTIVE_FOLLOWUP_EVENT, type InteractiveFollowupDetail } from './followup'
import { appThemeVariables } from './appTheme'
import { useHost } from '../workspace/HostProvider'
import { hostStorageFor } from '../hostStorage'
import { Button } from '../components/desktop-button'
import { GHOST_ICON_BUTTON_CLASS, GHOST_TEXT_BUTTON_CLASS } from '../components/button-classes'
import { Menu, type MenuEntry } from '../Menu'
import { ChatCodeBlock } from '../chat/ChatCodeBlock'
import { artifactKind, type ArtifactInfo } from '@ramu/shared/artifacts'
import { usePageIndex } from '../pages/pageIndex'
import { openPage } from '../pages/openPage'
import { ArtifactKindMark, artifactKindLabel, hostExportEntries, kindExportEntries } from '../pages/ArtifactKindMark'
import type { InteractiveRevision, InteractiveUpdate } from '@ramu/shared/interactiveRevisions'
import {
  InteractiveCarriedValues,
  InteractiveCompare,
  InteractiveVersionRow,
  interactiveAnchor,
} from './InteractiveRevision'
import { Maximize2, Minimize2, Monitor, MoreHorizontal, Smartphone, Tablet, X } from '@/icons'

/** Live documents per renderer; offscreen cards unload, so this only bounds several cards visible together. */
const LIVE_LIMIT = 3
/** Widths a reader can preview the document at; Fit uses the card's own width. */
const VIEWPORTS = [
  { id: 'fit', label: 'Fit to width', width: undefined, Icon: Monitor },
  { id: 'tablet', label: 'Tablet (768 px)', width: 768, Icon: Tablet },
  { id: 'phone', label: 'Phone (390 px)', width: 390, Icon: Smartphone },
] as const
type Viewport = (typeof VIEWPORTS)[number]['id']
/** Last measured height per version, so remounting after scrolling back does not jump. */
const heights = new Map<string, number>()

/** A document is never inserted in the application DOM and never receives a privileged bridge. */
function InteractiveDocumentCard({
  reference,
  versions,
  onClose,
  previous,
  update,
  page,
}: {
  reference: InteractiveReference
  versions?: { load(): void; items: MenuEntry[] }
  onClose?: () => void
  /** The kept page this document belongs to, and whether the card shows a version another thread published. */
  page?: { info: ArtifactInfo | null; elsewhere: boolean }
  /** The version this one replaced, for Compare and carrying values over. */
  previous?: InteractiveReference
  /** A revision of this document the agent is checking now. */
  update?: InteractiveUpdate
}) {
  useLanguage()
  const host = useHost()
  const { invoke } = host
  const ws = useOptionalWorkspace()
  // A kept artifact opens as a tab beside this thread; from anywhere else it opens under Artifacts.
  const openKept = (info: ArtifactInfo) => {
    collapsing.current()
    const thread = ws?.ui.activeTaskId
    if (ws && thread && !isWorkspaceCtx(thread) && ws.task(thread))
      ws.openView(thread, { kind: 'artifact', artifactId: info.id, title: info.title })
    else openPage(info.id, host.id)
  }
  const cache = useMemo(() => interactiveStorage(hostStorageFor(host.id), 'content'), [host.id])
  const [document, setDocument] = useState<InteractiveDocument | null>(() =>
    cache.document(reference.id, reference.version),
  )
  const [error, setError] = useState('')
  const [visible, setVisible] = useState(false)
  const [evicted, setEvicted] = useState(false)
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)
  const [view, setView] = useState<'preview' | 'code'>('preview')
  const [file, setFile] = useState(0)
  const [generation, setGeneration] = useState(0)
  const [viewport, setViewport] = useState<Viewport>('fit')
  const [expanded, setExpanded] = useState(false)
  const width = expanded ? VIEWPORTS.find((entry) => entry.id === viewport)?.width : undefined
  const key = `${reference.id}:${reference.version}`
  const [height, setHeight] = useState(() => heights.get(key) ?? 360)
  const pending = useRef<{ id: string; run: () => void; timer: ReturnType<typeof setTimeout> } | null>(null)
  const requestSequence = useRef(0)
  const loaded = useRef('')
  const frame = useRef<HTMLIFrameElement>(null)
  const root = useRef<HTMLElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const inPlace = useRef(height)
  const wide = useRef(expanded)
  wide.current = expanded
  const collapsing = useRef(() => {})
  const shown = usePaneShown()
  const state = useRef(cache.state(reference.id, reference.version))
  const [comparing, setComparing] = useState(false)
  const [carried, setCarried] = useState<
    { kind: 'moved'; from: number } | { kind: 'kept'; from: number; state: InteractiveState } | null
  >(null)
  // A new version takes the values entered in the one it replaced once, when their meaning is declared the same.
  useEffect(() => {
    if (!previous || state.current) return
    const store = hostStorageFor(host.id)
    const flag = `ramu.interactive.carried.${reference.id}:${reference.version}`
    try {
      if (store.getItem(flag)) return
      store.setItem(flag, '1')
    } catch {
      return
    }
    const saved = cache.state(previous.id, previous.version)
    if (!saved) return
    if (canCopyInteractiveState(previous, reference)) {
      state.current = saved
      cache.saveState(reference.id, reference.version, saved)
      setCarried({ kind: 'moved', from: previous.version })
      setGeneration((n) => n + 1)
    } else setCarried({ kind: 'kept', from: previous.version, state: saved })
  }, [previous, reference, cache, host.id])
  // Scrolling away releases the document; hiding the app pauses it without losing its in-memory playback state.
  const live = !!document && visible && !evicted && !failed && view === 'preview'
  const instance = `${key}:${generation}`
  const html = document?.html
  const { url, error: mountError } = useContentDocument(
    html,
    instance,
    live,
    state,
    document?.reference.network,
    document?.reference.id,
  )
  useEffect(() => {
    setReady(false)
  }, [live, html, instance])
  useEffect(() => {
    if (mountError) {
      setError(mountError)
      setFailed(true)
    }
  }, [mountError])
  useEffect(() => {
    let cancelled = false
    void invoke('interactive.get', reference.sessionId, reference.id, reference.version)
      .then((value) => {
        if (cancelled) return
        cache.saveDocument(value)
        setDocument(value)
        setError('')
      })
      .catch((e) => {
        if (!cancelled) setError(errorText(e))
      })
    return () => {
      cancelled = true
    }
  }, [invoke, cache, reference, host.status])
  useEffect(() => {
    const sendTheme = () => {
      frame.current?.contentWindow?.postMessage(
        {
          ramuInteractive: 1,
          instance,
          type: 'theme',
          value: appThemeVariables(),
        },
        '*',
      )
    }
    const observer = new MutationObserver(sendTheme)
    observer.observe(window.document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-appearance'],
    })
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return
      const m = event.data
      if (!m || m.ramuInteractive !== 1 || m.instance !== instance) return
      if (m.type === 'ready') {
        frame.current?.contentWindow?.postMessage(
          { ramuInteractive: 1, instance, type: 'active', value: !window.document.hidden },
          '*',
        )
        sendTheme()
        setReady(true)
      }
      if (m.type === 'state') {
        const next = readInteractiveState(m.value)
        if (next) {
          state.current = next
          cache.saveState(reference.id, reference.version, next)
          if (pending.current && m.requestId === pending.current.id) {
            const action = pending.current
            pending.current = null
            clearTimeout(action.timer)
            action.run()
          }
        }
      }
      if (m.type === 'height' && Number.isFinite(m.value) && measuredHere(m, frame.current?.clientWidth)) {
        const next = Math.max(48, Math.min(2000, m.value))
        // The height it has across the window is not the one it has in its own place.
        if (!wide.current) heights.set(key, next)
        setHeight(next)
      }
      // A key pressed in the document never reaches the window around it.
      if (m.type === 'escape') collapsing.current()
      // A script error is reported but the document keeps running; Reset reloads the saved version.
      if (m.type === 'error') setError(t('An interaction failed. Reset or ask the agent to revise this version.'))
    }
    window.addEventListener('message', receive)
    return () => {
      observer.disconnect()
      window.removeEventListener('message', receive)
    }
  }, [instance, cache, reference, key])
  useEffect(() => {
    if (!root.current) return
    return observeContentVisibility(root.current, window.document, {
      visible: () => {
        setEvicted(false)
        setVisible(true)
      },
      hidden: () => setVisible(false),
      active: (value) =>
        frame.current?.contentWindow?.postMessage({ ramuInteractive: 1, instance, type: 'active', value }, '*'),
    })
  }, [instance])
  useEffect(() => (live ? claimInteractive(() => setEvicted(true), LIVE_LIMIT) : undefined), [live])
  const resize = () => {
    if (!expanded) inPlace.current = height
    // The window's width gave the document another height; its own place gets back the one it had there.
    else setHeight(inPlace.current)
    setExpanded(!expanded)
  }
  const collapse = () => {
    if (!expanded) return
    resize()
    toggle.current?.focus({ preventScroll: true })
  }
  collapsing.current = collapse
  // Another thread or page came on screen, which it would go on covering.
  useEffect(() => {
    if (!shown) collapsing.current()
  }, [shown])
  const restart = () => {
    setError('')
    setFailed(false)
    setEvicted(false)
    setGeneration((n) => n + 1)
  }
  const capture = (run: () => void) => {
    if (!live || !ready) {
      run()
      return
    }
    if (pending.current) clearTimeout(pending.current.timer)
    const id = `${instance}:${++requestSequence.current}`
    const timer = setTimeout(() => {
      pending.current = null
      setError(t('Could not read the current values. Try again.'))
    }, 1500)
    pending.current = { id, run, timer }
    frame.current?.contentWindow?.postMessage({ ramuInteractive: 1, instance, type: 'snapshot', requestId: id }, '*')
  }
  useEffect(
    () => () => {
      if (pending.current) clearTimeout(pending.current.timer)
    },
    [instance],
  )
  const download = (raw = false) => {
    const run = () => {
      if (!document) return
      // Exports keep the palette the reader is looking at, so they open looking the same.
      const exported = interactiveExport(document, state.current, raw, appThemeVariables())
      const url = URL.createObjectURL(new Blob([exported.html], { type: exported.mimeType }))
      const link = window.document.createElement('a')
      link.href = url
      link.download = exported.name
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
    if (raw) run()
    else capture(run)
  }
  // The thread's composer shows this as a chip and sends the text as hidden context with the next message.
  const stage = (detail: string, text: string) => {
    collapse()
    window.dispatchEvent(
      new CustomEvent<InteractiveFollowupDetail>(INTERACTIVE_FOLLOWUP_EVENT, {
        detail: {
          host: host.id,
          session: reference.sessionId,
          attachment: { id: reference.id, version: reference.version, title: reference.title, detail, text },
        },
      }),
    )
  }
  const reset = () => {
    state.current = null
    cache.saveState(reference.id, reference.version, null)
    restart()
  }
  const files = document?.files ?? []
  const kind = artifactKind(reference.kind)
  // Widths are for looking closely at a page that lays itself out again; a doc keeps its reading width.
  const widths = expanded && view === 'preview' && kind === 'page'
  const notes = [
    ...(page && !page.info && reference.artifactId ? [t('Artifact deleted')] : []),
    ...(page?.elsewhere ? [t('Updated in another thread')] : []),
  ]
  const menu: MenuEntry[] = [
    ...(onClose
      ? []
      : page?.info
        ? [{ key: 'open-page', label: t('Open'), onSelect: () => openKept(page.info!) }]
        : [
            {
              key: 'keep',
              label: t('Keep as artifact'),
              title: t('List it under Artifacts, open it on any device and change it from any thread'),
              onSelect: () =>
                void invoke('artifacts.keep', reference.sessionId, reference.id)
                  .then((kept) => openPage(kept.id, host.id))
                  .catch((e) => setError(errorText(e))),
            },
          ]),
    {
      key: 'ask',
      label: t('Ask about this'),
      title: t('Add this content and its current values to your message'),
      onSelect: () =>
        capture(() =>
          stage(state.current ? t('Current values') : t('As shown'), interactiveFollowup(reference, state.current)),
        ),
    },
    ...(files.length
      ? [
          {
            key: 'code',
            label: view === 'preview' ? t('View code') : t('View preview'),
            onSelect: () => setView(view === 'preview' ? 'code' : 'preview'),
          },
        ]
      : []),
    // Only a page has controls whose values are kept on the device, so there is something to reset.
    ...(kind === 'page' ? [{ key: 'reset', label: t('Reset'), disabled: !document, onSelect: reset }] : []),
    ...(versions
      ? [
          { key: 'versions-sep', separator: true as const },
          { key: 'versions', label: t('Versions'), submenu: versions.items },
        ]
      : []),
    { key: 'export-sep', separator: true },
    ...(kind === 'doc'
      ? kindExportEntries(document, appThemeVariables())
      : [
          { key: 'export', label: t('Export HTML'), disabled: !document, onSelect: () => download() },
          {
            key: 'source',
            label: files.length ? t('Export bundled source') : t('Export source'),
            disabled: !document,
            onSelect: () => download(true),
          },
        ]),
    ...hostExportEntries(kind, reference.title, (format) =>
      invoke('interactive.export', reference.sessionId, reference.id, reference.version, format),
    ),
  ]
  return (
    <WholeWindow open={expanded} onClose={collapse} className="my-1.5">
      <section
        ref={root}
        role={expanded ? 'dialog' : undefined}
        aria-modal={expanded || undefined}
        // Expanding restyles this same element, so the live frame and its state stay as they are. It starts below the
        // title bar, where the system draws its window buttons over the page.
        className={
          expanded
            ? 'fixed inset-4 top-12 z-40 flex flex-col overflow-hidden rounded-xl bg-(--surface) shadow-2xl [-webkit-app-region:no-drag]'
            : 'my-1.5 overflow-hidden rounded-(--radius-m) border border-(--line) bg-(--surface)'
        }
        id={onClose ? undefined : interactiveAnchor(reference.id)}
        aria-label={reference.title}
        aria-describedby={`interactive-summary-${key}`}
      >
        <header className="flex min-h-12 items-center gap-2 py-1.5 pr-1.5 pl-3">
          <ArtifactKindMark kind={kind} named={false} className="flex-none text-muted-foreground" />
          <div className="min-w-0">
            <h3 className="m-0 truncate text-body font-medium" title={reference.title}>
              {reference.title}
            </h3>
            <p className="m-0 flex min-w-0 items-center gap-1 text-caption text-muted-foreground">
              <span className="truncate">
                {[artifactKindLabel(kind), `v${reference.version}`, ...notes].join(' · ')}
              </span>
              {update?.state === 'updating' && (
                <span role="status" className="flex-none animate-pulse motion-reduce:animate-none">
                  · {t('Updating…')}
                </span>
              )}
            </p>
          </div>
          <p id={`interactive-summary-${key}`} className="sr-only">
            {reference.summary}
          </p>
          <div className="ml-auto flex flex-none items-center gap-0.5">
            {page?.info && (
              <Button
                variant="ghost"
                className={`${GHOST_TEXT_BUTTON_CLASS} h-6 min-h-0 flex-none`}
                title={t('Open')}
                onClick={() => openKept(page.info!)}
              >
                <span aria-hidden>{page.info.icon}</span> {t('Artifact')}
              </Button>
            )}
            {widths && (
              <div
                role="group"
                aria-label={t('Preview width')}
                className="mr-1 flex items-center rounded-md bg-fill p-0.5"
              >
                {VIEWPORTS.map(({ id, label, Icon }) => (
                  <Button
                    key={id}
                    variant="ghost"
                    size="icon-sm"
                    aria-pressed={viewport === id}
                    aria-label={t(label)}
                    className={`${GHOST_ICON_BUTTON_CLASS} size-6 min-h-0 aria-pressed:bg-raised aria-pressed:text-foreground`}
                    onClick={() => setViewport(id)}
                  >
                    <Icon size={13} />
                  </Button>
                ))}
              </div>
            )}
            <Button
              ref={toggle}
              variant="ghost"
              size="icon-sm"
              className={GHOST_ICON_BUTTON_CLASS}
              aria-label={expanded ? t('Collapse') : t('Expand')}
              title={expanded ? t('Collapse (Esc)') : t('Expand')}
              aria-pressed={expanded}
              onClick={resize}
            >
              {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </Button>
            <Menu
              label={t('Content actions')}
              icon={<MoreHorizontal size={14} />}
              className={GHOST_ICON_BUTTON_CLASS}
              align="end"
              items={menu}
              onOpen={versions?.load}
            />
            {onClose && (
              <Button
                variant="ghost"
                size="icon-sm"
                className={GHOST_ICON_BUTTON_CLASS}
                aria-label={t('Close')}
                onClick={onClose}
              >
                <X size={14} />
              </Button>
            )}
          </div>
        </header>
        {reference.changes && !onClose && (
          <div className="flex items-center gap-1.5 border-t border-border px-3 py-1 text-caption text-muted-foreground">
            <span className="min-w-0 truncate" title={reference.changes}>
              {t('Updated · v{version}', { version: reference.version })} · {reference.changes}
            </span>
            {previous && (
              <Button
                variant="ghost"
                aria-pressed={comparing}
                className={`${GHOST_TEXT_BUTTON_CLASS} ml-auto h-6 min-h-0 flex-none aria-pressed:bg-raised aria-pressed:text-foreground`}
                onClick={() => setComparing((value) => !value)}
              >
                {t('Compare')}
              </Button>
            )}
          </div>
        )}
        {update?.state === 'failed' && (
          <p role="status" className="m-0 border-t border-border px-3 py-1.5 text-caption text-muted-foreground">
            {t('The latest revision did not publish, so this version is unchanged: {detail}', {
              detail: update.detail,
            })}
          </p>
        )}
        {carried && (
          <div role="status" className="border-t border-border px-3 py-1.5 text-caption text-muted-foreground">
            <div className="flex items-center gap-1.5">
              <span className="min-w-0 flex-1">
                {carried.kind === 'moved'
                  ? t('Your values from v{version} carried over.', { version: carried.from })
                  : t('Values from v{version} could not carry over because this version changed what they mean.', {
                      version: carried.from,
                    })}
              </span>
              {carried.kind === 'moved' && (
                <Button
                  variant="ghost"
                  className={`${GHOST_TEXT_BUTTON_CLASS} h-6 min-h-0`}
                  onClick={() => {
                    setCarried(null)
                    reset()
                  }}
                >
                  {t('Undo')}
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                className={`${GHOST_ICON_BUTTON_CLASS} size-6`}
                aria-label={t('Dismiss')}
                onClick={() => setCarried(null)}
              >
                <X size={12} />
              </Button>
            </div>
            {carried.kind === 'kept' && <InteractiveCarriedValues state={carried.state} />}
          </div>
        )}
        {comparing && previous && <InteractiveCompare previous={previous} current={reference} document={document} />}
        {view === 'code' && files.length > 0 ? (
          <div className="flex max-h-[640px] min-h-60">
            <nav aria-label={t('Files')} className="w-44 flex-none overflow-y-auto border-r border-border p-1">
              {files.map((entry, index) => (
                <Button
                  key={entry.path}
                  variant="ghost"
                  aria-current={file === index ? 'true' : undefined}
                  className={`${GHOST_TEXT_BUTTON_CLASS} w-full justify-start truncate px-2 aria-[current=true]:bg-hover aria-[current=true]:text-foreground`}
                  title={entry.path}
                  onClick={() => setFile(index)}
                >
                  {entry.path}
                </Button>
              ))}
            </nav>
            <div className="min-w-0 flex-1 overflow-auto px-3 pt-2">
              {files[file]?.encoding === 'base64' ? (
                <p className="text-muted-foreground">{t('Binary asset · bundled into the document')}</p>
              ) : (
                <ChatCodeBlock source={files[file]?.content ?? ''} hint={files[file]?.path.split('.').pop()} />
              )}
            </div>
          </div>
        ) : (
          <div
            className={`${expanded ? 'min-h-0 flex-1 overflow-auto' : ''} ${width ? 'flex justify-center bg-fill px-3 py-4' : ''}`}
          >
            <div
              className={`relative ${width ? 'max-w-full overflow-hidden rounded-lg bg-(--surface)' : ''}`}
              style={{ height: live && url ? height : undefined, width }}
            >
              {live && url && (
                <ContentFrame
                  ref={frame}
                  key={url}
                  title={reference.title}
                  onLoad={() => {
                    if (loaded.current === url) {
                      setError(t('Document navigation is unavailable. Run it again to load the saved version.'))
                      setFailed(true)
                    }
                    loaded.current = url
                  }}
                  url={url}
                  ready={ready}
                />
              )}
              {!(live && url && ready) && (
                <InteractivePoster
                  document={document}
                  title={reference.title}
                  height={height}
                  overlay={live && !!url}
                  paused={!!document && (evicted || failed)}
                  onResume={restart}
                />
              )}
            </div>
          </div>
        )}
        {error && (
          <p role="status" className="m-0 border-t border-border px-3 py-2 text-caption text-muted-foreground">
            {error}
            {document ? t(' Saved content is available on this device.') : ''}
          </p>
        )}
      </section>
    </WholeWindow>
  )
}

/** Shown while the live document loads, after it stops, or before the bytes arrive. */
function InteractivePoster({
  document,
  title,
  height,
  overlay,
  paused,
  onResume,
}: {
  document: InteractiveDocument | null
  title: string
  height: number
  overlay: boolean
  paused: boolean
  onResume(): void
}) {
  useLanguage()
  return (
    <div
      className={`${overlay ? 'absolute inset-0' : 'relative'} flex items-center justify-center overflow-hidden bg-(--surface)`}
      style={{ height }}
      aria-busy={!paused}
    >
      {document?.preview ? (
        <img
          src={document.preview}
          alt={t('Preview of {title}', { title })}
          className={`max-h-full max-w-full object-contain ${paused ? 'opacity-60' : 'animate-pulse motion-reduce:animate-none'}`}
        />
      ) : (
        <span className="text-caption text-muted-foreground">{t('Loading…')}</span>
      )}
      {paused && (
        <Button className="absolute" onClick={onResume}>
          {t('Run again')}
        </Button>
      )}
    </div>
  )
}

/** Another version opens in a separate viewer; the historical card is never rewritten. */
function InteractiveContentBrowser({
  reference,
  previous,
  update,
  page,
}: {
  reference: InteractiveReference
  previous?: InteractiveReference
  update?: InteractiveUpdate
  page?: { info: ArtifactInfo | null; elsewhere: boolean }
}) {
  useLanguage()
  const { id: hostId, invoke } = useHost()
  const [versions, setVersions] = useState<InteractiveReference[] | null>(null)
  const [cached, setCached] = useState(false)
  const [selected, setSelected] = useState<InteractiveReference | null>(null)
  const load = () => {
    void invoke('interactive.list', reference.sessionId)
      .then((list) => {
        setVersions(interactiveVersions(reference, list))
        setCached(false)
      })
      .catch(() => {
        setVersions(interactiveVersions(reference, interactiveStorage(hostStorageFor(hostId), 'content').references()))
        setCached(true)
      })
  }
  const items: MenuEntry[] = versions
    ? [
        ...(cached ? [{ key: 'cached', heading: t('Host unavailable. Showing cached versions.') }] : []),
        ...versions.map((version) => ({
          key: String(version.version),
          label: `v${version.version}${version.version === reference.version ? ` · ${t('This turn')}` : ''}`,
          selected: (selected?.version ?? reference.version) === version.version,
          onSelect: () => setSelected(version.version === reference.version ? null : version),
        })),
      ]
    : [{ key: 'loading', label: t('Loading…'), disabled: true }]
  return (
    <div>
      <InteractiveDocumentCard
        key={`${reference.id}:${reference.version}`}
        reference={reference}
        versions={{ load, items }}
        previous={previous}
        update={update}
        page={page}
      />
      {selected && selected.version !== reference.version && (
        <InteractiveDocumentCard
          key={`${selected.id}:${selected.version}`}
          reference={selected}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  )
}

/** One live card per document: the newest version in full, every older one collapsed to a row in its place. */
export function InteractiveContent({
  reference,
  revision,
  update,
}: {
  reference: InteractiveReference
  revision?: InteractiveRevision
  update?: InteractiveUpdate
}) {
  const { id, invoke } = useHost()
  const index = usePageIndex()
  const info = index.pages.get(reference.id) ?? null
  const replaced = !!revision && revision.latest.version > reference.version
  // A kept page's live card follows the page, so a version another thread published shows here too.
  const [current, setCurrent] = useState<InteractiveReference | null>(null)
  const newer = !replaced && info && info.version > reference.version ? info.version : null
  useEffect(() => {
    if (!newer) return setCurrent(null)
    let cancelled = false
    void invoke('artifacts.document', reference.id, newer)
      .then((document) => !cancelled && setCurrent(document.reference))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [invoke, reference.id, newer])
  if (replaced) return <InteractiveVersionRow reference={reference} revision={revision} />
  const shown = current ?? reference
  const previous = current ? reference : revision?.versions.find((entry) => entry.version < reference.version)
  return (
    <InteractiveContentBrowser
      key={`${id}:${shown.sessionId}:${shown.id}:${shown.version}`}
      reference={shown}
      previous={previous}
      update={update}
      page={index.loaded || info ? { info, elsewhere: !!current } : undefined}
    />
  )
}
