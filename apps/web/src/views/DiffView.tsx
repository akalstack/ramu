import { LoadingLine } from '@/components/loading-line'
import { cn } from 'cn'
import { t, useLanguage } from './../i18n'
import { Button } from '@/components/desktop-button'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { DiffContents, RepositoryBinding, ViewDescriptor } from '@ramu/shared/types'
import { monaco } from '../editor/monaco'
import { errorText } from '../workspace/TaskPane'
import { useAppSettings } from '../settings/AppSettings'
import { useHostRuntime, useWorkspace } from '../workspace/workspace'
import { useHost } from '../workspace/HostProvider'
import {
  DiffLayoutToggle,
  DiffOptionToggles,
  diffEditorOptions,
  refreshUnchangedRegions,
  useDiffLayout,
  useDiffOptions,
} from '../git/diffLayout'
import { codeFontFamily, effectiveTheme, useEffectiveTheme } from '../theme/themes'
import { editorThemeName } from '../editor/editorTheme'
import { PaneBanner } from '../components/pane-banner'
import { DiffBinaryView } from '../git/DiffBinary'
import { ChevronDown, ChevronUp, FileText } from '@/icons'
import { DIFF_STEP_KEYS, useDiffSteps, type DiffStep } from '../git/diffSteps'
import { formatKeys } from '../commands'
import { SIDE_BY_SIDE_ROOM } from '../workspace/paneSizes'
import { useRoom } from '../workspace/useRoom'

type DiffViewDesc = Extract<ViewDescriptor, { kind: 'diff' }>

export function DiffView({
  taskId,
  view,
  binding,
  embedded = false,
}: {
  taskId: string
  view: DiffViewDesc
  binding: RepositoryBinding
  /** Inside the Changes tab, whose header has the layout and option controls. */
  embedded?: boolean
}) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const { on } = useHostRuntime()
  const { preferences } = useAppSettings()
  const editorRef = useRef<monaco.editor.IStandaloneDiffEditor | null>(null)
  const host = useRef<HTMLDivElement>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSplit] = useDiffLayout()
  // Too little room for two columns shows inline, and leaves the saved choice alone.
  const [splitFits, measureSplit] = useRoom(SIDE_BY_SIDE_ROOM)
  const split = saved && splitFits
  const [options, setOptions] = useDiffOptions()
  const [binary, setBinary] = useState<DiffContents['binary']>()
  const [changeCount, setChangeCount] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const attach = useCallback(
    (element: HTMLDivElement | null) => {
      root.current = element
      measureSplit(element)
    },
    [measureSplit],
  )
  const step = (direction: DiffStep) => {
    const editor = editorRef.current
    if (!editor || !changeCount) return
    editor.goToDiff(direction)
    editor.getModifiedEditor().focus()
  }
  useDiffSteps(root, step)
  // Any thread of the checkout reads the same files, so going from one to another keeps the drawn diff: building it
  // again for a large file took longer than everything else a thread switch does.
  const reader = useRef(taskId)
  reader.current = taskId

  useEffect(() => {
    let disposed = false,
      request = 0
    setLoading(true)
    setError(null)
    setBinary(undefined)
    const lang = monaco.editor.createModel(
      '',
      undefined,
      monaco.Uri.from({ scheme: 'inmemory', path: `/${crypto.randomUUID()}/${view.path}` }),
    )
    const languageId = lang.getLanguageId()
    lang.dispose()
    const original = monaco.editor.createModel('', languageId)
    const modified = monaco.editor.createModel('', languageId)
    const editor = monaco.editor.createDiffEditor(host.current!, {
      theme: editorThemeName(),
      automaticLayout: true,
      readOnly: true,
      originalEditable: false,
      fontSize: preferences.editorFontSize,
      fontFamily: codeFontFamily(effectiveTheme()),
      fontLigatures: true,
      lineHeight: Math.round(preferences.editorFontSize * 1.6),
      smoothScrolling: true,
      renderSideBySide: split,
      ...diffEditorOptions(options),
      // The split button decides: Monaco would otherwise fall back to one column in a pane under 900px wide.
      useInlineViewWhenSpaceIsLimited: false,
    })
    editor.setModel({ original, modified })
    // The strip beside the scrollbar shows where the changes are in the whole file; a click there scrolls to it.
    editor.updateOptions({ renderOverviewRuler: true })
    const updated = editor.onDidUpdateDiff(() => setChangeCount(editor.getLineChanges()?.length ?? 0))

    editorRef.current = editor
    folded.current = options.collapseUnchanged
    const load = async () => {
      const current = ++request
      try {
        const diff = view.oid
          ? await invoke(
              view.stash ? 'git.stashFileDiff' : 'git.commitFileDiff',
              reader.current,
              binding.repoId,
              view.oid,
              view.path,
              { images: true },
            )
          : await invoke('git.diff', reader.current, binding.repoId, view.path, view.staged, { images: true })
        if (disposed || current !== request) return
        if (original.getValue() !== diff.original) original.setValue(diff.original)
        if (modified.getValue() !== diff.modified) modified.setValue(diff.modified)
        setBinary(diff.binary)
        setError(null)
      } catch (reason) {
        if (!disposed && current === request) setError(errorText(reason))
      } finally {
        if (!disposed && current === request) setLoading(false)
      }
    }
    void load()
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = on('fs:changed', ({ cwd, path }) => {
      if (view.oid || cwd !== binding.cwd || (path !== view.path && path !== '.git/index' && path !== '.git/HEAD'))
        return
      clearTimeout(timer)
      timer = setTimeout(() => void load(), 100)
    })
    return () => {
      disposed = true
      off()
      clearTimeout(timer)
      editorRef.current = null
      updated.dispose()
      editor.setModel(null)
      editor.dispose()
      original.dispose()
      modified.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [binding.repoId, binding.cwd, view.path, view.staged, view.o...] by design; the values it reads beyond these are current as of that run
  }, [binding.repoId, binding.cwd, view.path, view.staged, view.oid, view.stash, invoke, on])

  useEffect(() => {
    editorRef.current?.updateOptions({ renderSideBySide: split })
  }, [split])
  const folded = useRef(options.collapseUnchanged)
  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    editor.updateOptions(diffEditorOptions(options))
    if (folded.current === options.collapseUnchanged) return
    folded.current = options.collapseUnchanged
    refreshUnchangedRegions(editor)
  }, [options])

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

  return (
    <div ref={attach} data-diff-steps className="file-view flex flex-col flex-1 min-h-0 min-w-0">
      <div
        className={cn(
          "view-header [&_.path]:flex-1 [&_button]:text-control [&_button]:p-[2px_8px] [&_[aria-pressed='true']]:bg-hover [&_[aria-pressed='true']]:text-foreground flex flex-wrap gap-x-2.5 items-center min-h-8 p-[2px_12px] flex-none min-w-0 text-control text-muted-foreground",
          // Its path starts under the toolbar's text.
          embedded && 'gap-x-1 pr-2 pl-[18px]',
        )}
      >
        {!embedded && <span className="strong font-semibold">{binding.repoName}</span>}
        <span
          className="path text-muted-foreground overflow-hidden text-ellipsis whitespace-nowrap min-w-32"
          title={view.path}
        >
          {view.path}
        </span>
        {/* In the Changes tab the list's Staged and Unstaged groups say which this is, and the path needs the room. */}
        <span className={cn('muted text-muted-foreground small text-caption', embedded && !view.oid && 'sr-only')}>
          {view.oid
            ? t(view.stash ? '{0} · Base → stash' : '{0} · Parent → commit', { '0': view.oid.slice(0, 7) })
            : view.staged === 'all'
              ? t('Changes')
              : view.staged
                ? t('Staged changes')
                : t('Unstaged changes')}
        </span>
        {(['previous', 'next'] as const).map((direction) => (
          <Button
            key={direction}
            variant="ghost"
            size="icon-xs"
            className="ghost bg-transparent border-transparent hover:bg-hover aria-expanded:bg-hover icon size-(--action-size) flex-none justify-center small-icon"
            aria-label={direction === 'next' ? t('Next change') : t('Previous change')}
            title={
              changeCount
                ? `${direction === 'next' ? t('Next change') : t('Previous change')} (${formatKeys(DIFF_STEP_KEYS[direction])})`
                : t('No changes in this file')
            }
            disabled={!changeCount}
            onClick={() => step(direction)}
          >
            {direction === 'next' ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </Button>
        ))}
        {!embedded && <DiffOptionToggles options={options} onChange={setOptions} />}
        {!embedded && <DiffLayoutToggle split={split} narrow={!splitFits} onChange={setSplit} />}
        <Button
          variant={embedded ? 'ghost' : 'secondary'}
          size={embedded ? 'icon-xs' : undefined}
          aria-label={t('Open file')}
          title={t('Open file')}
          onClick={() => ws.openView(taskId, { kind: 'file', repoId: binding.repoId, path: view.path })}
        >
          {embedded ? <FileText size={14} /> : t('Open file')}
        </Button>
      </div>
      {error && <PaneBanner tone="bad">{error}</PaneBanner>}
      <div className="relative flex-1 min-h-0">
        {/* The diff editor is created once per file, so it stays mounted, hidden, while a binary change shows. */}
        <div ref={host} className={cn('editor-host h-full', binary && 'hidden')} />
        {binary && <DiffBinaryView path={view.path} binary={binary} split={split} />}
        {loading && (
          <div className="absolute inset-0 flex bg-surface">
            <LoadingLine className="flex-1" />
          </div>
        )}
      </div>
    </div>
  )
}
