import { useCallback, useEffect, useRef, useState } from 'react'
import { Textarea } from '@/components/desktop-input'
import {
  Bug,
  Globe,
  MessageSquarePlus,
  Monitor,
  MoreHorizontal,
  MousePointerClick,
  PenLine,
  Play,
  Smartphone,
  Square,
  Tablet,
  X,
} from '@/icons'
import type { InteractiveDocument, InteractiveState } from '@ramu/shared/interactive'
import { editableSource, type ArtifactInfo, type ArtifactRun, type ArtifactVersion } from '@ramu/shared/artifacts'
import { interactiveExport } from '@ramu/shared/interactiveExport'
import { Button } from '../components/desktop-button'
import { SegmentedControl, SegmentedItem } from '../components/choice-group'
import { EmojiPicker } from '@/components/emoji-picker'
import { Input } from '../components/desktop-input'
import { GHOST_ICON_BUTTON_CLASS, GHOST_TEXT_BUTTON_CLASS } from '../components/button-classes'
import { Dialog, Menu, type MenuEntry } from '../Menu'
import { moveProject } from '@ramu/shared/workspace/projectOrder'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime, useWorkspace } from '../workspace/workspace'
import { notifyError } from '../chat/Notifications'
import { useViewOnly } from '../composer/useViewOnly'
import { ContentFrame } from '../interactive/ContentFrame'
import { useContentDocument } from '../interactive/useContentDocument'
import { appThemeVariables } from '../interactive/appTheme'
import { usePageBridge, type PickedElement } from './usePageBridge'
import { GrantSheet, PageSettings, runStatusLabel } from './PageSettings'
import { openPage } from './openPage'
import { PublishDialog } from './PublishDialog'
import { MakeProjectDialog } from './MakeProjectDialog'
import { useArtifactApp } from './artifactApp'
import { AppIconDialog } from './AppIconDialog'
import { ArtifactKindMark, hostExportEntries, kindExportEntries } from './ArtifactKindMark'
import { DocOutline, docOutline } from './DocOutline'
import { DocRichEditor } from '../deferredViews'
import { richTextFits } from './richTextFits'
import { RefreshStatus } from './RefreshStatus'
import { observeContentVisibility } from '../interactive/contentVisibility'
import { onHostChanges } from '../workspace/hostChanges'

const VIEWPORTS = [
  { id: 'fit', label: 'Fit to width', width: undefined, Icon: Monitor },
  { id: 'tablet', label: 'Tablet (768 px)', width: 768, Icon: Tablet },
  { id: 'phone', label: 'Phone (390 px)', width: 390, Icon: Smartphone },
] as const

const message = (error: unknown) =>
  error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : String(error)

/** One page, full window: its frame, toolbar, runs, questions about its records and everything the person can do with it. */

/** A narrow pane keeps the bar's icons and drops their words, so the title and the menu stay in view. */
const BAR_LABEL_CLASS = '@max-[560px]/detail:sr-only'

export function PageView({
  artifactId,
  onBack,
  inWindow = false,
}: {
  artifactId: string
  onBack(): void
  /** Shown alone in the artifact's own window: no way back to the list, and the window takes its title. */
  inWindow?: boolean
}) {
  useLanguage()
  const { invoke, id: host } = useHost()
  const { on } = useHostRuntime()
  const ws = useWorkspace()
  const viewOnly = useViewOnly()
  const [page, setPage] = useState<ArtifactInfo | null>(null)
  const [document, setDocument] = useState<InteractiveDocument | null>(null)
  const [missing, setMissing] = useState(false)
  const [generation, setGeneration] = useState(0)
  const [viewport, setViewport] = useState<(typeof VIEWPORTS)[number]['id']>('fit')
  const [ready, setReady] = useState(false)
  const [frameError, setFrameError] = useState('')
  const [dialog, setDialog] = useState<
    | null
    | { kind: 'settings' | 'versions' | 'delete' | 'project' | 'rename' | 'publish' | 'app-icon' }
    | { kind: 'thread'; prompt: string; resolve?: (agreed: boolean) => void; title: string }
  >(null)
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<PickedElement | null>(null)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState<ArtifactRun | null>(null)
  const [asking, setAsking] = useState(false)
  const [status, setStatus] = useState('')
  const artifactApp = useArtifactApp(host, page)
  useEffect(() => {
    if (inWindow && page) window.document.title = page.title
  }, [inWindow, page])
  // A doc's Markdown while the person edits it, and the version that edit started from.
  const [editing, setEditing] = useState<{ base: number; text: string; rich?: boolean } | null>(null)
  const editForm = useRef<HTMLFormElement>(null)
  // A doc's typed text takes the page's place until it is saved or cancelled.
  const stageHidden = !!editing
  const [savingEdit, setSavingEdit] = useState(false)
  const typed = (text: string) => setEditing((current) => (current ? { ...current, text } : current))
  const state = useRef<InteractiveState | null>(null)
  const revision = useRef(0)
  const frame = useRef<HTMLIFrameElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const pinned = useRef(false)
  pinned.current = !!page?.pinned
  const load = useCallback(async () => {
    try {
      const [info, saved] = await Promise.all([
        invoke('artifacts.get', artifactId),
        invoke('artifacts.state', artifactId),
      ])
      setPage(info)
      setDocument((current) => {
        if (current?.reference.version === info.version) return current
        void invoke('artifacts.document', artifactId)
          .then(setDocument)
          .catch(() => {})
        return current
      })
      // Another device's values replace these only when they are newer than what this frame last saw.
      if (saved.revision !== revision.current) {
        revision.current = saved.revision
        state.current = saved.state
        bridgeRestore.current?.(saved.state)
      }
      setMissing(false)
    } catch {
      setMissing(true)
    }
  }, [invoke, artifactId])
  const bridgeRestore = useRef<((state: InteractiveState | null) => void) | null>(null)
  useEffect(() => {
    void load()
    const offs = [
      on('artifacts:changed', (payload) => {
        if (payload.artifactId === artifactId && !payload.run) void load()
      }),
      onHostChanges(on, [], () => void load()),
    ]
    return () => offs.forEach((off) => off())
  }, [load, on, artifactId])
  // A doc with more than one heading offers its outline to jump through.
  const outline = page?.kind === 'doc' && document ? docOutline(document.html) : []
  const instance = `page:${artifactId}:${document?.reference.version ?? 0}:${generation}`
  const { url } = useContentDocument(
    document?.html,
    instance,
    !!document,
    state,
    document?.reference.network,
    document?.reference.id,
  )
  useEffect(() => setReady(false), [url])
  const askThread = useCallback(
    (prompt: string, title: string) =>
      new Promise<boolean>((resolve) => setDialog({ kind: 'thread', prompt, resolve, title })),
    [],
  )
  const bridge = usePageBridge({
    artifactId,
    version: document?.reference.version ?? 1,
    frame,
    instance,
    stateRevision: revision,
    onPicked: (element) => {
      setPicking(false)
      setPicked(element)
    },
    onError: setFrameError,
    onStartThread: (prompt) => askThread(prompt, t('The artifact asks to start a thread')),
    onSummary: useCallback(
      (stats) => {
        if (pinned.current) void invoke('artifacts.saveSummary', artifactId, stats).catch(() => {})
      },
      [invoke, artifactId],
    ),
  })
  bridgeRestore.current = bridge.restore
  // Opening a page is seeing what it raised in Needs you.
  useEffect(() => {
    if (!viewOnly) void invoke('artifacts.dismissNotice', artifactId).catch(() => {})
  }, [viewOnly, invoke, artifactId])
  // A page behind another tab, scrolled away or in a hidden window pauses: its refresh and onActive wait.
  useEffect(() => {
    if (!ready || !stage.current) return
    return observeContentVisibility(stage.current, window.document, {
      visible: () => {},
      hidden: () => {},
      active: (value) =>
        frame.current?.contentWindow?.postMessage({ ramuInteractive: 1, instance, type: 'active', value }, '*'),
    })
  }, [ready, instance])
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return
      const m = event.data as { ramuInteractive?: number; instance?: string; type?: string }
      if (m?.ramuInteractive !== 1 || m.instance !== instance) return
      if (m.type === 'ready') {
        frame.current?.contentWindow?.postMessage(
          { ramuInteractive: 1, instance, type: 'theme', value: appThemeVariables() },
          '*',
        )
        frame.current?.contentWindow?.postMessage(
          { ramuInteractive: 1, instance, type: 'active', value: !window.document.hidden },
          '*',
        )
        setReady(true)
      }
    }
    // A theme or light/dark change reaches the open page as it happens, as it does a card in a thread.
    const observer = new MutationObserver(() =>
      frame.current?.contentWindow?.postMessage(
        { ramuInteractive: 1, instance, type: 'theme', value: appThemeVariables() },
        '*',
      ),
    )
    observer.observe(window.document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-appearance'],
    })
    window.addEventListener('message', receive)
    return () => {
      observer.disconnect()
      window.removeEventListener('message', receive)
    }
  }, [instance])
  const startThread = async (prompt: string, selector?: string) => {
    try {
      const started = await invoke('artifacts.startThread', artifactId, prompt, selector)
      await ws.refresh()
      ws.openTask(started.taskId)
    } catch (error) {
      notifyError(message(error), page?.title)
    }
  }
  if (missing)
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-muted-foreground">
        <p>{t('This artifact was deleted or is on a host that is not connected.')}</p>
        <Button variant="outline" onClick={onBack}>
          {t('Back to Artifacts')}
        </Button>
      </div>
    )
  if (!page) return <div className="p-6 text-muted-foreground">{t('Loading…')}</div>
  const width = VIEWPORTS.find((entry) => entry.id === viewport)?.width
  const runs = Object.entries(page.capabilities.runs ?? {})
  const hasRecords = !!page.capabilities.records && !!page.grants.records && !!page.grants.ai
  const outdated = page.published && page.published.version < page.version
  const exportHtml = () => {
    if (!document) return
    const exported = interactiveExport(document, state.current, false, appThemeVariables())
    const link = window.document.createElement('a')
    link.href = URL.createObjectURL(new Blob([exported.html], { type: exported.mimeType }))
    link.download = `${page.title}.html`
    link.click()
  }
  const menu: MenuEntry[] = [
    { key: 'settings', label: t('Artifact settings…'), onSelect: () => setDialog({ kind: 'settings' }) },
    { key: 'versions', label: t('Versions…'), onSelect: () => setDialog({ kind: 'versions' }) },
    { key: 'rename', label: t('Rename…'), disabled: viewOnly, onSelect: () => setDialog({ kind: 'rename' }) },
    {
      key: 'pin',
      label: page.pinned ? t('Unpin') : t('Pin to top'),
      disabled: viewOnly,
      onSelect: () =>
        void invoke('artifacts.update', artifactId, { pinned: !page.pinned }).catch((e) =>
          notifyError(message(e), page.title),
        ),
    },
    // The phone's Pinned row shows pinned artifacts in this order.
    ...(page.pinned
      ? ([-1, 1] as const).map((by) => ({
          key: by < 0 ? 'pin-earlier' : 'pin-later',
          label: by < 0 ? t('Move earlier in Pinned') : t('Move later in Pinned'),
          disabled: viewOnly,
          onSelect: () =>
            void invoke('artifacts.pinned')
              .then((pinned) => {
                const next = moveProject(
                  pinned.map((entry) => entry.id),
                  artifactId,
                  by,
                )
                return next ? invoke('artifacts.reorderPinned', next) : null
              })
              .catch((e) => notifyError(message(e), page.title)),
        }))
      : []),
    { key: 'sep1', separator: true },
    ...(page.kind === 'page'
      ? [{ key: 'export', label: t('Export HTML'), disabled: !document, onSelect: exportHtml }]
      : kindExportEntries(document, appThemeVariables())),
    ...hostExportEntries(
      page.kind,
      page.title,
      (format) => invoke('artifacts.export', artifactId, document?.reference.version, format),
      !document,
    ),
    {
      key: 'publish',
      label: outdated ? t('Update live site') : t('Publish to the web…'),
      disabled: viewOnly,
      // A page with records or AI needs a server of its own: Make it a project explains and offers that.
      onSelect: () => setDialog({ kind: page.capabilities.records || page.capabilities.ai ? 'project' : 'publish' }),
    },
    // While the live site is behind, the banner links it; once it is current, this is the way to it.
    ...(page.published && !outdated
      ? [
          {
            key: 'live',
            label: t('Open live site'),
            onSelect: () => window.open(page.published!.url, '_blank', 'noreferrer'),
          },
        ]
      : []),
    {
      key: 'project',
      label: t('Make it a project…'),
      disabled: viewOnly,
      onSelect: () => setDialog({ kind: 'project' }),
    },
    { key: 'sep-app', separator: true },
    ...(inWindow
      ? []
      : [
          {
            key: 'window',
            label: t('Open in its own window'),
            onSelect: () => void artifactApp.openWindow().catch((e) => notifyError(message(e))),
          },
        ]),
    // Only a page is something to operate: a doc opens in its own window but is not installed.
    // One installed before this rule keeps its entries, so it can still be uninstalled.
    ...(page.kind === 'page' || artifactApp.installed
      ? [
          {
            key: 'app',
            label: artifactApp.installed ? t('Uninstall app') : t('Install as app'),
            disabled: artifactApp.installed === null,
            onSelect: () =>
              void (artifactApp.installed ? artifactApp.remove() : artifactApp.install())
                .then(() =>
                  setStatus(
                    artifactApp.installed
                      ? t('Removed “{title}” from your apps.', { title: page.title })
                      : t('Installed “{title}”. Open it from {place}.', { title: page.title, place: appsPlace() }),
                  ),
                )
                .catch((e) => notifyError(message(e), page.title)),
          },
          {
            key: 'app-icon',
            label: t('App icon…'),
            disabled: viewOnly,
            onSelect: () => setDialog({ kind: 'app-icon' }),
          },
        ]
      : []),
    {
      key: 'duplicate',
      label: t('Duplicate'),
      disabled: viewOnly,
      onSelect: () =>
        void invoke('artifacts.duplicate', artifactId)
          .then((copy) => openPage(copy.id, host))
          .catch((e) => notifyError(message(e))),
    },
    { key: 'sep2', separator: true },
    {
      key: 'delete',
      label: t('Delete artifact…'),
      danger: true,
      disabled: viewOnly,
      onSelect: () => setDialog({ kind: 'delete' }),
    },
  ]
  return (
    <div className="flex h-full w-full min-w-0 flex-col">
      <header className="@container/detail flex h-11 flex-none items-center gap-1.5 border-b border-(--line) pr-2.5 pl-5">
        {inWindow && (
          <span aria-hidden className="text-[17px] leading-none">
            {page.icon}
          </span>
        )}
        <ArtifactKindMark kind={page.kind} size={14} className="flex-none text-(--text-3)" />
        <h1 className="m-0 min-w-0 truncate text-control font-semibold" title={page.title}>
          {page.title}
        </h1>
        <span className="flex-none text-caption text-(--text-3)">v{page.version}</span>
        <div className="ml-auto flex flex-none items-center gap-0.5">
          {bridge.refresh && (
            <RefreshStatus at={bridge.refresh.at} running={bridge.refresh.running} onRefresh={bridge.refreshNow} />
          )}
          {outline.length > 1 && <DocOutline frame={frame} instance={instance} headings={outline} disabled={!ready} />}
          {page.kind === 'doc' && !editing && document && editableSource(document) !== null && (
            <Button
              variant="ghost"
              disabled={viewOnly || !document}
              title={t('Change the words yourself; the agent keeps your edit when it revises')}
              onClick={() => {
                const text = editableSource(document)
                if (text !== null)
                  setEditing({
                    base: document.reference.version,
                    text,
                    rich: richTextFits(text),
                  })
              }}
            >
              <PenLine size={14} /> <span className={BAR_LABEL_CLASS}>{t('Edit text')}</span>
            </Button>
          )}
          {runs.map(([name, run]) => (
            <Button
              key={name}
              variant="ghost"
              disabled={viewOnly || !!bridge.running || !page.grants.ai}
              title={run.prompt}
              onClick={() =>
                void invoke('artifacts.runFlow', artifactId, name).catch((e) => notifyError(message(e), page.title))
              }
            >
              <Play size={14} /> {run.label}
            </Button>
          ))}
          <Button
            variant="ghost"
            aria-pressed={picking}
            className="aria-pressed:bg-fill-hover aria-pressed:text-foreground"
            disabled={viewOnly || !ready}
            title={t('Point at something in the artifact and say what to change')}
            onClick={() => {
              const next = !picking
              setPicking(next)
              bridge.pick(next)
            }}
          >
            <MousePointerClick size={14} /> <span className={BAR_LABEL_CLASS}>{t('Edit')}</span>
          </Button>
          <Button
            variant="ghost"
            disabled={viewOnly}
            title={t('Ask about this artifact')}
            onClick={() => setDialog({ kind: 'thread', prompt: '', title: t('Ask about this artifact') })}
          >
            <MessageSquarePlus size={14} /> <span className={BAR_LABEL_CLASS}>{t('Ask')}</span>
          </Button>
          <SegmentedControl
            className="mx-1"
            aria-label={t('Preview width')}
            value={[viewport]}
            onValueChange={(values) => {
              const next = VIEWPORTS.find((entry) => entry.id === values[0])
              if (next) setViewport(next.id)
            }}
          >
            {VIEWPORTS.map(({ id, label, Icon }) => (
              <SegmentedItem key={id} value={id} aria-label={t(label)} title={t(label)} className="w-[26px] px-0">
                <Icon size={14} />
              </SegmentedItem>
            ))}
          </SegmentedControl>
          <Menu label={t('Artifact actions')} icon={<MoreHorizontal size={16} />} align="end" items={menu} />
        </div>
      </header>
      {page.lastError && (
        <div role="alert" className="flex items-center gap-2 border-b border-border bg-fill px-3 py-1.5 text-caption">
          <Bug size={13} className="flex-none text-bad" />
          <span className="min-w-0 flex-1 truncate">
            {t('This artifact hit an error: {message}', { message: page.lastError.message })}
          </span>
          {!viewOnly && (
            <Button
              variant="ghost"
              className={GHOST_TEXT_BUTTON_CLASS}
              onClick={() => {
                const error = page.lastError!
                void startThread(
                  `Fix this error in my artifact. Reproduce it with artifact_preview, then show the fixed version with artifact_show {artifact: "${page.id}", changes}.\nError on ${error.device ?? 'a device'} in v${error.version}: ${error.message}${error.steps?.length ? `\nWhat the person did before it: ${error.steps.join(' → ')}` : ''}`,
                ).then(() => invoke('artifacts.clearError', artifactId))
              }}
            >
              {t('Fix this')}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            className={`${GHOST_ICON_BUTTON_CLASS} size-6`}
            aria-label={t('Dismiss')}
            onClick={() => void invoke('artifacts.clearError', artifactId)}
          >
            <X size={12} />
          </Button>
        </div>
      )}
      {outdated && page.published && (
        <div
          role="status"
          className="flex min-h-[34px] flex-none items-center gap-2 border-b border-(--line) bg-(--sunken) py-1 pr-2.5 pl-5 text-caption text-muted-foreground"
        >
          <Globe size={13} className="flex-none" aria-hidden />
          <span className="flex-none">
            {t('The live site shows v{live}; this artifact is at v{version}.', {
              live: page.published.version,
              version: page.version,
            })}
          </span>
          <a
            className="min-w-0 truncate text-inherit underline"
            href={page.published.url}
            target="_blank"
            rel="noreferrer"
          >
            {page.published.url.replace(/^https:\/\//, '')}
          </a>
          <span className="min-w-0 flex-1" />
          {!viewOnly && (
            <Button variant="outline" size="sm" onClick={() => setDialog({ kind: 'publish' })}>
              {t('Update live site')}
            </Button>
          )}
        </div>
      )}
      {bridge.running && (
        <div role="status" className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-caption">
          <span className="min-w-0 flex-1 truncate text-muted-foreground">
            {runStatusLabel('running')} · {bridge.running.steps.at(-1)?.text ?? bridge.running.task.slice(0, 80)}
          </span>
          <Button variant="ghost" className={GHOST_TEXT_BUTTON_CLASS} onClick={bridge.stopRun}>
            <Square size={11} /> {t('Stop')}
          </Button>
        </div>
      )}
      {bridge.confirm && (
        <div
          role="alertdialog"
          className="flex items-center gap-2 border-b border-border bg-fill px-3 py-1.5 text-caption"
        >
          <span className="flex-1">{bridge.confirm.text}</span>
          <Button variant="outline" onClick={() => bridge.answerConfirm(false)}>
            {t('Keep them')}
          </Button>
          <Button variant="destructive" onClick={() => bridge.answerConfirm(true)}>
            {t('Allow')}
          </Button>
        </div>
      )}
      {picked && (
        <form
          className="flex items-center gap-2 border-b border-border px-3 py-1.5"
          onSubmit={(event) => {
            event.preventDefault()
            const input = (event.currentTarget.elements.namedItem('change') as HTMLInputElement).value.trim()
            if (!input) return
            void startThread(
              `${input}\nChange only this element of the artifact (the person pointed at it): ${picked.selector}\nIts text: ${JSON.stringify(picked.text)}\nIts HTML: ${picked.html}`,
              picked.selector,
            )
            setPicked(null)
          }}
        >
          <span className="max-w-[40%] flex-none truncate text-caption text-muted-foreground" title={picked.text}>
            {picked.text || picked.selector}
          </span>
          <Input
            size="sm"
            name="change"
            autoFocus
            placeholder={t('What should change here?')}
            aria-label={t('What should change here?')}
          />
          <Button type="submit">{t('Ask')}</Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className={GHOST_ICON_BUTTON_CLASS}
            aria-label={t('Cancel')}
            onClick={() => setPicked(null)}
          >
            <X size={13} />
          </Button>
        </form>
      )}
      {hasRecords && (
        <form
          className="flex items-center gap-2 border-b border-border px-3 py-1.5"
          onSubmit={(event) => {
            event.preventDefault()
            if (question.trim().length < 2) return
            setAsking(true)
            setAnswer(null)
            void invoke('artifacts.ask', artifactId, question.trim())
              .then(setAnswer)
              .catch((e) => notifyError(message(e), page.title))
              .finally(() => setAsking(false))
          }}
        >
          <Input
            size="sm"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder={t('Ask this artifact, such as “how much on food in March?”')}
            aria-label={t('Ask this artifact')}
          />
          <Button type="submit" variant="outline" disabled={asking || question.trim().length < 2}>
            {asking ? t('Asking…') : t('Ask')}
          </Button>
        </form>
      )}
      {answer && (
        <PageAnswer
          run={answer}
          question={question}
          onKeep={(prompt) => void startThread(prompt)}
          onClose={() => setAnswer(null)}
        />
      )}
      {frameError && (
        <p role="status" className="m-0 border-b border-border px-3 py-1.5 text-caption text-muted-foreground">
          {frameError}{' '}
          <Button
            variant="ghost"
            className={GHOST_TEXT_BUTTON_CLASS}
            onClick={() => {
              setFrameError('')
              setGeneration((n) => n + 1)
            }}
          >
            {t('Reload')}
          </Button>
        </p>
      )}
      {status && (
        <p role="status" className="m-0 border-b border-border px-3 py-1.5 text-caption text-muted-foreground">
          {status}
        </p>
      )}
      {editing && (
        <form
          ref={editForm}
          aria-label={t('Edit text')}
          className="flex min-h-0 flex-1 flex-col gap-2 p-3"
          onSubmit={(event) => {
            event.preventDefault()
            setSavingEdit(true)
            invoke('artifacts.editSource', artifactId, editing.base, editing.text)
              .then(() => {
                setEditing(null)
                void load()
              })
              // A newer version or a problem in the text keeps the edit open, so nothing typed is lost.
              .catch((error) => notifyError(message(error), page.title))
              .finally(() => setSavingEdit(false))
          }}
        >
          {editing.rich ? (
            <DocRichEditor
              artifactId={artifactId}
              text={editing.text}
              files={document?.files ?? []}
              onChange={typed}
              onSave={() => editForm.current?.requestSubmit()}
            />
          ) : (
            <Textarea
              aria-label={t('Markdown')}
              className="min-h-0 flex-1 resize-none font-mono text-control"
              value={editing.text}
              onChange={(event) => typed(event.target.value)}
            />
          )}
          <div className="flex items-center justify-end gap-2">
            <span className="mr-auto text-caption text-muted-foreground">
              {t('Saving makes v{version}, marked Edited by you.', { version: editing.base + 1 })}
            </span>
            {page.kind === 'doc' && (
              <Button
                type="button"
                variant="ghost"
                disabled={savingEdit || (!editing.rich && !richTextFits(editing.text))}
                title={
                  !editing.rich && !richTextFits(editing.text)
                    ? t('This doc has footnotes or HTML, which only Markdown keeps.')
                    : undefined
                }
                onClick={() => setEditing({ ...editing, rich: !editing.rich })}
              >
                {editing.rich ? t('Edit Markdown') : t('Edit as rich text')}
              </Button>
            )}
            <Button type="button" variant="ghost" disabled={savingEdit} onClick={() => setEditing(null)}>
              {t('Cancel')}
            </Button>
            <Button type="submit" variant="default" disabled={savingEdit}>
              {t('Save')}
            </Button>
          </div>
        </form>
      )}
      <div
        ref={stage}
        hidden={stageHidden}
        className={`relative min-h-0 flex-1 overflow-auto ${width ? 'flex justify-center bg-fill px-3 py-4' : ''}`}
      >
        <div
          className={`relative ${width ? 'h-full overflow-hidden rounded-lg bg-(--surface)' : 'size-full'}`}
          style={{ width }}
        >
          {url && <ContentFrame ref={frame} key={url} title={page.title} url={url} ready={ready} onLoad={() => {}} />}
          {!ready && (
            <p className="absolute inset-0 m-0 flex items-center justify-center text-muted-foreground">
              {t('Loading…')}
            </p>
          )}
        </div>
      </div>
      {!viewOnly && page.pendingGrants.length > 0 && <GrantSheet page={page} onDone={() => void load()} />}
      {dialog?.kind === 'settings' && <PageSettings page={page} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'publish' && <PublishDialog page={page} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'versions' && (
        <VersionsDialog
          page={page}
          onClose={() => setDialog(null)}
          onRestore={(version) =>
            void invoke('artifacts.restoreVersion', artifactId, version)
              .then(() => setStatus(t('Restored v{version} as the newest version.', { version })))
              .catch((e) => notifyError(message(e), page.title))
          }
        />
      )}
      {dialog?.kind === 'rename' && <RenameDialog page={page} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'app-icon' && <AppIconDialog page={page} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'delete' && (
        <Dialog
          title={t('Delete {title}?', { title: page.title })}
          confirmLabel={t('Delete artifact')}
          danger
          onCancel={() => setDialog(null)}
          onConfirm={() =>
            void invoke('artifacts.delete', artifactId)
              .then(onBack)
              .catch((e) => notifyError(message(e)))
          }
        >
          <p>{t('Its records, photos, runs and share links are deleted too. Threads keep their cards.')}</p>
        </Dialog>
      )}
      {dialog?.kind === 'project' && (
        <MakeProjectDialog page={page} onClose={() => setDialog(null)} onExported={setStatus} />
      )}
      {dialog?.kind === 'thread' && (
        <ThreadDialog
          title={dialog.title}
          prompt={dialog.prompt}
          onCancel={() => {
            dialog.resolve?.(false)
            setDialog(null)
          }}
          onConfirm={(prompt) => {
            setDialog(null)
            if (dialog.resolve) dialog.resolve(true)
            else void startThread(prompt)
          }}
        />
      )}
    </div>
  )
}

/** The answer to a question about the page's records, with a small bar chart when it has a breakdown. */
function PageAnswer({
  run,
  question,
  onKeep,
  onClose,
}: {
  run: ArtifactRun
  question: string
  onKeep(prompt: string): void
  onClose(): void
}) {
  useLanguage()
  const value = (run.answer ?? {}) as { text?: string; rows?: { label?: unknown; value?: unknown }[] }
  const rows = Array.isArray(value.rows)
    ? value.rows
        .flatMap((row) =>
          typeof row?.value === 'number' ? [{ label: String(row.label ?? ''), value: row.value }] : [],
        )
        .slice(0, 12)
    : []
  const max = Math.max(1, ...rows.map((row) => Math.abs(row.value)))
  return (
    <section className="border-b border-border px-3 py-2" aria-label={t('Answer')}>
      <div className="flex items-start gap-2">
        <p className="m-0 flex-1">{run.status === 'done' ? (value.text ?? '') : (run.error ?? t('No answer.'))}</p>
        {run.status === 'done' && (
          <Button
            variant="ghost"
            className={GHOST_TEXT_BUTTON_CLASS}
            onClick={() =>
              onKeep(
                `Add a panel to my artifact that always shows the answer to "${question}" from its records (today it is: ${value.text ?? ''}). Compute it with ramuContent.records, not a model call, and show the new version with artifact_show.`,
              )
            }
          >
            {t('Keep as a panel')}
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          className={`${GHOST_ICON_BUTTON_CLASS} size-6`}
          aria-label={t('Close')}
          onClick={onClose}
        >
          <X size={12} />
        </Button>
      </div>
      {rows.length > 0 && (
        <div className="mt-2 grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-x-2 gap-y-1 text-caption">
          {rows.map((row) => (
            <div key={row.label} className="contents">
              <span className="truncate text-muted-foreground">{row.label}</span>
              <span
                className="h-2 rounded-sm bg-(--accent)"
                style={{ width: `${(Math.abs(row.value) / max) * 100}%` }}
              />
              <span className="text-right tabular-nums">{row.value.toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

/** Every version with its phone and desktop screenshots and what it changed, so the right one is restored. */
function VersionsDialog({
  page,
  onClose,
  onRestore,
}: {
  page: ArtifactInfo
  onClose(): void
  onRestore(version: number): void
}) {
  useLanguage()
  const { invoke } = useHost()
  const [versions, setVersions] = useState<ArtifactVersion[] | null>(null)
  useEffect(() => {
    void invoke('artifacts.versions', page.id)
      .then(setVersions)
      .catch(() => setVersions([]))
  }, [invoke, page.id])
  return (
    <Dialog
      title={t('Versions of {title}', { title: page.title })}
      confirmLabel={t('Done')}
      onCancel={onClose}
      onConfirm={onClose}
    >
      <div className="undo-preview flex flex-col gap-4">
        {!versions && <p>{t('Loading…')}</p>}
        {versions?.map((version) => (
          <div key={version.reference.version} className="flex gap-3">
            {version.preview ? (
              <img
                src={version.preview}
                alt={t('Phone preview of {title}', { title: `v${version.reference.version}` })}
                className="h-40 w-24 flex-none rounded-md object-cover object-top"
              />
            ) : (
              <div className="h-40 w-24 flex-none rounded-md bg-fill" />
            )}
            {version.wide && (
              <img
                src={version.wide}
                alt={t('Desktop preview of {title}', { title: `v${version.reference.version}` })}
                className="h-40 w-56 flex-none rounded-md object-cover object-top"
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="m-0 font-medium text-foreground">
                v{version.reference.version}
                {version.reference.version === page.version ? ` · ${t('Current')}` : ''}
              </p>
              <p className="m-0 text-caption text-muted-foreground">
                {new Date(version.reference.createdAt).toLocaleString()}
              </p>
              <p className="m-0 mt-1">{version.reference.changes ?? version.reference.summary}</p>
              {version.reference.version !== page.version && (
                <Button variant="outline" className="mt-2" onClick={() => onRestore(version.reference.version)}>
                  {t('Restore v{version}', { version: version.reference.version })}
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
    </Dialog>
  )
}

function RenameDialog({ page, onClose }: { page: ArtifactInfo; onClose(): void }) {
  useLanguage()
  const { invoke } = useHost()
  const [title, setTitle] = useState(page.title)
  const [icon, setIcon] = useState(page.icon)
  return (
    <Dialog
      title={t('Rename artifact')}
      confirmLabel={t('Save')}
      confirmDisabled={!title.trim()}
      onCancel={onClose}
      onConfirm={() =>
        void invoke('artifacts.update', page.id, { title, icon })
          .then(onClose)
          .catch((e) => notifyError(message(e)))
      }
    >
      <div className="flex items-center gap-2">
        <EmojiPicker value={icon || null} fallback={null} label={t('Icon')} max={16} onChange={setIcon} />
        <Input
          aria-label={t('Title')}
          value={title}
          maxLength={160}
          autoFocus
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
    </Dialog>
  )
}

/** Confirms a thread a page or the person starts, with the request editable before it goes. */
function ThreadDialog({
  title,
  prompt,
  onCancel,
  onConfirm,
}: {
  title: string
  prompt: string
  onCancel(): void
  onConfirm(prompt: string): void
}) {
  useLanguage()
  const [text, setText] = useState(prompt)
  return (
    <Dialog
      title={title}
      confirmLabel={t('Start thread')}
      confirmDisabled={!text.trim()}
      onCancel={onCancel}
      onConfirm={() => onConfirm(text.trim())}
    >
      <p>{t('A new thread starts with this artifact attached. It works with its usual access and approvals.')}</p>
      <Textarea
        className="min-h-24 text-body"
        aria-label={t('Request')}
        autoFocus
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
    </Dialog>
  )
}

/** Where this computer lists the installed app, in the words its system uses. */
const appsPlace = () =>
  navigator.platform.startsWith('Mac')
    ? t('Applications › Ramu Apps or Launchpad')
    : navigator.platform.startsWith('Win')
      ? t('the Start menu › Ramu Apps')
      : t('your applications menu')
