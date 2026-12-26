import { ChevronsDownUp, Columns2, Rows2, WholeWord } from '@/icons'
import { useEffect, useState } from 'react'
import type { editor } from 'monaco-editor'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { SEGMENT_ITEM_CLASS } from '@/components/choice-group'
import { ICON_BUTTON_CLASS } from '../changes/styles'
import { deviceStorage } from '../deviceStorage'

const KEY = 'ramu.review-layout'
const EVENT = 'ramu:diff-layout'

const savedSplit = () => {
  try {
    return deviceStorage.getItem(KEY) !== 'inline'
  } catch {
    return true
  }
}

/** Split or inline diffs: one saved choice shared by run reviews and Source Control file diffs, kept in sync live. */
export function useDiffLayout() {
  const [split, setSplit] = useState(savedSplit)
  useEffect(() => {
    const sync = () => setSplit(savedSplit())
    window.addEventListener(EVENT, sync)
    // Another host's window changed it.
    const off = deviceStorage.subscribe((key) => key === KEY && sync())
    return () => {
      window.removeEventListener(EVENT, sync)
      off()
    }
  }, [])
  const change = (next: boolean) => {
    try {
      deviceStorage.setItem(KEY, next ? 'split' : 'inline')
    } catch {}
    setSplit(next)
    window.dispatchEvent(new Event(EVENT))
  }
  return [split, change] as const
}

/**
 * The Inline / Split segmented control. `narrow` keeps the saved choice but shows inline, with Split unavailable.
 * `labelled` names each choice beside its icon, where the toolbar has room for it.
 */
export function DiffLayoutToggle({
  split,
  narrow = false,
  labelled = false,
  label,
  onChange,
}: {
  split: boolean
  narrow?: boolean
  labelled?: boolean
  label?: string
  onChange: (split: boolean) => void
}) {
  useLanguage()
  const item = labelled ? `${SEGMENT_ITEM_CLASS} text-caption` : ICON_BUTTON_CLASS
  return (
    <div
      className={`review-layout-toggle inline-flex flex-none gap-0.5 p-0.5 rounded-(--radius-s) ${labelled ? 'bg-hover' : 'bg-fill'}`}
      role="group"
      aria-label={label ?? t('Diff layout')}
    >
      <Button
        variant="ghost"
        size={labelled ? 'xs' : 'icon-xs'}
        className={item}
        aria-pressed={!split}
        aria-label={t('Inline')}
        title={t('Inline')}
        onClick={() => onChange(false)}
      >
        <Rows2 size={14} />
        {labelled && <span aria-hidden>{t('Inline')}</span>}
      </Button>
      <Button
        variant="ghost"
        size={labelled ? 'xs' : 'icon-xs'}
        className={item}
        aria-pressed={split}
        disabled={narrow}
        aria-label={t('Split')}
        title={narrow ? t('Split needs a wider pane') : t('Split')}
        onClick={() => onChange(true)}
      >
        <Columns2 size={14} />
        {labelled && <span aria-hidden>{t('Split')}</span>}
      </Button>
    </div>
  )
}

const OPTIONS_KEY = 'ramu.diff-options'
const OPTIONS_EVENT = 'ramu:diff-options'

/** How every file diff reads, saved on this device: whitespace-only changes shown or not, unchanged lines folded. */
export interface DiffOptions {
  /** Changes that only add or remove leading or trailing spaces read as unchanged, as Monaco shows them by default. */
  hideWhitespace: boolean
  /** Long runs of unchanged lines fold away, leaving a few around each change, until unfolded. */
  collapseUnchanged: boolean
  /** Long lines wrap instead of scrolling sideways. */
  wordWrap: boolean
}

export const DEFAULT_DIFF_OPTIONS: DiffOptions = { hideWhitespace: true, collapseUnchanged: true, wordWrap: false }

/** The saved options, with anything missing or unreadable at its default. */
export function readDiffOptions(raw: string | null): DiffOptions {
  try {
    const saved = JSON.parse(raw ?? '{}') as Partial<Record<keyof DiffOptions, unknown>>
    return {
      hideWhitespace:
        typeof saved.hideWhitespace === 'boolean' ? saved.hideWhitespace : DEFAULT_DIFF_OPTIONS.hideWhitespace,
      collapseUnchanged:
        typeof saved.collapseUnchanged === 'boolean' ? saved.collapseUnchanged : DEFAULT_DIFF_OPTIONS.collapseUnchanged,
      wordWrap: typeof saved.wordWrap === 'boolean' ? saved.wordWrap : DEFAULT_DIFF_OPTIONS.wordWrap,
    }
  } catch {
    return DEFAULT_DIFF_OPTIONS
  }
}

/** The diff editor's settings for the options. */
export function diffEditorOptions(options: DiffOptions) {
  return {
    ignoreTrimWhitespace: options.hideWhitespace,
    hideUnchangedRegions: {
      enabled: options.collapseUnchanged,
      contextLineCount: 4,
      minimumLineCount: 4,
      revealLineCount: 20,
    },
    diffWordWrap: options.wordWrap ? ('on' as const) : ('off' as const),
    wordWrap: options.wordWrap ? ('on' as const) : ('off' as const),
  }
}

/**
 * Makes Monaco work out its folded regions again. A diff whose text was filled in after it was attached keeps the
 * regions it found while folding was off (none), so turning folding on later changed nothing until it is given its
 * model again. The reader's place in the diff is kept.
 */
export function refreshUnchangedRegions(
  editor: Pick<editor.IStandaloneDiffEditor, 'getModel' | 'setModel' | 'saveViewState' | 'restoreViewState'>,
) {
  const model = editor.getModel()
  if (!model) return
  const state = editor.saveViewState()
  editor.setModel(null)
  editor.setModel(model)
  if (state) editor.restoreViewState(state)
}

const savedOptions = () => {
  try {
    return readDiffOptions(deviceStorage.getItem(OPTIONS_KEY))
  } catch {
    return DEFAULT_DIFF_OPTIONS
  }
}

/** The diff options shared by run reviews and Source Control file diffs, kept in sync live across windows. */
export function useDiffOptions() {
  const [options, setOptions] = useState(savedOptions)
  useEffect(() => {
    const sync = () => setOptions(savedOptions())
    window.addEventListener(OPTIONS_EVENT, sync)
    const off = deviceStorage.subscribe((key) => key === OPTIONS_KEY && sync())
    return () => {
      window.removeEventListener(OPTIONS_EVENT, sync)
      off()
    }
  }, [])
  const change = (next: DiffOptions) => {
    try {
      deviceStorage.setItem(OPTIONS_KEY, JSON.stringify(next))
    } catch {}
    setOptions(next)
    window.dispatchEvent(new Event(OPTIONS_EVENT))
  }
  return [options, change] as const
}

/** Two toggles beside the layout control: whitespace changes, and folding unchanged lines. */
export function DiffOptionToggles({
  options,
  onChange,
}: {
  options: DiffOptions
  onChange: (options: DiffOptions) => void
}) {
  useLanguage()
  const whitespace = options.hideWhitespace ? t('Show whitespace changes') : t('Hide whitespace changes')
  const unchanged = options.collapseUnchanged ? t('Show unchanged lines') : t('Collapse unchanged lines')
  return (
    <div className="inline-flex flex-none gap-0.5" role="group" aria-label={t('Diff options')}>
      <Button
        variant="ghost"
        size="icon-xs"
        className={ICON_BUTTON_CLASS}
        aria-pressed={options.hideWhitespace}
        aria-label={t('Hide whitespace changes')}
        title={whitespace}
        onClick={() => onChange({ ...options, hideWhitespace: !options.hideWhitespace })}
      >
        <WholeWord size={14} />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        className={ICON_BUTTON_CLASS}
        aria-pressed={options.collapseUnchanged}
        aria-label={t('Collapse unchanged lines')}
        title={unchanged}
        onClick={() => onChange({ ...options, collapseUnchanged: !options.collapseUnchanged })}
      >
        <ChevronsDownUp size={14} />
      </Button>
    </div>
  )
}
