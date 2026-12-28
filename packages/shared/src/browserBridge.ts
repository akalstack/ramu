import type { OutlineNode } from './screenOutline'
import type { BrowserTabInfo } from './types/browser'
export const MAX_BROWSER_UPLOAD_BYTES = 8 * 1024 * 1024
export const BROWSER_UPLOAD_CHUNK_BYTES = 64 * 1024
export interface BrowserDownloadInfo {
  id: string
  tabId: string
  name: string
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted'
  received: number
  total: number
}
/** Private authenticated human input. Never exposed as an agent tool. Positions are normalized to the captured viewport. */
/**
 * The layout a picture of the page shows: the page's size in its own pixels, and a number that changes every time the
 * page is laid out again. A viewer sends it back with a tap, so the tap is placed on the page the person saw.
 */
export interface BrowserLayout {
  layout: number
  width: number
  height: number
}

export type BrowserHumanInput =
  | {
      kind: 'click'
      x: number
      y: number
      button: BrowserMouseButton
      clickCount: 1 | 2
      on?: BrowserLayout
      /** A finger's tap: the page gets touch input, which allows for a small target and leaves no pointer behind. */
      touch?: true
      /** Lays the page out at this size first, when it is not yet, and then taps what was under the finger. */
      fit?: { width: number; height: number }
    }
  /** `at` is where the pointer is, normalized like a click, so the page under the finger scrolls; absent, the page's centre. */
  | { kind: 'scroll'; x: number; y: number; at?: { x: number; y: number }; on?: BrowserLayout; touch?: true }
  /** Press at one point and release at another, for sliders, maps and selecting text. Only for a tab with `canDrag`. */
  | { kind: 'drag'; x: number; y: number; toX: number; toY: number; on?: BrowserLayout }
  | { kind: 'text'; text: string }
  | { kind: 'key'; key: string; modifiers?: BrowserInputModifier[] }

/** A named key, a single printable character, or F1–F12. */
export type BrowserKey = string
export type BrowserModifier = 'Alt' | 'Control' | 'Meta' | 'Shift'
/** `Primary` is the shortcut key of the computer running the page: Command on macOS, Control elsewhere. */
export type BrowserInputModifier = BrowserModifier | 'Primary'
/** Keys a viewer may press as a person's input; a letter only as part of a shortcut, since text arrives as text. */
export const BROWSER_INPUT_KEY =
  /^(Enter|Escape|Tab|Arrow(Up|Down|Left|Right)|Backspace|Delete|Home|End|PageUp|PageDown|[a-z])$/
export type BrowserMouseButton = 'left' | 'right' | 'middle'

export type BrowserShortcut = { id: string; label: string; input: Extract<BrowserHumanInput, { kind: 'key' }> }

/**
 * The same keys and editing shortcuts the computer viewers offer, for a website. Paste is left out: the viewer pastes
 * its own clipboard as text, while a pressed shortcut would paste the host's.
 */
export function browserShortcuts(): { keys: BrowserShortcut[]; shortcuts: BrowserShortcut[] } {
  const key = (id: string, label: string, name: string, modifiers?: BrowserInputModifier[]): BrowserShortcut => ({
    id,
    label,
    input: { kind: 'key', key: name, ...(modifiers ? { modifiers } : {}) },
  })
  return {
    keys: [
      key('escape', 'Esc', 'Escape'),
      key('tab', 'Tab', 'Tab'),
      key('enter', 'Enter', 'Enter'),
      key('backspace', 'Backspace', 'Backspace'),
      key('delete', 'Delete', 'Delete'),
      key('up', '↑', 'ArrowUp'),
      key('down', '↓', 'ArrowDown'),
      key('left', '←', 'ArrowLeft'),
      key('right', '→', 'ArrowRight'),
      key('home', 'Home', 'Home'),
      key('end', 'End', 'End'),
      key('pageUp', 'Page up', 'PageUp'),
      key('pageDown', 'Page down', 'PageDown'),
    ],
    shortcuts: [
      key('copy', 'Copy', 'c', ['Primary']),
      key('cut', 'Cut', 'x', ['Primary']),
      key('undo', 'Undo', 'z', ['Primary']),
      key('redo', 'Redo', 'z', ['Primary', 'Shift']),
      key('selectAll', 'Select all', 'a', ['Primary']),
    ],
  }
}
export type BrowserPageAction =
  | { kind: 'upload'; snapshot: number; ref: number; name: string; data: string }
  | { kind: 'click'; snapshot: number; ref: number; button?: BrowserMouseButton; clickCount?: 1 | 2 | 3 }
  /** A point on the run's latest screenshot, for what has no element ref, such as a canvas or a map. */
  | {
      kind: 'click'
      x: number
      y: number
      snapshot?: undefined
      ref?: undefined
      button?: BrowserMouseButton
      clickCount?: 1 | 2 | 3
    }
  | { kind: 'hover'; snapshot: number; ref: number }
  | { kind: 'drag'; snapshot: number; ref: number; toRef: number }
  | { kind: 'type'; snapshot: number; ref: number; text: string; submit: boolean; clear?: boolean }
  | { kind: 'select'; snapshot: number; ref: number; labels: string[] }
  | { kind: 'press'; snapshot?: number; ref?: number; key: BrowserKey; shift: boolean; modifiers?: BrowserModifier[] }
  | { kind: 'scroll'; snapshot?: number; ref?: number; x: number; y: number }
export interface BrowserScreenshot {
  mimeType: 'image/jpeg'
  data: string
  width: number
  height: number
  /** The page layout this shows. Absent from a host that does not say. */
  page?: BrowserLayout
}
/** Latest compositor frame. Cursors belong to one tab; slow viewers skip superseded frames. */
export interface BrowserLiveFrame extends BrowserScreenshot {
  sequence: number
}
export interface BrowserDialog {
  id: string
  type: 'alert' | 'confirm' | 'prompt' | 'beforeunload'
  message: string
}
export interface BrowserDiagnostics {
  console: { level: string; message: string }[]
  network: { method: string; origin: string; status?: number; error?: string }[]
  truncated: boolean
}

/** A paired device's own view of a desktop browser tab, answered by the same runtime that serves the agent. */
/**
 * What the page's focused element accepts, so a phone can raise the matching keyboard. Kinds only; never the field's
 * value, name or contents.
 */
export interface BrowserFieldFocus {
  editable: boolean
  kind?: 'text' | 'password' | 'email' | 'number' | 'tel' | 'url' | 'search' | 'multiline'
  /** Where the field is on the page, as fractions of what the picture shows. */
  box?: { x: number; y: number; width: number; height: number }
}
/** Page zoom steps a viewer offers, as in a desktop browser. */
export const BROWSER_ZOOM_LEVELS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const
/**
 * One display change the controlling person makes to a tab. Zoom and appearance stay with the tab; a hard reload and
 * clearing the cache happen once. Cookies and sign-ins are never cleared here.
 */
export interface BrowserTabAdjust {
  hardReload?: true
  zoom?: number
  colorScheme?: 'system' | 'light' | 'dark'
  clearCache?: true
}
export type BrowserViewerOperation =
  | { op: 'adjust'; tabId: string; change: BrowserTabAdjust }
  | { op: 'list' }
  | { op: 'focus'; tabId: string }
  | { op: 'probe'; tabId: string; point: { x: number; y: number; on?: BrowserLayout } }
  | { op: 'fit'; tabId: string; size: { width: number; height: number } | null }
  | { op: 'dialog'; tabId: string }
  | { op: 'frame'; tabId: string }
  | { op: 'nextFrame'; tabId: string; after: number }
  | { op: 'read'; tabId: string }
  | { op: 'take'; tabId: string }
  | { op: 'release'; tabId: string; runId?: string }
  | { op: 'input'; tabId: string; generation: number; input: BrowserHumanInput }
  | { op: 'navigate'; tabId: string; url: string }
  | { op: 'history'; tabId: string; direction: 'back' | 'forward' | 'reload' }
  | { op: 'close'; tabId: string }
  | { op: 'open'; url: string; profileId?: string }
  | { op: 'answerDialog'; tabId: string; dialogId: string; accept: boolean; text?: string }
  | { op: 'disconnect' }

/** A recording's next frame, and the control it was taken under: a new generation means control changed hands. */
export interface BrowserRecordFrame {
  frame: BrowserLiveFrame | null
  generation: number
}

/** A page an agent asked the person to act in (`request_action`), theirs until they answer. */
export interface BrowserAsk {
  /** The request, so one told again is not taken for a new one. */
  id: string
  threadId: string
  runId: string
  /** Absent when it means the pages of that run. */
  tabId?: string
}

/** Private local-desktop broker messages. The execution server supplies thread/run identity. */
export type BrowserBridgeCommand =
  | { kind: 'viewer'; device: string; operation: BrowserViewerOperation }
  | { kind: 'download-prepare'; tabId: string }
  | { kind: 'downloads'; tabId: string }
  | { kind: 'download-read'; tabId: string; downloadId: string; offset: number }
  | { kind: 'download-cancel'; tabId: string; downloadId: string }
  | { kind: 'upload-begin'; tabId: string; name: string; size: number }
  | { kind: 'upload-chunk'; tabId: string; uploadId: string; offset: number; data: string }
  | { kind: 'upload-cancel'; tabId: string; uploadId: string }
  | { kind: 'upload'; tabId: string; uploadId: string; snapshot: number; ref: number }
  | { kind: 'list' }
  | { kind: 'profiles' }
  | { kind: 'open'; url: string; profileId?: string; presentation?: 'background' | 'foreground' }
  | { kind: 'present'; tabId: string }
  /**
   * `outline` reads the page as an outline; an app from before it answers with the text and elements it knows. `keep`
   * is the snapshot whose refs stay: it is what an action changed, not a new read.
   */
  | { kind: 'snapshot'; tabId: string; outline?: true; keep?: number }
  | { kind: 'navigate'; tabId: string; url: string }
  | (Exclude<BrowserPageAction, { kind: 'upload' }> & { tabId: string })
  | { kind: 'screenshot'; tabId: string }
  /** Asks the person to pick an element and waits up to `waitMs`; ask again while the answer is `waiting`. */
  | { kind: 'pick'; tabId: string; prompt: string; waitMs: number }
  | { kind: 'pick-cancel'; tabId: string }
  | { kind: 'record-frame'; tabId: string; after: number }
  | { kind: 'diagnostics'; tabId: string }
  | { kind: 'dialog'; tabId: string }
  | { kind: 'handle-dialog'; tabId: string; dialogId: string; accept: boolean; promptText?: string }
  | { kind: 'wait'; tabId: string; text?: string; urlIncludes?: string; timeoutMs: number; outline?: true }
  | { kind: 'back' | 'forward' | 'reload'; tabId: string }
  | { kind: 'appearance'; tabId: string; colorScheme: NonNullable<BrowserTabAdjust['colorScheme']> }
  | { kind: 'resize'; tabId: string; viewport: import('./types/browser').BrowserViewport | null }
  | { kind: 'close'; tabId: string }
  /** The run waits for the person, so the pages it was using are free for them at once. */
  | { kind: 'rest' }
  /** Every page the person was asked to act in; `done` is one they just finished, which goes back to its run. */
  | { kind: 'asked'; asks: BrowserAsk[]; done?: BrowserAsk }
  | { kind: 'end' }

export interface BrowserBridgeRequest {
  requestId: string
  clientId: string
  threadId: string
  runId: string
  expiresAt: number
  command: BrowserBridgeCommand
}

export interface BrowserPageSnapshot {
  url: string
  title: string
  text: string
  elements: {
    ref: number
    tag: string
    role: string
    name: string
    type?: string
    href?: string
    disabled?: true
    checked?: boolean
    selected?: true
    expanded?: boolean
    pressed?: boolean
    placeholder?: string
    options?: { label: string; disabled: boolean }[]
  }[]
  /** The page as an outline, when it was asked for: then `text` and `elements` are empty. */
  nodes?: OutlineNode[]
  /** Its refs are the ones of the read before, with new ones for what is new. */
  kept?: true
  scroll?: { x: number; y: number; maxX: number; maxY: number }
  truncated: boolean
  snapshot: number
  tab: BrowserTabInfo
}
