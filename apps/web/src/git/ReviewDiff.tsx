import { t, useLanguage } from '../i18n'
import { diffEditorOptions, useDiffOptions } from './diffLayout'
import { afterLineForBefore } from '@ramu/shared/review/reviewLines'
import { Button } from '@/components/desktop-button'
import { ChevronDown, ChevronUp, MessageSquarePlus } from '@/icons'
import { createPortal } from 'react-dom'
import { useAppSettings } from '../settings/AppSettings'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { ChangeFile, ReviewComment } from '@ramu/shared/types'
import { LoadingLine } from '@/components/loading-line'
import type { monaco } from '../editor/monaco'
import { useMonaco } from '../editor/loadMonaco'
import { reviewCommentMenu } from '../editor/monacoMenu'
import { useNearViewport } from '../lib/useNearViewport'
import { editorThemeName } from '../editor/editorTheme'
import { DIFF_STEP_KEYS, changeToStep, useDiffSteps, type DiffStep } from './diffSteps'
import { formatKeys } from '../commands'

// Set when stepping past the last change of a file: the next file's diff takes it and lands on its first (or last) change.
const reviewEntry: { current: { fileId: string; direction: DiffStep; at: number } | null } = { current: null }
/** How long a file has to come in and take the step: later, landing would pull the reader away from something else. */
const ENTRY_MS = 8000
/** Goes on into another file. False while its diff is not drawn yet; it takes the step once it is. */
export function enterReviewFile(fileId: string, direction: DiffStep): boolean {
  reviewEntry.current = { fileId, direction, at: performance.now() }
  window.dispatchEvent(new CustomEvent('ramu:review-enter', { detail: { fileId } }))
  return !reviewEntry.current
}
/** The change last stepped to is marked, in one diff at a time. */
const marked: { current: (() => void) | null } = { current: null }
/** How far below the pinned headers a change lands, so the lines before it show too. */
const LEAD = 72
// Last measured height per file, so an editor that is remounted after scrolling away does not jump the page.
const flowHeights = new Map<string, number>()

/** The tallest a file's diff grows before it scrolls in its own box: every line it shows is drawn, so not without end. */
const tallest = () => Math.round((typeof window === 'undefined' ? 900 : window.innerHeight) * 3)

/**
 * About how tall a file's diff will be once its unchanged regions fold away, from its changed lines. The box takes
 * this height from the first frame, so the files under it are roughly in place before the diff has been worked out.
 */
export function estimatedDiffHeight(file: Pick<ChangeFile, 'addedLines' | 'removedLines'>, lineHeight = 21): number {
  const changed = (file.addedLines ?? 0) + (file.removedLines ?? 0)
  // Changes come in runs of a few lines, each shown with the lines around it and a bar for what is folded between.
  const lines = changed + Math.ceil(changed / 3) * 7 + 2
  return Math.min(tallest(), Math.max(100, Math.round(lines * lineHeight)))
}
/** How the lines a comment is being written on are drawn: tinted edge to edge, with a bar in the margin. */
const PICKED_LINES: monaco.editor.IModelDecorationOptions = {
  isWholeLine: true,
  className: 'review-pick-line',
  linesDecorationsClassName: 'review-pick-bar',
}

/** Changed lines have their number in their colour and a bar at the edge, in place of a sign beside the code. */
const CHANGED_NUMBERS = {
  old: { isWholeLine: true, lineNumberClassName: 'review-removed-number' },
  new: { isWholeLine: true, lineNumberClassName: 'review-added-number' },
} satisfies Record<string, monaco.editor.IModelDecorationOptions>

/** The change last stepped to: a bar in the margin, leaving its added and removed colors alone. */
const STEPPED_LINES: monaco.editor.IModelDecorationOptions = {
  isWholeLine: true,
  linesDecorationsClassName: 'review-pick-bar',
}

export interface InlineReviewBlock {
  key: string
  side: 'old' | 'new'
  line: number
  content: ReactNode
}
export function ReviewDiff({
  file,
  comments,
  onSelect,
  onComment,
  flow = false,
  inlineBlocks = [],
  picked = null,
  sideBySide: layout,
  visible = true,
}: {
  file: ChangeFile
  comments: ReviewComment[]
  onSelect: (side: 'old' | 'new', line: number, endLine: number) => void
  onComment?: (side: 'old' | 'new', line: number, endLine: number) => void
  flow?: boolean
  inlineBlocks?: InlineReviewBlock[]
  /** The lines a comment is being written on: kept marked as a block while its form is open. */
  picked?: { side: 'old' | 'new'; line: number; endLine: number } | null
  sideBySide?: boolean
  visible?: boolean
}) {
  useLanguage()
  const { preferences } = useAppSettings()
  const [options] = useDiffOptions()
  const [localSideBySide, setSideBySide] = useState(true),
    [hasChanges, setHasChanges] = useState(false),
    [computed, setComputed] = useState(false),
    [height, setHeight] = useState(
      () => flowHeights.get(file.id) ?? estimatedDiffHeight(file, Math.round(preferences.editorFontSize * 1.6)),
    ),
    [capped, setCapped] = useState(false)
  const sideBySide = layout ?? localSideBySide
  const [lineChanges, setLineChanges] = useState<monaco.editor.ILineChange[]>([])
  const changeIndex = useRef(-1)
  const viewState = useRef<monaco.editor.IDiffEditorViewState | null>(null)
  const [zoneHosts, setZoneHosts] = useState<Map<string, HTMLElement>>(new Map())
  const host = useRef<HTMLDivElement>(null),
    editor = useRef<monaco.editor.IStandaloneDiffEditor | null>(null)
  const near = useNearViewport(host, visible)
  const [requested, setRequested] = useState(false)
  const visited = useRef(false)
  if (near || requested) visited.current = true
  // Lazily create a diff once, then retain it while this tab is visible.
  // Rebuilding it at viewport edges clears its canvas and recomputes heights.
  const monaco = useMonaco(visible && visited.current)
  const mounted = visible && visited.current && !!monaco
  const pendingLine = useRef<{ side: 'old' | 'new'; line: number; endLine: number } | null>(null)
  const pendingNavigation = useRef<DiffStep | null>(null)
  useEffect(() => {
    if (near) setRequested(false)
  }, [near])
  const clearZones = useRef<(() => void) | null>(null)
  const activeSide = useRef<'old' | 'new'>('new')
  const navigateRef = useRef<(direction: DiffStep) => void>(() => {})
  const wrap = useRef<HTMLDivElement>(null)
  // A flowing diff is stepped through by the Changes page, which picks the file in view.
  useDiffSteps(wrap, (direction) => navigateRef.current(direction))
  const handlers = useRef({ onSelect, onComment, inlineBlocks })
  handlers.current = { onSelect, onComment, inlineBlocks }
  const selection = (side: 'old' | 'new') => {
    const pane = side === 'old' ? editor.current?.getOriginalEditor() : editor.current?.getModifiedEditor(),
      range = pane?.getSelection()
    if (range)
      return {
        side,
        line: range.startLineNumber,
        endLine:
          range.endColumn === 1 && range.endLineNumber > range.startLineNumber
            ? range.endLineNumber - 1
            : range.endLineNumber,
      }
    return null
  }
  const comment = (side: 'old' | 'new') => {
    const range = selection(side)
    if (range) handlers.current.onComment?.(range.side, range.line, range.endLine)
  }
  // Until the diff is worked out the editor holds the whole file: sizing to that, then to the folded result, made the
  // card grow and shrink in front of the reader.
  const settled = useRef(false)
  const size = () => {
    const diff = editor.current
    if (!flow || !diff || !settled.current) return
    // A big diff scrolls inside its own bounded box instead of stretching the page, so the layout and sticky headings stay stable.
    const content = Math.max(
        100,
        diff.getOriginalEditor().getContentHeight(),
        diff.getModifiedEditor().getContentHeight(),
      ),
      next = Math.min(content, tallest())
    flowHeights.set(file.id, next)
    setHeight(next)
    setCapped(content > next)
  }
  useLayoutEffect(() => {
    if (!mounted || !monaco) return
    setComputed(false)
    const original = monaco.editor.createModel(
        file.oldContent,
        undefined,
        monaco.Uri.from({ scheme: 'inmemory', path: `/${crypto.randomUUID()}/${file.path}` }),
      ),
      modified = monaco.editor.createModel(file.newContent, original.getLanguageId())
    const diff = monaco.editor.createDiffEditor(host.current!, {
      theme: editorThemeName(),
      readOnly: true,
      // Its mark would cover the line's number, and nothing here can be edited.
      lightbulb: { enabled: monaco.editor.ShowLightbulbIconMode.Off },
      originalEditable: false,
      automaticLayout: true,
      renderSideBySide: sideBySide,
      ...diffEditorOptions(options),
      useInlineViewWhenSpaceIsLimited: false,
      // Comment marks sit beside the code instead, so the old and new numbers stand close together.
      glyphMargin: false,
      // One more than the longest number takes, so the numbers keep off the bar at the pane's edge.
      lineNumbersMinChars: Math.max(3, String(Math.max(original.getLineCount(), modified.getLineCount())).length) + 1,
      lineDecorationsWidth: 12,
      folding: false,
      overviewRulerLanes: 0,
      minimap: { enabled: false },
      fontSize: preferences.editorFontSize,
      lineHeight: Math.round(preferences.editorFontSize * 1.6),
      // A review is read-only: no caret, bracket boxes or current-line band competing with the changes.
      renderLineHighlight: 'none',
      matchBrackets: 'never',
      guides: { indentation: true, highlightActiveIndentation: false, bracketPairs: false },
      cursorStyle: 'line-thin',
      cursorBlinking: 'solid',
      occurrencesHighlight: 'off',
      selectionHighlight: false,
      accessibilityVerbose: true,
      scrollBeyondLastLine: false,
      ...(flow
        ? {
            scrollbar: { vertical: 'hidden', alwaysConsumeMouseWheel: false },
          }
        : {}),
    })
    // A new editor (the layout changed, the file came back into view) holds the whole file again until it is diffed.
    settled.current = false
    setComputed(false)
    const viewModel = diff.createViewModel({ original, modified })
    diff.setModel(viewModel)
    // No strip of changes: unchanged lines are folded, so the changes are close together, and a file in a stack has the
    // page's own scrollbar beside it.
    diff.updateOptions({
      renderOverviewRuler: false,
      scrollbar: { vertical: flow ? 'hidden' : 'auto', alwaysConsumeMouseWheel: !flow },
    })
    editor.current = diff
    // Inline, the old numbers are laid over the new ones (styles.css), so both versions share one column.
    const oldPane = diff.getOriginalEditor()
    const share = () =>
      host.current?.style.setProperty('--old-numbers', `${Math.max(5, oldPane.getLayoutInfo().decorationsLeft)}px`)
    share()
    const shared = oldPane.onDidLayoutChange(share)
    // Monaco gives the old side of a split its marker margin back whenever the options change.
    const { glyphMargin } = monaco.editor.EditorOption
    const even = () => {
      if (oldPane.getOption(glyphMargin)) oldPane.updateOptions({ glyphMargin: false })
    }
    even()
    const evened = oldPane.onDidChangeConfiguration((event) => event.hasChanged(glyphMargin) && even())
    if (viewState.current) diff.restoreViewState(viewState.current)
    const updated = diff.onDidUpdateDiff(() => {
      const changes = diff.getLineChanges() ?? []
      setHasChanges(!!changes.length)
      settled.current = true
      setComputed(true)
      setLineChanges((previous) => (JSON.stringify(previous) === JSON.stringify(changes) ? previous : changes))
      size()
    })
    const disposables = [
      ['old', diff.getOriginalEditor()] as const,
      ['new', diff.getModifiedEditor()] as const,
    ].flatMap(([side, pane]) => {
      const hover = pane.createDecorationsCollection()
      const dragged = pane.createDecorationsCollection()
      let anchor: number | null = null,
        lastAnchor: number | null = null,
        endpoint = 1
      // The lines being picked are marked whole, edge to edge, as a pull request's are: a text selection covers only
      // the characters, so short lines in the block looked left out.
      const highlight = (start: number, end: number) =>
        dragged.set([
          { range: new monaco.Range(Math.min(start, end), 1, Math.max(start, end), 1), options: PICKED_LINES },
        ])
      const up = () => {
        if (anchor !== null) {
          const start = anchor
          anchor = null
          dragged.clear()
          const from = Math.min(start, endpoint),
            to = Math.max(start, endpoint)
          // The editor selected the text of the lines dragged over; the block marks them now, so that selection goes.
          pane.setSelection(new monaco.Selection(to, 1, to, 1))
          handlers.current.onComment?.(side, from, to)
        }
      }
      window.addEventListener('mouseup', up)
      const unregister = onComment ? reviewCommentMenu(pane, () => comment(side)) : () => {}
      return [
        pane.onDidContentSizeChange(size),
        pane.onDidChangeCursorSelection(() => {
          const range = selection(side)
          // A drag down the line numbers moves the editor's own selection; the block follows its far end.
          if (range && anchor !== null) {
            endpoint = range.line < anchor ? range.line : range.endLine
            highlight(anchor, endpoint)
          }
          if (range) handlers.current.onSelect(range.side, range.line, range.endLine)
        }),
        pane.onMouseDown((event) => {
          activeSide.current = side
          if (!onComment || event.event.browserEvent.button !== 0 || !event.target.position) return
          if (
            event.target.type === monaco.editor.MouseTargetType.GUTTER_LINE_DECORATIONS ||
            event.target.type === monaco.editor.MouseTargetType.GUTTER_LINE_NUMBERS
          ) {
            event.event.preventDefault()
            const line = event.target.position.lineNumber
            anchor = event.event.shiftKey && lastAnchor !== null ? lastAnchor : line
            lastAnchor = anchor
            endpoint = line
            highlight(anchor, line)
          }
        }),
        pane.onMouseMove((event) => {
          if (!onComment || !event.target.position) return
          const line = event.target.position.lineNumber
          if (anchor !== null) {
            endpoint = line
            highlight(anchor, line)
          } else
            hover.set([
              {
                range: new monaco.Range(line, 1, line, 1),
                options: {
                  linesDecorationsClassName: 'review-add-mark',
                  linesDecorationsTooltip: t('Click or drag to comment on lines'),
                },
              },
            ])
        }),
        pane.onMouseLeave(() => hover.clear()),
        {
          dispose: () => {
            window.removeEventListener('mouseup', up)
            unregister()
            hover.clear()
            dragged.clear()
          },
        },
      ]
    })
    size()
    return () => {
      viewState.current = diff.saveViewState()
      clearZones.current?.()
      clearZones.current = null
      updated.dispose()
      shared.dispose()
      evened.dispose()
      disposables.forEach((d) => d.dispose())
      // Cancel the owning view model before releasing text models. Monaco's implicit
      // model release can defer cancellation past a rapid viewport/tab teardown.
      // A Monaco disposal error must not leak the text models or leave a dead editor behind while scrolling.
      try {
        diff.setModel(null)
        viewModel.dispose()
        diff.dispose()
      } catch (error) {
        console.warn('Review diff teardown failed', (error as { errors?: unknown[] }).errors ?? error)
      } finally {
        editor.current = null
        original.dispose()
        modified.dispose()
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [file.id, flow, mounted] by design; the values it reads beyond these are current as of that run
  }, [file.id, flow, mounted])
  // An uncommitted file keeps changing while it is read: its new text goes into the diff already drawn.
  const { oldContent, newContent } = file
  useEffect(() => {
    const model = editor.current?.getModel()
    if (!model) return
    if (model.original.getValue() !== oldContent) model.original.setValue(oldContent)
    if (model.modified.getValue() !== newContent) model.modified.setValue(newContent)
  }, [oldContent, newContent])
  useLayoutEffect(() => {
    // Cached off-screen editors retain their models and rendered surface,
    // but need not observe every intermediate pane width while resizing.
    const diff = editor.current
    if (!diff) return
    const active = near || requested
    diff.updateOptions({ automaticLayout: active })
    if (active) diff.layout()
  }, [near, requested, mounted])
  useLayoutEffect(() => {
    editor.current?.updateOptions({
      renderSideBySide: sideBySide,
      ...diffEditorOptions(options),
      fontSize: preferences.editorFontSize,
      lineHeight: Math.round(preferences.editorFontSize * 1.6),
    })
    size()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [sideBySide, options, preferences.editorFontSize, mounted] by design; the values it reads beyond these are current as of that run
  }, [sideBySide, options, preferences.editorFontSize, mounted])
  const zoneSpec = inlineBlocks.map((block) => `${block.key}:${block.side}:${block.line}`).join('|')
  useLayoutEffect(() => {
    const diff = editor.current
    if (!diff) return
    const nodes = new Map<string, HTMLElement>()
    const accessibility = new Map<HTMLElement, string | null>()
    const disposables = handlers.current.inlineBlocks.map((block) => {
      const pane = block.side === 'old' && sideBySide ? diff.getOriginalEditor() : diff.getModifiedEditor()
      const line = block.side === 'old' && !sideBySide ? afterLineForBefore(block.line, lineChanges) : block.line
      const wrapper = document.createElement('div'),
        body = document.createElement('div')
      wrapper.className = 'review-inline-zone'
      body.className = 'review-inline-body'
      wrapper.append(body)
      // Keep discussion width tied to the visible pane, not the code's scroll width.
      const resize = () => {
        body.style.width = `${pane.getLayoutInfo().contentWidth}px`
      }
      resize()
      const layoutListener = pane.onDidLayoutChange(resize)
      const zone: monaco.editor.IViewZone = {
        afterLineNumber: Math.min(line, pane.getModel()!.getLineCount()),
        heightInPx: 100,
        domNode: wrapper,
        suppressMouseDown: false,
        showInHiddenAreas: true,
      }
      let zoneId = ''
      pane.changeViewZones((accessor) => {
        zoneId = accessor.addZone(zone)
      })
      // Monaco hides view zones from assistive technology; these zones contain real forms.
      const parent = wrapper.parentElement
      if (parent) {
        if (!accessibility.has(parent)) accessibility.set(parent, parent.getAttribute('aria-hidden'))
        parent.removeAttribute('aria-hidden')
      }
      const observer = new ResizeObserver(() => {
        const next = Math.ceil(body.getBoundingClientRect().height) + 16
        if (next !== zone.heightInPx) {
          zone.heightInPx = next
          pane.changeViewZones((accessor) => accessor.layoutZone(zoneId))
          size()
        }
      })
      observer.observe(body)
      nodes.set(block.key, body)
      return () => {
        observer.disconnect()
        layoutListener.dispose()
        pane.changeViewZones((accessor) => accessor.removeZone(zoneId))
      }
    })
    setZoneHosts(nodes)
    size()
    let cleared = false
    const cleanup = () => {
      if (cleared) return
      cleared = true
      disposables.forEach((dispose) => dispose())
      accessibility.forEach((hidden, parent) => {
        if (hidden === null) parent.removeAttribute('aria-hidden')
        else parent.setAttribute('aria-hidden', hidden)
      })
    }
    clearZones.current = cleanup
    return () => {
      cleanup()
      if (clearZones.current === cleanup) clearZones.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [file.id, zoneSpec, sideBySide, lineChanges, mounted] by design; the values it reads beyond these are current as of that run
  }, [file.id, zoneSpec, sideBySide, lineChanges, mounted])
  const revealLine = (target: { side: 'old' | 'new'; line: number; endLine: number }) => {
    if (!editor.current?.getLineChanges()) {
      pendingLine.current = target
      setRequested(true)
      return
    }
    const pane = target.side === 'old' ? editor.current.getOriginalEditor() : editor.current.getModifiedEditor()
    pane.setSelection({
      startLineNumber: target.line,
      startColumn: 1,
      endLineNumber: target.endLine,
      endColumn: pane.getModel()!.getLineMaxColumn(target.endLine),
    })
    pane.focus()
    if (flow) showAt(pane, pane.getTopForLineNumber(target.line, true))
    else pane.revealLineInCenter(target.line)
  }
  /** Where reading starts: just under the headers pinned above this diff. Null when it is not in a stack of files. */
  const reading = () => {
    const root = host.current?.closest<HTMLElement>('.changes-page')
    const card = host.current?.closest<HTMLElement>('.review-file-card')
    const header = card?.querySelector<HTMLElement>('.review-file-heading')
    if (!root || !card || !header) return null
    const page = root.getBoundingClientRect()
    const pinned = page.top + (parseFloat(getComputedStyle(header).top) || 0)
    return { root, card, pinned, top: pinned + header.offsetHeight, bottom: page.bottom }
  }
  /**
   * Brings a line of the diff (`top` is its place in the pane) to the same spot under the pinned headers every time, at
   * once: a glide would still be under way at the next press. The file's header stays pinned, so its buttons stay put.
   */
  const showAt = (pane: monaco.editor.ICodeEditor, top: number) => {
    const place = () => {
      const at = reading()
      if (!host.current || !at) return
      // A tall diff scrolls in its own box first, then the page brings the box into place.
      pane.setScrollTop(top - LEAD, 1)
      const line = host.current.getBoundingClientRect().top + top - pane.getScrollTop() - at.top
      const pin = at.card.getBoundingClientRect().top - at.pinned
      const roomy = capped && line - pin < (at.bottom - at.top) * 0.7
      at.root.scrollBy({ top: roomy || line - pin <= LEAD ? pin : line - LEAD, behavior: 'instant' })
    }
    editor.current?.layout()
    place()
    // Files above may take their height as the page reaches them.
    requestAnimationFrame(place)
  }
  useEffect(() => {
    const reveal = (event: Event) => {
      const target = (event as CustomEvent).detail
      if (target?.fileId === file.id) revealLine(target)
    }
    window.addEventListener('ramu:review-line', reveal)
    return () => window.removeEventListener('ramu:review-line', reveal)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [file.id, flow] by design; the values it reads beyond these are current as of that run
  }, [file.id, flow])
  useEffect(() => {
    const diff = editor.current
    if (!diff) return
    const collections = [['old', diff.getOriginalEditor()] as const, ['new', diff.getModifiedEditor()] as const].map(
      ([side, pane]) =>
        pane.createDecorationsCollection(
          comments
            .filter((c) => c.side === side && c.scope !== 'file' && c.state !== 'resolved')
            .map((c) => ({
              range: { startLineNumber: c.line, startColumn: 1, endLineNumber: c.endLine, endColumn: 1 },
              options: {
                isWholeLine: true,
                className: 'review-comment-line',
                lineNumberClassName: 'review-commented-number',
                lineNumberHoverMessage: { value: `${c.author === 'ai' ? 'AI' : 'You'}: ${c.text}` },
              },
            })),
        ),
    )
    return () => collections.forEach((c) => c.clear())
  }, [comments, mounted])
  useEffect(() => {
    const diff = editor.current
    if (!diff) return
    const mark = (pane: monaco.editor.ICodeEditor, side: 'old' | 'new', lines: [number, number][]) =>
      pane.createDecorationsCollection(
        lines
          // A change with nothing on this side ends at line 0.
          .filter(([, end]) => end > 0)
          .map(([start, end]) => ({
            range: { startLineNumber: start, startColumn: 1, endLineNumber: end, endColumn: 1 },
            options: CHANGED_NUMBERS[side],
          })),
      )
    const marks = [
      mark(
        diff.getOriginalEditor(),
        'old',
        lineChanges.map((change) => [change.originalStartLineNumber, change.originalEndLineNumber]),
      ),
      mark(
        diff.getModifiedEditor(),
        'new',
        lineChanges.map((change) => [change.modifiedStartLineNumber, change.modifiedEndLineNumber]),
      ),
    ]
    return () => marks.forEach((each) => each.clear())
  }, [lineChanges, mounted])
  const pickedSide = picked?.side,
    pickedLine = picked?.line,
    pickedEnd = picked?.endLine
  useEffect(() => {
    const diff = editor.current
    if (!diff || !pickedSide || pickedLine === undefined || pickedEnd === undefined) return
    const pane = pickedSide === 'old' ? diff.getOriginalEditor() : diff.getModifiedEditor()
    const lines = pane.getModel()?.getLineCount() ?? 0
    if (pickedEnd > lines) return
    const marked = pane.createDecorationsCollection([
      {
        range: { startLineNumber: pickedLine, startColumn: 1, endLineNumber: pickedEnd, endColumn: 1 },
        options: PICKED_LINES,
      },
    ])
    return () => marked.clear()
  }, [pickedSide, pickedLine, pickedEnd, mounted])
  useEffect(() => {
    const onNav = (event: Event) => {
      const detail = (event as CustomEvent).detail
      if (detail?.fileId === file.id && !detail.handled) {
        detail.handled = true
        if (!editor.current) {
          pendingNavigation.current = detail.direction
          setRequested(true)
        } else navigateRef.current(detail.direction)
      }
    }
    window.addEventListener('ramu:review-nav', onNav)
    return () => {
      window.removeEventListener('ramu:review-nav', onNav)
    }
  }, [file.id])
  /** Where a change starts in the new version's pane; inline, that is where its removed lines are drawn. */
  const changeTop = (pane: monaco.editor.ICodeEditor, change: monaco.editor.ILineChange) =>
    change.modifiedEndLineNumber > 0
      ? pane.getTopForLineNumber(change.modifiedStartLineNumber, true)
      : change.modifiedStartLineNumber > 0
        ? pane.getBottomForLineNumber(change.modifiedStartLineNumber)
        : 0
  const goToChange = (index: number) => {
    const diff = editor.current
    if (!diff) return
    changeIndex.current = index
    const change = lineChanges[index]!
    const [old, pane] = [diff.getOriginalEditor(), diff.getModifiedEditor()]
    const mark = (on: monaco.editor.ICodeEditor, start: number, end: number) =>
      on.createDecorationsCollection([
        {
          range: { startLineNumber: Math.max(1, start), startColumn: 1, endLineNumber: Math.max(1, end), endColumn: 1 },
          options: STEPPED_LINES,
        },
      ])
    marked.current?.()
    const marks = [
      // Lines only removed have no line of their own here: the one they came after stands for them.
      mark(pane, change.modifiedStartLineNumber, change.modifiedEndLineNumber || change.modifiedStartLineNumber),
      ...(change.originalEndLineNumber
        ? [mark(old, change.originalStartLineNumber, change.originalEndLineNumber)]
        : []),
    ]
    marked.current = () => marks.forEach((each) => each.clear())
    showAt(pane, changeTop(pane, change))
  }
  // Past the last change of a file, keep going in the next one; DiffStack picks the neighbouring file.
  const leaveFile = (direction: DiffStep) =>
    window.dispatchEvent(new CustomEvent('ramu:review-nav-file', { detail: { fileId: file.id, direction } }))
  const navigate = (direction: DiffStep) => {
    if (!editor.current?.getLineChanges()) {
      pendingNavigation.current = direction
      setRequested(true)
      return
    }
    if (!flow) {
      editor.current?.goToDiff(direction)
      return
    }
    const pane = editor.current.getModifiedEditor()
    const at = reading()
    const box = host.current!.getBoundingClientRect()
    const tops = lineChanges.map((change) => box.top + changeTop(pane, change) - pane.getScrollTop() - (at?.top ?? 0))
    const room = Math.min(at?.bottom ?? Infinity, box.bottom) - (at?.top ?? 0)
    const next = changeToStep(tops, changeIndex.current, room, direction)
    if (next === null) leaveFile(direction)
    else goToChange(next)
  }
  const enter = () => {
    const entry = reviewEntry.current
    if (!entry || entry.fileId !== file.id || !computed) return
    reviewEntry.current = null
    if (performance.now() - entry.at > ENTRY_MS) return
    if (lineChanges.length) goToChange(entry.direction === 'next' ? 0 : lineChanges.length - 1)
  }
  const enterRef = useRef(enter)
  enterRef.current = enter
  useEffect(() => {
    // Other changes than the ones counted before, so the last step names none of them.
    changeIndex.current = -1
    if (!editor.current) return
    if (pendingLine.current) {
      const target = pendingLine.current
      pendingLine.current = null
      revealLine(target)
    }
    if (pendingNavigation.current && computed) {
      const direction = pendingNavigation.current
      pendingNavigation.current = null
      navigateRef.current(direction)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [mounted, computed, lineChanges] by design; the values it reads beyond these are current as of that run
  }, [mounted, computed, lineChanges])
  useEffect(() => {
    enterRef.current()
  }, [computed, lineChanges, file.id])
  useEffect(() => {
    const onEnter = (event: Event) => {
      if ((event as CustomEvent).detail?.fileId === file.id) enterRef.current()
    }
    window.addEventListener('ramu:review-enter', onEnter)
    return () => window.removeEventListener('ramu:review-enter', onEnter)
  }, [file.id])
  navigateRef.current = navigate
  return (
    <div
      ref={wrap}
      data-diff-steps={flow ? undefined : true}
      className={`review-diff-wrap${flow ? ' flowing-diff' : ''}`}
    >
      <div className="review-diff-controls [&_[aria-pressed='true']]:bg-hover [&_[aria-pressed='true']]:text-foreground [.review-diff-wrap.flowing-diff_>_&]:hidden flex items-center gap-[5px] p-[5px_10px] [border-bottom:1px_solid_var(--line)] bg-card">
        {layout === undefined && (
          <div role="group" aria-label={t('Diff layout')}>
            <Button
              variant="ghost"
              size="sm"
              className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover small text-caption"
              aria-pressed={!sideBySide}
              onClick={() => setSideBySide(false)}
            >
              {t('Inline')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover small text-caption"
              aria-pressed={sideBySide}
              onClick={() => setSideBySide(true)}
            >
              {t('Split')}
            </Button>
          </div>
        )}
        {onComment && (
          <Button
            variant="ghost"
            size="sm"
            className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover small text-caption"
            onClick={() => comment(activeSide.current)}
          >
            <MessageSquarePlus size={13} />
            {t('Comment on selection')}
          </Button>
        )}
        <span className="grow flex-1 min-w-0 text-left" />
        <Button
          variant="ghost"
          size="icon-xs"
          className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover icon p-0 size-(--action-size) flex-none justify-center small-icon p-0 size-(--action-compact)"
          aria-label={t('Previous change')}
          disabled={!hasChanges}
          title={
            hasChanges
              ? `${t('Previous change')} (${formatKeys(DIFF_STEP_KEYS.previous)})`
              : t('No changes in this file')
          }
          onClick={() => navigate('previous')}
        >
          <ChevronUp size={14} />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover icon p-0 size-(--action-size) flex-none justify-center small-icon p-0 size-(--action-compact)"
          aria-label={t('Next change')}
          disabled={!hasChanges}
          title={hasChanges ? `${t('Next change')} (${formatKeys(DIFF_STEP_KEYS.next)})` : t('No changes in this file')}
          onClick={() => navigate('next')}
        >
          <ChevronDown size={14} />
        </Button>
      </div>
      <div className="relative overflow-x-clip">
        <div
          ref={host}
          data-inline={!sideBySide || undefined}
          className="review-diff [.pair-review_&]:h-[clamp(280px,_45vh,_600px)] [.pair-review_.flowing-diff_&]:min-h-[100px] h-[410px] w-full"
          // Shown once the diff is worked out, in one step, rather than as the whole file that then folds.
          style={flow ? { height, opacity: computed ? 1 : 0 } : undefined}
          aria-label={t('Changes to {0}', { '0': file.path })}
        />
        {flow && !computed && <LoadingLine className="absolute inset-0 overflow-hidden" />}
      </div>
      {mounted &&
        inlineBlocks.map((block) => {
          const target = zoneHosts.get(block.key)
          return target
            ? createPortal(
                <div
                  className="review-inline-interaction min-w-0 whitespace-normal [overflow-wrap:anywhere]"
                  onKeyDown={(event) => event.stopPropagation()}
                >
                  {block.content}
                </div>,
                target,
                block.key,
              )
            : null
        })}
    </div>
  )
}
