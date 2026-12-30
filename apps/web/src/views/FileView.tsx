import { WorkspaceAccessBoundary } from '../components/workspace-access-boundary'
import { isScratchpadRepo } from '@ramu/shared/workspace/scratchpad'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { cn } from 'cn'
import { t, useLanguage } from './../i18n'
import { Button } from '@/components/desktop-button'
import { WrapText } from '@/icons'
import { RefreshIcon } from '@/components/refresh-icon'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { MarkdownViewControl, initialMarkdownView } from '../editor/MarkdownViewControl'
import type { AppPreferences } from '@ramu/shared/types'
import { MarkdownEditor } from '../editor/MarkdownEditor'
import { MarkdownPreview } from '../editor/MarkdownPreview'
import { ChatFind } from '../chat/ChatFind'
const MermaidBlock = lazy(() => import('../chat/MermaidBlock').then((m) => ({ default: m.MermaidBlock })))
import type { EditorConfigProps, RepositoryBinding, ViewDescriptor } from '@ramu/shared/types'
import { useAppSettings } from '../settings/AppSettings'
import { registerBuffer } from '../editor/editorBuffers'
import { onWorkspaceVisibility, workspaceVisible } from '../workspace/workspaceLifetime'
import { monaco } from '../editor/monaco'
import { applyEditorConfig, normalizeForSave } from '../editor/editorConfig'
import { errorText } from '../workspace/TaskPane'
import { useHostRuntime, useWorkspace } from '../workspace/workspace'
import { useHost, useHostConnection } from '../workspace/HostProvider'
import { useOpenFileLink } from '../workspace/useOpenFileLink'
import { shownFilePath, type MarkdownLinkTarget } from '@ramu/shared/workspace/fileLinks'
import { fileSource } from '@ramu/shared/workspace/explorer'
import { MediaFileView, isMedia, isSvg, isTable } from './MediaFileView'
import { deviceStorage } from '../deviceStorage'
import { codeFontFamily, effectiveTheme, useEffectiveTheme } from '../theme/themes'
import { editorThemeName } from '../editor/editorTheme'
import { PaneBanner } from '../components/pane-banner'
import { systemErrorKind } from '@ramu/shared/systemErrors'
import { FileProblem } from './FileProblem'
import { HostDownloadBar } from './HostDownloadBar'
import { FileBarActions, fileActions } from './fileActions'
import { onHostChanges } from '../workspace/hostChanges'

/** Word wrap is one choice for every editor, kept across sessions. */
const WRAP_KEY = 'ramu.word-wrap'
const readWrap = () => {
  try {
    return deviceStorage.getItem(WRAP_KEY) === 'on'
  } catch {
    return false
  }
}
const isMarkdown = (path: string) => /\.(md|markdown|mdx)$/i.test(path)
const isDiagram = (path: string) => /\.(mmd|mermaid)$/i.test(path)

type FileViewDesc = Extract<ViewDescriptor, { kind: 'file' }>

/** Where a tab's file was scrolled and its caret stood when its pane left the window, until the tab is closed. */
const places = new WeakMap<FileViewDesc, monaco.editor.ICodeEditorViewState>()

interface Conflict {
  disk: string | null
  diskHash: string
}

function TextFileView({
  taskId,
  view,
  binding,
  viewer,
}: {
  taskId: string
  view: FileViewDesc
  binding: RepositoryBinding
  /** Offered for SVG and CSV, which open as an image or a table by default. */
  viewer?: { label: string; open: () => void }
}) {
  useLanguage()
  const { viewOnly: hostViewOnly, canWrite } = useHostWriteAccess()
  // Another thread's file, opened from a chat's Explorer, is read and never saved.
  const readOnly = !!view.readOnly
  const viewOnly = hostViewOnly || readOnly
  const ws = useWorkspace()
  const fileHost = useHost()
  const { invoke, status: hostStatus } = fileHost
  const { on: onHostEvent } = useHostRuntime()
  const { preferences } = useAppSettings()
  const openFileLink = useOpenFileLink(taskId)
  // A link in a Markdown file opens the file at its line or reveals a folder, from this document's repository.
  const openMarkdownLink = useCallback(
    (target: MarkdownLinkTarget) =>
      openFileLink(target.kind === 'repository' ? `${binding.cwd.replace(/\/$/, '')}/${target.path}` : target.href),
    [openFileLink, binding.cwd],
  )
  // A chat's folder may be renamed while the file is open; its changes are reported under the new path.
  const cwd = useRef(binding.cwd)
  cwd.current = binding.cwd
  const source = fileSource(binding)
  const changingBuffer = useRef(false)
  const host = useRef<HTMLDivElement>(null)
  const diffHost = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const selection = useRef(view.selection)
  selection.current = view.selection
  const viewRef = useRef(view)
  viewRef.current = view
  const loadRef = useRef<(() => void) | null>(null)
  const reloadRef = useRef<(() => Promise<void>) | null>(null)
  const [reloading, setReloading] = useState(false)
  const loaded = useRef(false)
  const [loadedTick, setLoadedTick] = useState(0)
  const [loading, setLoading] = useState(true)
  const revealMatch = () => {
    const target = selection.current,
      editor = editorRef.current
    if (!loaded.current || !target || !editor) return
    editor.setSelection({
      startLineNumber: target.line,
      endLineNumber: target.line,
      startColumn: target.column,
      endColumn: target.endColumn,
    })
    editor.revealLineInCenter(target.line)
    if (host.current?.checkVisibility()) editor.focus()
  }
  useEffect(() => {
    revealMatch()
  }, [view.selection?.requestId])
  const baseHash = useRef<string | null>(null)
  const savedVersion = useRef(0)
  const saveRef = useRef<() => void>(() => {})
  const [error, setError] = useState<string | null>(null)
  // Why the file could not be read; it replaces the editor until the file reads again.
  const [problem, setProblem] = useState<{ error: unknown } | null>(null)
  const [conflict, setConflict] = useState<Conflict | null>(null)
  const [comparing, setComparing] = useState(false)
  const conflictRef = useRef(conflict)
  conflictRef.current = conflict
  const { setDirty } = ws

  const isDirty = () => {
    const m = editorRef.current?.getModel()
    return !!m && m.getAlternativeVersionId() !== savedVersion.current
  }

  /** Replaces the buffer as an undoable edit, so Cmd+Z brings the previous buffer back. */
  const replaceBuffer = (text: string) => {
    const model = editorRef.current?.getModel()
    if (!model) return
    changingBuffer.current = true
    try {
      model.pushStackElement()
      model.pushEditOperations([], [{ range: model.getFullModelRange(), text }], () => null)
      model.pushStackElement()
    } finally {
      changingBuffer.current = false
    }
  }

  useEffect(() => {
    loaded.current = false
    setLoading(true)
    setError(null)
    setProblem(null)
    let disposed = false,
      saving = false,
      diskRequest = 0
    let editorConfig: EditorConfigProps = {}
    const uri = monaco.Uri.from({ scheme: 'file', path: `/${taskId}/${binding.repoId}/${view.path}` })
    const model = monaco.editor.getModel(uri) ?? monaco.editor.createModel('', undefined, uri)
    const editor = monaco.editor.create(host.current!, {
      model,
      theme: editorThemeName(),
      automaticLayout: true,
      fontSize: preferences.editorFontSize,
      fontFamily: codeFontFamily(effectiveTheme()),
      fontLigatures: true,
      wordWrap: readWrap() ? 'on' : 'off',
      lineHeight: Math.round(preferences.editorFontSize * 1.6),
      smoothScrolling: true,
      cursorSmoothCaretAnimation: 'on',
      cursorBlinking: 'smooth',
      padding: { top: 8 },
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      // Read-only until the disk content arrives, so early keystrokes cannot be clobbered by the load.
      readOnly: true,
    })
    const unregisterBuffer = registerBuffer(ws.workspaceOf(taskId), binding.repoId, view.path, () =>
      loaded.current ? model.getValue() : undefined,
    )
    editorRef.current = editor

    const save = async () => {
      if (readOnly || !canWrite() || saving || !loaded.current || disposed) return
      saving = true
      // An earlier failed save has nothing to say once another is tried.
      setError(null)
      normalizeForSave(model, editorConfig)
      const version = model.getAlternativeVersionId()
      const content = model.getValue()
      try {
        const res = await invoke('files.write', taskId, binding.repoId, view.path, content, baseHash.current)
        if (disposed) return
        if (res.ok) {
          baseHash.current = res.hash
          savedVersion.current = version
          setConflict(null)
          setDirty(view.id, isDirty())
        } else {
          const disk = await invoke('files.read', taskId, binding.repoId, view.path).then(
            (f) => f.content,
            () => null,
          )
          if (!disposed) setConflict({ disk, diskHash: res.diskHash })
        }
      } catch (e) {
        if (!disposed) setError(errorText(e))
      } finally {
        saving = false
      }
    }
    saveRef.current = () => void save()
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => void save())
    editor.addCommand(monaco.KeyMod.Alt | monaco.KeyCode.KeyZ, () => {
      const on = !readWrap()
      try {
        deviceStorage.setItem(WRAP_KEY, on ? 'on' : 'off')
      } catch {
        /* private mode */
      }
      window.dispatchEvent(new CustomEvent('ramu:word-wrap', { detail: on }))
    })
    const saveAll = () => {
      if (isDirty()) void save()
    }
    window.addEventListener('ramu:save-all', saveAll)
    const sub = model.onDidChangeContent(() => {
      if (loaded.current && !changingBuffer.current) setDirty(view.id, isDirty())
    })

    let reading = false
    const load = () => {
      if (reading || loaded.current || disposed || !canWrite()) return
      reading = true
      setLoading(true)
      setError(null)
      void Promise.all([
        invoke('files.read', taskId, binding.repoId, view.path),
        invoke('files.editorconfig', taskId, binding.repoId, view.path).catch((): EditorConfigProps => ({})),
      ])
        .then(
          ([f, config]) => {
            if (disposed) return
            editorConfig = config
            model.setValue(f.content)
            applyEditorConfig(model, config)
            baseHash.current = f.hash
            savedVersion.current = model.getAlternativeVersionId()
            setDirty(view.id, false)
            editor.updateOptions({ readOnly: readOnly || !canWrite() })
            loaded.current = true
            setProblem(null)
            setLoading(false)
            setLoadedTick((tick) => tick + 1)
            const place = places.get(viewRef.current)
            places.delete(viewRef.current)
            if (place) editor.restoreViewState(place)
            else revealMatch()
          },
          (e: unknown) => {
            if (!disposed) {
              setProblem({ error: e })
              setLoading(false)
            }
          },
        )
        .finally(() => {
          reading = false
        })
    }
    loadRef.current = load
    load()

    // Agents, terminals and other tools write to the same files.
    const readDisk = async () => {
      if (!canWrite() || !loaded.current || !workspaceVisible()) return
      const current = ++diskRequest
      let gone: unknown = null
      // A read that failed because the host dropped is not a deleted file: only the host saying it is gone is.
      const disk = await invoke('files.read', taskId, binding.repoId, view.path).catch((reason: unknown) => {
        if (systemErrorKind(reason) !== 'missing') return undefined
        gone = reason
        return null
      })
      if (disk === undefined || !canWrite() || disposed || current !== diskRequest) return
      const diskHash = disk?.hash ?? ''
      if (diskHash === baseHash.current || (conflictRef.current && conflictRef.current.diskHash === diskHash)) return
      if (!disk && !isDirty()) {
        // Nothing of the person's would be lost: the tab says the file was deleted and reads it again if it returns.
        loaded.current = false
        editor.updateOptions({ readOnly: true })
        setConflict(null)
        setProblem({ error: gone })
        return
      }
      if (!isDirty() && disk) {
        // A log read at its end keeps showing its end as lines arrive, as `tail -f` does.
        const atEnd = (editor.getVisibleRanges().at(-1)?.endLineNumber ?? 0) >= model.getLineCount()
        replaceBuffer(disk.content)
        if (atEnd) editor.revealLine(model.getLineCount())
        baseHash.current = disk.hash
        savedVersion.current = model.getAlternativeVersionId()
        setDirty(view.id, false)
      } else {
        setConflict({ disk: disk?.content ?? null, diskHash })
      }
    }
    const off = onHostEvent('fs:changed', ({ cwd: changed, path }) => {
      if (changed !== cwd.current || path !== view.path) return
      // A file that could not be read, deleted say, opens once it is back, as when an agent writes it again.
      if (loaded.current) void readDisk()
      else load()
    })
    const visibility = onWorkspaceVisibility(() => {
      if (workspaceVisible()) void readDisk()
    })
    // A change made while the connection was lost has no event coming.
    const offGap = onHostChanges(onHostEvent, [], () => (loaded.current ? void readDisk() : load()))
    reloadRef.current = readDisk
    // A file outside every project has no watcher on the host (the whole disk cannot be watched), so Reload from disk
    // is how such a file, a log say, is read again.

    return () => {
      disposed = true
      const place = loaded.current ? editor.saveViewState() : null
      if (place) places.set(viewRef.current, place)
      loadRef.current = null
      reloadRef.current = null
      off()
      offGap()
      visibility()
      window.removeEventListener('ramu:save-all', saveAll)
      sub.dispose()
      editor.dispose()
      unregisterBuffer()
      model.dispose()
      editorRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [taskId, binding.repoId, source, view.path, view.id, setDirty, ...] by design; the values it reads beyond these are current as of that run
  }, [taskId, binding.repoId, source, view.path, view.id, setDirty, invoke, onHostEvent, canWrite, readOnly])

  useEffect(() => {
    editorRef.current?.updateOptions({ readOnly: viewOnly || !loaded.current })
    if (!hostViewOnly) loadRef.current?.()
  }, [viewOnly, hostViewOnly, hostStatus])

  const [wrap, setWrapState] = useState(readWrap)
  const setWrap = (on: boolean) => {
    try {
      deviceStorage.setItem(WRAP_KEY, on ? 'on' : 'off')
    } catch {
      /* private mode */
    }
    window.dispatchEvent(new CustomEvent('ramu:word-wrap', { detail: on }))
  }
  useEffect(() => {
    const apply = (event: Event) => {
      const on = (event as CustomEvent<boolean>).detail
      setWrapState(on)
      editorRef.current?.updateOptions({ wordWrap: on ? 'on' : 'off' })
    }
    window.addEventListener('ramu:word-wrap', apply)
    return () => window.removeEventListener('ramu:word-wrap', apply)
  }, [])
  const diagram = isDiagram(view.path)
  // A Mermaid file previews as its diagram; it has no rendered editor, so the edit preference shows the preview.
  const markdown = isMarkdown(view.path) || diagram
  const [chosenMode, setMode] = useState<AppPreferences['defaultMarkdownView']>(() =>
    initialMarkdownView(preferences.defaultMarkdownView, !!view.selection),
  )
  const mode = diagram && chosenMode === 'edit' ? 'preview' : chosenMode
  const [previewText, setPreviewText] = useState('')
  const previewPane = useRef<HTMLDivElement>(null)
  const [findingPreview, setFindingPreview] = useState(false)
  const [findRequest, setFindRequest] = useState(0)
  useEffect(() => {
    if (view.selection) setMode('source')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [view.selection?.requestId] by design; the values it reads beyond these are current as of that run
  }, [view.selection?.requestId])
  useEffect(() => {
    setFindingPreview(false)
    if (mode === 'source') {
      editorRef.current?.layout()
      revealMatch()
    }
  }, [mode])
  useEffect(() => {
    if (!markdown || mode !== 'preview') return
    const model = editorRef.current?.getModel()
    if (!model) return
    setPreviewText(model.getValue())
    const subscription = model.onDidChangeContent(() => setPreviewText(model.getValue()))
    return () => subscription.dispose()
  }, [markdown, mode, view.path, loadedTick])
  const codeFont = codeFontFamily(useEffectiveTheme())
  useEffect(() => {
    editorRef.current?.updateOptions({ fontFamily: codeFont })
  }, [codeFont])
  useEffect(() => {
    editorRef.current?.updateOptions({
      fontSize: preferences.editorFontSize,
      lineHeight: Math.round(preferences.editorFontSize * 1.6),
    })
  }, [preferences.editorFontSize])

  // Side-by-side comparison of the disk version and the unsaved buffer.
  useEffect(() => {
    if (!comparing || !conflict || !diffHost.current) return
    const original = monaco.editor.createModel(conflict.disk ?? '', undefined)
    const modified = editorRef.current!.getModel()!
    const diff = monaco.editor.createDiffEditor(diffHost.current, {
      theme: editorThemeName(),
      automaticLayout: true,
      readOnly: false,
      originalEditable: false,
    })
    diff.setModel({ original, modified })
    monaco.editor.setModelLanguage(original, modified.getLanguageId())
    return () => {
      diff.setModel(null)
      diff.dispose()
      original.dispose()
    }
  }, [comparing, conflict])

  // One folder needs no name over each of its files; the file list and the tab's tooltip have it.
  const named =
    isScratchpadRepo(binding.repoId) || !!view.taskId || (ws.bindings[ws.workspaceOf(taskId)] ?? []).length > 1

  return (
    <div className="file-view flex flex-col flex-1 min-h-0 min-w-0">
      <div className="view-header [&_.path]:flex-1 [&_button]:text-control [&_button]:p-[2px_8px] [&>[aria-pressed='true']]:bg-hover [&>[aria-pressed='true']]:text-foreground flex gap-1 items-center h-10 p-[0_8px_0_18px] flex-none min-w-0 text-control text-muted-foreground">
        {named && (
          <span className="strong mr-1.5 font-semibold">
            {isScratchpadRepo(binding.repoId) ? t('Scratchpad') : binding.repoName}
          </span>
        )}
        <span className="path text-muted-foreground overflow-hidden text-ellipsis whitespace-nowrap min-w-0">
          {shownFilePath(binding.repoId, view.path)}
        </span>
        {markdown && <MarkdownViewControl mode={mode} onChange={setMode} diagram={diagram} />}
        {viewer && (
          <Button variant="ghost" size="sm" onClick={viewer.open}>
            {viewer.label}
          </Button>
        )}
        <FileBarActions actions={fileActions(fileHost, taskId, binding.repoId, view.path)} />
        <Button
          variant="ghost"
          size="icon-xs"
          className="ghost bg-transparent border-transparent hover:bg-hover popup-open:bg-hover icon size-(--action-size) flex-none justify-center small-icon"
          aria-label={t('Reload from disk')}
          title={t('Reload from disk')}
          disabled={reloading}
          onClick={() => {
            if (!loaded.current) return void loadRef.current?.()
            const reload = reloadRef.current
            if (!reload) return
            setReloading(true)
            void reload().finally(() => setReloading(false))
          }}
        >
          <RefreshIcon busy={reloading} />
        </Button>
        {(!markdown || mode === 'source') && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="ghost bg-transparent border-transparent hover:bg-hover popup-open:bg-hover icon size-(--action-size) flex-none justify-center small-icon"
            aria-pressed={wrap}
            aria-label={t('Word wrap')}
            title={t('Word wrap: {0} (⌥Z)', { '0': wrap ? 'on' : 'off' })}
            onClick={() => setWrap(!wrap)}
          >
            <WrapText size={14} />
          </Button>
        )}
      </div>
      {view.readOnly && (
        <div className="flex items-center gap-2 px-3 py-[7px] text-control text-muted-foreground" role="status">
          <span>{t('Read only: this file belongs to another thread’s checkout.')}</span>
          {view.taskId && ws.task(view.taskId) && (
            <Button variant="link" size="sm" onClick={() => ws.openTask(view.taskId!)}>
              {t('Open thread')}
            </Button>
          )}
        </div>
      )}
      {error && <PaneBanner tone="bad">{error}</PaneBanner>}
      {problem && (
        <FileProblem
          error={problem.error}
          taskId={taskId}
          viewId={view.id}
          binding={binding}
          path={view.path}
          onRetry={() => loadRef.current?.()}
        />
      )}
      {conflict && (
        <PaneBanner tone="warn">
          {conflict.disk === null
            ? t('This file was deleted on disk.')
            : t('This file changed on disk while you have unsaved edits.')}
          {conflict.disk !== null && (
            <>
              <Button variant="secondary" onClick={() => setComparing((c) => !c)}>
                {comparing ? t('Hide comparison') : t('Compare')}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  if (!canWrite()) return
                  replaceBuffer(conflict.disk!)
                  baseHash.current = conflict.diskHash
                  savedVersion.current = editorRef.current!.getModel()!.getAlternativeVersionId()
                  setDirty(view.id, false)
                  setConflict(null)
                  setComparing(false)
                }}
                title={t('Your edits stay in undo history (⌘Z)')}
              >
                {t('Use disk version')}
              </Button>
            </>
          )}
          <Button
            variant="secondary"
            onClick={() => {
              if (!canWrite()) return
              baseHash.current = conflict.diskHash || null
              setConflict(null)
              setComparing(false)
            }}
            title={t('The next save overwrites the disk version')}
          >
            {t('Keep mine')}
          </Button>
        </PaneBanner>
      )}
      <div ref={diffHost} className="editor-host flex-1 min-h-0" style={{ display: comparing ? 'block' : 'none' }} />
      <div
        className="file-body relative [&_>_.editor-host]:[flex:1_1_0] [&_>_.editor-host]:min-w-0 flex-1 min-h-0 min-w-0 flex"
        style={{ display: comparing || problem ? 'none' : 'flex' }}
      >
        <div
          ref={host}
          className="editor-host flex-1 min-h-0"
          style={{ display: markdown && mode !== 'source' ? 'none' : 'block' }}
        />
        {markdown && mode !== 'source' && (
          <div
            ref={previewPane}
            tabIndex={-1}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 's') {
                event.preventDefault()
                event.stopPropagation()
                saveRef.current()
              }
              if (
                (event.metaKey || event.ctrlKey) &&
                !event.shiftKey &&
                !event.altKey &&
                event.key.toLowerCase() === 'f'
              ) {
                event.preventDefault()
                event.stopPropagation()
                setFindingPreview(true)
                setFindRequest((n) => n + 1)
              }
            }}
            className={cn(
              'relative outline-none md-preview-pane flex-1 min-h-0 min-w-0',
              mode === 'edit' ? 'overflow-hidden' : 'overflow-auto p-[16px_24px_80px]',
            )}
          >
            <div className={mode === 'edit' ? 'h-full min-h-0' : diagram ? 'select-text' : 'max-w-[820px] m-[0_auto]'}>
              {mode === 'edit' && !loading && editorRef.current?.getModel() ? (
                <MarkdownEditor
                  model={editorRef.current.getModel()!}
                  viewId={view.id}
                  path={view.path}
                  image={(local) => invoke('files.image', taskId, binding.repoId, local)}
                  onSave={() => saveRef.current()}
                  onOpenLink={openMarkdownLink}
                />
              ) : mode === 'preview' && diagram ? (
                <Suspense fallback={null}>
                  <MermaidBlock source={previewText} />
                </Suspense>
              ) : mode === 'preview' ? (
                <MarkdownPreview
                  text={previewText}
                  taskId={taskId}
                  repoId={binding.repoId}
                  path={view.path}
                  onOpenLink={openMarkdownLink}
                />
              ) : null}
            </div>
          </div>
        )}
        {markdown && mode !== 'source' && findingPreview && (
          <ChatFind
            root={previewPane}
            focusRequest={findRequest}
            onClose={() => {
              setFindingPreview(false)
              previewPane.current?.focus({ preventScroll: true })
            }}
          />
        )}
      </div>
    </div>
  )
}

/** Pictures, documents, audio and video open in a viewer; SVG and CSV do too, with their source one click away. */
export function FileView(props: { taskId: string; view: FileViewDesc; binding: RepositoryBinding }) {
  const { path, selection } = props.view
  const [source, setSource] = useState(!!selection)
  // Jumping to a line (a finding, a search hit) means the person wants the code.
  useEffect(() => setSource(!!selection), [path, selection])
  const text = isSvg(path) || isTable(path)
  const host = useHost()
  const { name: hostName } = useHostConnection()
  return (
    <WorkspaceAccessBoundary>
      <div className="flex h-full min-h-0 min-w-0 flex-col">
        {!host.isLocal && (
          <HostDownloadBar
            hostId={host.id}
            hostName={hostName}
            taskId={props.taskId}
            repoId={props.binding.repoId}
            path={path}
          />
        )}
        {/* A flex column: a text file takes its height from the one around it. */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {(isMedia(path) || isTable(path)) && !(text && source) ? (
            <MediaFileView {...props} onViewSource={text ? () => setSource(true) : undefined} />
          ) : (
            <TextFileView
              {...props}
              viewer={
                text
                  ? { label: isSvg(path) ? t('View image') : t('View table'), open: () => setSource(false) }
                  : undefined
              }
            />
          )}
        </div>
      </div>
    </WorkspaceAccessBoundary>
  )
}
