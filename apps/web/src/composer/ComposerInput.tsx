import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
} from 'react'
import { createPortal } from 'react-dom'
import { WandSparkles } from '@/icons'
import { Badge } from '@/components/ui/badge'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/desktop-button'
import { REFERENCE_CHIP, ReferenceChipIcon } from '../chat/ReferenceChipView'
import {
  atomDeletion,
  atomStep,
  atomTyping,
  composerDraft,
  deleteDraftAtom,
  type DraftChip,
} from '@ramu/shared/chat/composerDraft'
import { markdownRuns, toggleMarkdownWrap } from '@ramu/shared/chat/markdownRuns'
import { draftChip } from '@ramu/shared/chat/referenceChip'
import { localFileLink } from '@ramu/shared/workspace/fileLinks'
import { t } from '../i18n'
import type { SkillInfo } from '@ramu/shared/types'

export interface ComposerInputHandle {
  focus(): void
  setSelectionRange(start: number, end: number): void
  setRangeText(text: string, start: number, end: number, mode?: string): void
  readonly selectionStart: number
  readonly selectionEnd: number
  readonly value: string
}

export function composerInputText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (node instanceof HTMLElement) {
    if (node.hasAttribute('data-composer-input') && !node.textContent && !node.querySelector('[data-source]')) return ''
    if (node.dataset.source !== undefined) return node.dataset.source
    if (node.tagName === 'BR') return '\n'
  }
  if (node.childNodes.length === 1 && node.firstChild instanceof HTMLElement && node.firstChild.tagName === 'BR')
    return ''
  let result = ''
  for (const child of node.childNodes) {
    if (child instanceof HTMLElement && /^(DIV|P)$/.test(child.tagName) && result && !result.endsWith('\n'))
      result += '\n'
    result += composerInputText(child)
  }
  return result
}

function offsets(root: HTMLElement) {
  const selection = document.getSelection()
  if (!selection?.rangeCount || !root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) {
    const end = composerInputText(root).length
    return { start: end, end }
  }
  const range = selection.getRangeAt(0)
  const prefix = document.createRange()
  prefix.selectNodeContents(root)
  prefix.setEnd(range.startContainer, range.startOffset)
  const start = composerInputText(prefix.cloneContents()).length
  return { start, end: start + composerInputText(range.cloneContents()).length }
}

export function selectComposerInput(root: HTMLElement, start: number, end = start) {
  const point = (offset: number): [Node, number] => {
    let consumed = 0
    for (const child of root.childNodes) {
      const length = composerInputText(child).length
      if (offset <= consumed + length) {
        if (child.nodeType === Node.TEXT_NODE) return [child, Math.max(0, Math.min(length, offset - consumed))]
        // Styled Markdown is ordinary text inside a span; only chips are stepped over as one character block.
        if (child instanceof HTMLElement && child.dataset.md !== undefined && child.firstChild)
          return [child.firstChild, Math.max(0, Math.min(length, offset - consumed))]
        const index = Array.from(root.childNodes).indexOf(child)
        return [root, index + (offset > consumed ? 1 : 0)]
      }
      consumed += length
    }
    return [root, root.childNodes.length]
  }
  const range = document.createRange(),
    [a, x] = point(start),
    [b, y] = point(end)
  range.setStart(a, x)
  range.setEnd(b, y)
  const selection = document.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

/** The fade at the box's edges while text is scrolled out past them, as set in ui.css. */
const EDGE_FADE = 12

/** Scrolls the box so a line stands clear of its edges and of the fade there. */
function revealLine(root: HTMLElement, line: DOMRect) {
  const box = root.getBoundingClientRect()
  const top = box.top + EDGE_FADE,
    bottom = box.bottom - EDGE_FADE
  if (line.top < top) root.scrollTop -= top - line.top
  else if (line.bottom > bottom) root.scrollTop += line.bottom - bottom
}

/** A press can put the caret, or a selection's moving end, in a line the edge fades, where the browser leaves it. */
function revealPressed(root: HTMLElement) {
  const selection = document.getSelection()
  const node = selection?.focusNode
  if (!selection || !node || !root.contains(node) || root.scrollHeight <= root.clientHeight) return
  const range = document.createRange()
  range.setStart(node, selection.focusOffset)
  const line = range.getClientRects()[0]
  if (line) revealLine(root, line)
}

/**
 * Keeps the line being written in view once the box scrolls. The browser does this only for its own edits, and this box
 * redraws its text and sets the caret itself.
 */
function revealCaret(root: HTMLElement, caret: number, length: number) {
  if (root.scrollHeight <= root.clientHeight) return
  // After a final line break the caret has no box to measure, and the end is where it is.
  if (caret >= length) {
    root.scrollTop = root.scrollHeight
    return
  }
  const selection = document.getSelection()
  if (!selection?.rangeCount) return
  const range = selection.getRangeAt(0).cloneRange()
  range.collapse(false)
  // On an empty line the caret has no box either, so the line break after it stands in.
  if (!range.getClientRects().length && range.endContainer.nodeType === Node.TEXT_NODE) {
    const text = range.endContainer as Text
    if (range.endOffset < text.length) range.setEnd(text, range.endOffset + 1)
  }
  const line = range.getClientRects()[0]
  if (line) revealLine(root, line)
}

export function focusComposer(root: Element | null, caret?: number) {
  const input = root?.querySelector<HTMLElement>('[data-composer-input]')
  input?.focus()
  if (input && caret !== undefined) selectComposerInput(input, caret)
}

/**
 * What a chip stands for, in full, for its popover: a quote's text, a file's path, where a secret is, a thread's title,
 * a pull request's address, a skill's or command's name.
 */
function chipDetail(chip: DraftChip) {
  if (chip.kind === 'quote' || chip.kind === 'thread') return chip.label
  if (chip.kind === 'pull-request') return chip.target!
  if (chip.kind === 'file') return localFileLink(chip.target!)?.path ?? chip.target!
  if (chip.kind === 'secret') return t('The agent reads this secret from {0}', { 0: chip.target! })
  return chip.source
}

/**
 * One reference in the draft. A file or folder opens at once on a press, with its path in the tooltip; Backspace removes
 * it like any other atom. Other references open a popover with what they stand for in full and what can be done with
 * them: find a quote's source in the conversation, or remove the reference.
 */
export function InlineChip({
  chip,
  onOpen,
  project = false,
  onFind,
  onRemove,
  skills,
}: {
  chip: DraftChip
  onOpen?: (target: string) => void
  /** For a thread chip: it names a project. */
  project?: boolean
  /** Finds a quote's source in the conversation; absent outside a thread. */
  onFind?: (text: string) => void
  onRemove?: () => void
  /** For a skill chip: the skills it can name, so its popover shows what the skill does and where it lives. */
  skills?: () => Promise<SkillInfo[]>
}) {
  const [open, setOpen] = useState(false)
  const [skill, setSkill] = useState<SkillInfo | null>(null)
  useEffect(() => {
    if (!open || !skills || skill) return
    let live = true
    // A host that can't list skills leaves the chip's own text.
    void skills().then(
      (list) => live && setSkill(list.find((entry) => entry.name === chip.label) ?? null),
      () => {},
    )
    return () => {
      live = false
    }
  }, [open, skills, skill, chip.label])
  const target = chip.kind === 'file' ? chip.target : undefined
  const path = target !== undefined ? (localFileLink(target)?.path ?? target) : undefined
  const detail = chipDetail(chip)
  const act = (run: () => void) => () => {
    setOpen(false)
    run()
  }
  // Drawn as the sent message draws it, so a chip looks the same before and after sending.
  const shown = { ...draftChip(chip), project }
  const content = (
    <>
      <ReferenceChipIcon chip={shown} />
      <span className="truncate">{shown.label}</span>
    </>
  )
  // The chip is one atom in the draft: a press acts on it instead of moving the caret.
  const keepCaret = (event: React.MouseEvent) => event.preventDefault()
  if (target !== undefined && onOpen)
    return (
      <Badge
        variant="secondary"
        {...REFERENCE_CHIP}
        role="button"
        title={detail}
        onMouseDown={keepCaret}
        onClick={() => onOpen(target)}
      >
        {content}
      </Badge>
    )
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        nativeButton={false}
        render={
          <Badge
            variant="secondary"
            {...REFERENCE_CHIP}
            // A quote ends its own Markdown block, so no space is typed after it: its gap is its own, one space wide.
            className={chip.kind === 'quote' ? `${REFERENCE_CHIP.className} me-[0.3em]` : REFERENCE_CHIP.className}
            title={detail}
            onMouseDown={keepCaret}
          />
        }
      >
        {content}
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="w-[min(360px,calc(100vw-16px))] gap-2 p-3">
        {skill ? (
          <SkillDetail
            skill={skill}
            onOpen={onOpen && ((target) => act(() => onOpen(target))())}
            onRemove={onRemove && act(onRemove)}
          />
        ) : (
          <>
            <p
              className={`m-0 max-h-48 overflow-y-auto text-control whitespace-pre-wrap break-words ${chip.kind === 'quote' ? 'border-l-2 border-(--line-2) pl-2.5 text-muted-foreground' : 'font-mono text-caption text-muted-foreground'}`}
            >
              {detail}
            </p>
            <div className="flex flex-wrap items-center justify-end gap-1">
              {chip.kind === 'quote' && onFind && (
                <Button size="sm" variant="secondary" onClick={act(() => onFind(chip.label))}>
                  {t('Show in conversation')}
                </Button>
              )}
              {path && (
                <Button size="sm" variant="ghost" onClick={act(() => void navigator.clipboard.writeText(path))}>
                  {t('Copy path')}
                </Button>
              )}
              {onRemove && (
                <Button size="sm" variant="ghost" onClick={act(onRemove)}>
                  {t('Remove')}
                </Button>
              )}
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}

/**
 * What a key does to the draft when it meets a chip, which is one unit: Backspace and Delete take it whole, an arrow
 * steps over it, and typing next to it stays apart from it. A selection that covers part of a chip covers all of it.
 * Null when the key edits ordinary text, which the browser does itself.
 */
export function chipKeyEdit(
  text: string,
  selection: { start: number; end: number },
  key: { key: string; shiftKey: boolean; altKey: boolean },
): { kind: 'caret'; caret: number } | { kind: 'text'; value: string; caret: number; typing: boolean } | null {
  if (key.key === 'Backspace' || key.key === 'Delete') {
    const next = deleteDraftAtom(text, selection.start, key.key, selection.end)
    return next && { kind: 'text', ...next, typing: false }
  }
  const chips = composerDraft(text).chips
  if (key.key === 'ArrowLeft' || key.key === 'ArrowRight') {
    if (key.shiftKey || key.altKey || selection.start !== selection.end) return null
    const caret = atomStep(chips, selection.start, key.key === 'ArrowLeft' ? 'left' : 'right')
    return caret === null ? null : { kind: 'caret', caret }
  }
  if ([...key.key].length !== 1) return null
  const range =
    selection.start === selection.end
      ? selection
      : (atomDeletion(text, chips, selection.start, selection.end, 'Delete', true) ?? selection)
  const rest = text.slice(0, range.start) + text.slice(range.end)
  const typed = atomTyping(rest, composerDraft(rest).chips, range.start, key.key)
  if (!typed && range === selection) return null
  const written = typed ?? { text: key.key, caret: range.start + key.key.length }
  return {
    kind: 'text',
    value: rest.slice(0, range.start) + written.text + rest.slice(range.start),
    caret: written.caret,
    // Typing beside a chip undoes with the words typed before it; typing over one is a step of its own.
    typing: range === selection,
  }
}

/** Formatting shortcuts while writing. They wrap the text in Markdown, so the draft stays plain characters. */
const WRAP: Record<string, string> = { b: '**', i: '*', e: '`' }

type Props = Omit<HTMLAttributes<HTMLDivElement>, 'onChange'> & {
  value: string
  onChange: (value: string, caret: number) => void
  placeholder: string
  autoFocus?: boolean
  /** The draft is frozen, e.g. while a dictation take is running, so the insertion point cannot move under it. */
  readOnly?: boolean
  /** Opens a referenced file or folder from its chip. */
  onOpenFile?: (target: string) => void
  /** Finds a quote's source in the conversation, from its chip. */
  onFindQuote?: (text: string) => void
  /** Whether a thread chip's thread is a project, which shows a project's mark. */
  isProject?: (taskId: string) => boolean
  /** The skills a skill chip can name, read when its popover opens. */
  skills?: () => Promise<SkillInfo[]>
  /** What a pasted text is written as instead, such as a bare thread link as its chip. Null keeps it as it is. */
  pastedAs?: (text: string) => string | null
}
export const ComposerInput = forwardRef<ComposerInputHandle, Props>(function ComposerInput(
  {
    value,
    onChange,
    placeholder,
    autoFocus,
    readOnly,
    onOpenFile,
    onFindQuote,
    skills,
    isProject,
    onKeyDown,
    onPaste,
    pastedAs,
    ...props
  },
  forwarded,
) {
  const root = useRef<HTMLDivElement>(null),
    composing = useRef(false),
    pendingCaret = useRef<number | null>(null),
    pendingSelectionEnd = useRef<number | null>(null),
    mounted = useRef(false)
  const current = useRef(value)
  current.current = value
  const [portals, setPortals] = useState<{ node: HTMLElement; chip: DraftChip }[]>([])
  const history = useRef<{
    past: { value: string; caret: number }[]
    future: { value: string; caret: number }[]
    lastAt: number
  }>({ past: [], future: [], lastAt: 0 })
  const lastRendered = useRef(value),
    internalChange = useRef(false)
  const commit = (next: string, caret: number, group = false) => {
    const now = Date.now()
    if (!group || now - history.current.lastAt > 600 || !history.current.past.length)
      history.current.past.push({
        value: current.current,
        caret: root.current ? offsets(root.current).start : current.current.length,
      })
    history.current.past = history.current.past.slice(-100)
    history.current.future = []
    history.current.lastAt = now
    pendingCaret.current = caret
    internalChange.current = true
    onChange(next, caret)
  }
  useImperativeHandle(forwarded, () => ({
    focus: () => root.current?.focus(),
    setSelectionRange: (start, end) => {
      if (root.current) selectComposerInput(root.current, start, end)
    },
    setRangeText: (text, start, end) => {
      const next = current.current.slice(0, start) + text + current.current.slice(end)
      commit(next, start + text.length)
    },
    get selectionStart() {
      return root.current ? offsets(root.current).start : current.current.length
    },
    get selectionEnd() {
      return root.current ? offsets(root.current).end : current.current.length
    },
    get value() {
      return root.current ? composerInputText(root.current) : current.current
    },
  }))
  useLayoutEffect(() => {
    const element = root.current
    if (!element || composing.current) return
    const focused = document.activeElement === element
    // Text that arrives from outside into an empty box (a restored draft, a quote) leaves the caret after it.
    const filled = !internalChange.current && !lastRendered.current && !!value
    const caret = pendingCaret.current ?? (focused && !filled ? offsets(element).start : value.length)
    if (lastRendered.current !== value && !internalChange.current) {
      if (!value) {
        history.current.past = []
        history.current.future = []
      } else history.current.past.push({ value: lastRendered.current, caret })
    }
    internalChange.current = false
    lastRendered.current = value
    pendingCaret.current = null
    const selectionEnd = pendingSelectionEnd.current ?? caret
    pendingSelectionEnd.current = null
    const nodes: Node[] = [],
      chips: { node: HTMLElement; chip: DraftChip }[] = []
    for (const segment of composerDraft(value).segments) {
      if (segment.kind === 'text') {
        for (const run of markdownRuns(segment.source)) {
          if (!run.marks.length) {
            nodes.push(document.createTextNode(run.text))
            continue
          }
          const node = document.createElement('span')
          node.dataset.md = run.marks.join(' ')
          node.textContent = run.text
          nodes.push(node)
        }
      } else {
        const node = document.createElement('span')
        node.contentEditable = 'false'
        node.dataset.source = segment.source
        node.className = 'composer-inline-atom'
        nodes.push(node)
        chips.push({ node, chip: segment })
      }
    }
    nodes.push(document.createTextNode(''))
    // A final line break has no line of its own until something follows it, so the caret after it would sit back at the
    // end of the line before and the next keys land there. A break that reads as no text gives that line its box.
    if (value.endsWith('\n')) {
      const line = document.createElement('br')
      line.dataset.source = ''
      nodes.push(line)
    }
    element.replaceChildren(...nodes)
    setPortals(chips)
    // Autofocus also covers a box that mounts with a draft already in it.
    if (focused || (autoFocus && (!value || !mounted.current))) {
      element.focus()
      selectComposerInput(element, Math.min(caret, value.length), Math.min(selectionEnd, value.length))
      revealCaret(element, Math.min(selectionEnd, value.length), value.length)
    }
    mounted.current = true
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [value] by design; the values it reads beyond these are current as of that run
  }, [value])
  // What the box shows now. The draft a render last received can trail the keys just typed, and editing that would
  // drop them or put a new line in the wrong place, so edits start from the text on screen.
  const live = () => (root.current && !composing.current ? composerInputText(root.current) : current.current)
  const insert = (text: string) => {
    const base = live()
    const position = root.current ? offsets(root.current) : { start: base.length, end: base.length }
    commit(base.slice(0, position.start) + text + base.slice(position.end), position.start + text.length)
  }
  return (
    <>
      <div
        className="scroll-fade-y"
        {...props}
        ref={root}
        data-composer-input=""
        data-draft={value}
        data-empty={!value || undefined}
        data-placeholder={placeholder}
        contentEditable={!readOnly}
        role="textbox"
        aria-multiline="true"
        aria-readonly={readOnly || undefined}
        aria-label={placeholder}
        suppressContentEditableWarning
        onInput={() => {
          if (!composing.current && root.current)
            commit(composerInputText(root.current), offsets(root.current).start, true)
        }}
        onPointerDown={() => {
          // The press may end outside the box, and the selection settles only after it.
          const settle = () => requestAnimationFrame(() => root.current && revealPressed(root.current))
          window.addEventListener('pointerup', settle, { once: true })
        }}
        onCompositionStart={() => {
          composing.current = true
        }}
        onCompositionEnd={() => {
          composing.current = false
          if (root.current) commit(composerInputText(root.current), offsets(root.current).start)
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event)
          if (event.defaultPrevented || event.nativeEvent.isComposing) return
          const text = live()
          const position = root.current ? offsets(root.current) : { start: text.length, end: text.length }
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
            event.preventDefault()
            const stack = event.shiftKey ? history.current.future : history.current.past,
              target = stack.pop()
            if (target) {
              ;(event.shiftKey ? history.current.past : history.current.future).push({
                value: text,
                caret: position.start,
              })
              pendingCaret.current = target.caret
              internalChange.current = true
              onChange(target.value, target.caret)
            }
            return
          }
          const marker =
            (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && WRAP[event.key.toLowerCase()]
          if (marker) {
            event.preventDefault()
            const next = toggleMarkdownWrap(text, position.start, position.end, marker)
            pendingSelectionEnd.current = next.end
            commit(next.value, next.start)
            return
          }
          if (event.key === 'Enter') {
            event.preventDefault()
            insert('\n')
            return
          }
          if (readOnly || event.metaKey || event.ctrlKey) return
          const edit = chipKeyEdit(text, position, event)
          if (!edit) return
          event.preventDefault()
          if (edit.kind === 'caret') {
            if (root.current) selectComposerInput(root.current, edit.caret)
          } else commit(edit.value, edit.caret, edit.typing)
        }}
        onPaste={(event) => {
          onPaste?.(event)
          if (!event.defaultPrevented) {
            event.preventDefault()
            const text = event.clipboardData.getData('text/plain')
            insert(pastedAs?.(text) ?? text)
          }
        }}
        onCopy={(event) => {
          if (root.current) {
            const position = offsets(root.current)
            event.preventDefault()
            event.clipboardData.setData('text/plain', live().slice(position.start, position.end))
          }
        }}
        onCut={(event) => {
          if (root.current) {
            const position = offsets(root.current)
            event.preventDefault()
            const text = live()
            const range =
              (position.start < position.end &&
                atomDeletion(text, composerDraft(text).chips, position.start, position.end, 'Delete')) ||
              position
            event.clipboardData.setData('text/plain', text.slice(range.start, range.end))
            commit(text.slice(0, range.start) + text.slice(range.end), range.start)
          }
        }}
      />
      {portals.map(({ node, chip }) =>
        createPortal(
          <InlineChip
            chip={chip}
            onOpen={onOpenFile}
            project={chip.kind === 'thread' && !!chip.target && !!isProject?.(chip.target)}
            onFind={onFindQuote}
            skills={chip.kind === 'skill' ? skills : undefined}
            onRemove={
              readOnly
                ? undefined
                : () => {
                    const next = deleteDraftAtom(current.current, chip.start, 'Delete', chip.end)
                    if (next && current.current.slice(chip.start, chip.end) === chip.source)
                      commit(next.value, next.caret)
                  }
            }
          />,
          node,
          `${chip.start}:${chip.kind}`,
        ),
      )}
    </>
  )
})

/**
 * A skill a chip names: what it does and where its SKILL.md lives, with a way to open that file or the skill's folder in
 * the thread's files. Outside a thread, where nothing opens, the path can be copied instead.
 */
function SkillDetail({
  skill,
  onOpen,
  onRemove,
}: {
  skill: SkillInfo
  onOpen?: (target: string) => void
  onRemove?: () => void
}) {
  const folder = skill.path.replace(/[\\/][^\\/]*$/, '')
  return (
    <>
      <div className="flex min-w-0 items-center gap-1.5 text-control font-semibold">
        <WandSparkles size={14} className="flex-none text-brand" aria-hidden="true" />
        <span className="truncate">{skill.name}</span>
      </div>
      {skill.description && (
        <p className="m-0 max-h-32 overflow-y-auto text-caption leading-relaxed text-muted-foreground">
          {skill.description}
        </p>
      )}
      <p className="m-0 truncate font-mono text-caption text-muted-foreground" title={skill.path}>
        {skill.path}
      </p>
      <div className="flex flex-wrap items-center gap-1">
        {onOpen ? (
          <>
            <Button size="sm" variant="secondary" onClick={() => onOpen(skill.path)}>
              {t('Open')}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => onOpen(`${folder}/`)}>
              {t('Show in Files')}
            </Button>
          </>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => void navigator.clipboard.writeText(skill.path)}>
            {t('Copy path')}
          </Button>
        )}
        {onRemove && (
          <Button size="sm" variant="ghost" className="ml-auto" onClick={onRemove}>
            {t('Remove')}
          </Button>
        )}
      </div>
    </>
  )
}
