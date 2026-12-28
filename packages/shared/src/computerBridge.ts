import type { BrowserFieldFocus } from './browserBridge'
import type { OutlineNode } from './screenOutline'
// Contract between the execution server and the computer runtime owner's native broker. The server owns policy,
// grants and leases; the broker owns OS capture/input. Coordinates are pixels in the most recent observation.

export const MAX_COMPUTER_TEXT = 2000
/** A frame older than this while subscribed is shown as stale and no longer accepts remote input. */
export const COMPUTER_FRAME_STALE_MS = 5000

export type ComputerTargetKind = 'app' | 'display'
export interface ComputerTarget {
  id: string
  kind: ComputerTargetKind
  name: string
  /** One window of the app, chosen by the agent; without it, the app's front window. */
  window?: number
}

/** A window of an app, by the id the backend knows it by. */
export interface ComputerWindow {
  id: number
  title: string
  front?: true
  minimized?: true
}

/** What the person granted for exactly one runtime/target/session. Observation and input are separate. */
export interface ComputerGrant {
  target: ComputerTarget
  observe: boolean
  input: boolean
}

export type ComputerButton = 'left' | 'right' | 'middle'
export type ComputerModifier = 'Alt' | 'Control' | 'Meta' | 'Shift'
/** The size of the picture a person pointed at, so a screen that turned since is not measured by its old size. */
type Picture = { picture?: { width: number; height: number } }
export type ComputerAction =
  /** `ref` names an element from the latest observation, reached wherever it is now; x and y stand in for the rest. */
  | ({
      kind: 'click'
      x?: number
      y?: number
      button?: ComputerButton
      clickCount?: 1 | 2 | 3
      ref?: string
      longPressMs?: number
    } & Picture)
  | { kind: 'type'; text: string; ref?: string; clear?: boolean }
  | { kind: 'key'; key: string; modifiers?: ComputerModifier[] }
  | ({ kind: 'scroll'; x?: number; y?: number; dx: number; dy: number; ref?: string } & Picture)
  | ({
      kind: 'drag'
      fromX: number
      fromY: number
      toX: number
      toY: number
      /** Both ends were named by ref. */ named?: true
    } & Picture)
  /** One of the other things an element can do, by the name the outline gave it. */
  | { kind: 'action'; ref: string; name: string }
  /** Selects words in an element, or puts the cursor before or after them. `prefix` and `suffix` tell repeats apart. */
  | { kind: 'select'; ref: string; text: string; prefix?: string; suffix?: string; cursor?: 'before' | 'after' }
  /** The person's pointer moving over the viewer, so the computer's pointer follows it. Clicks still carry a point. */
  | { kind: 'move'; x: number; y: number }

/** The action with the size of the picture it was made on, for one that points at it. */
export function onPicture(action: ComputerAction, shown: { width: number; height: number }): ComputerAction {
  return action.kind === 'click' || action.kind === 'scroll' || action.kind === 'drag'
    ? { ...action, picture: { width: shown.width, height: shown.height } }
    : action
}

export interface ComputerCapture {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp'
  /** Base64 image data. Never stored in transcript events. */
  data: string
  width: number
  height: number
  scale: number
  /**
   * What an app or a test device says is on the screen, each control with the ref that names it. For an agent only;
   * viewers never receive it.
   */
  outline?: OutlineNode[]
  /** The app has more elements than one read returns. */
  outlineCut?: true
  /** The outline names too few controls to work from without the picture. */
  tellsLittle?: true
  /** Words selected in the app. For an agent only. */
  selected?: string
  /** The chosen window this shows; absent for the front window, also when the chosen one has closed. */
  window?: number
  /** The app's windows, when it has more than one to choose from. For an agent only. */
  windows?: ComputerWindow[]
}

export interface ComputerFrameMeta {
  targetId: string
  sequence: number
  capturedAt: number
  width: number
  height: number
  scale: number
  generation: number
}

export type ComputerRuntimeStatus =
  | { available: true; computer: { id: string; name: string } }
  | {
      available: false
      reason: 'not-installed' | 'permission-denied' | 'locked' | 'offline' | 'headless' | 'unsupported'
      detail?: string
    }

export interface ComputerSearch {
  nodes: OutlineNode[]
  /** It stopped before the end, so there may be more. */
  cut?: true
}

export interface ComputerPerformOptions {
  byPerson?: boolean
  /** Told where an action that named an element landed, in the picture's pixels, when the runtime reports it. */
  landed?: (at: { x: number; y: number }) => void
  /** The outline an action's `ref` was read from, to find that element again among what the app shows now. */
  seen?: OutlineNode[]
}

/** The native side. The server never imports a platform runtime directly; a fake implements this in tests. */
export interface ComputerBackend {
  status(): ComputerRuntimeStatus
  /**
   * `forViewer`: the picture is for a person watching, so a backend may leave out what only an agent reads (an app's
   * full accessibility tree) to send it sooner.
   */
  capture(target: ComputerTarget, options?: { forViewer?: boolean }): Promise<ComputerCapture>
  /**
   * Resolves with the target as it looks after the action when the backend got that picture along with it. `byPerson`:
   * the person in control sent it, so it may reach the lock screen (to unlock); an agent's input never does.
   */
  perform(
    target: ComputerTarget,
    action: ComputerAction,
    options?: ComputerPerformOptions,
  ): Promise<ComputerCapture | void>
  /**
   * Looks for words in all of an app, also in what its outline had no room for. The refs of what it finds go to
   * `perform` like any other. Null when this runtime cannot.
   */
  search?(target: ComputerTarget, words: string): Promise<ComputerSearch | null>
  /** Release held keys and buttons after cancellation, an ownership change or connection loss. */
  releaseInput(target: ComputerTarget): void
  /**
   * Whether the person is using this computer's real mouse or keyboard right now, ignoring input Ramu injected. A
   * backend without it cannot pause the agent by itself, so the person has to take control explicitly.
   */
  localInputActive?(target: ComputerTarget): Promise<boolean>
  /** The kind of text field focused on the computer, so a phone raises its keyboard after a tap; never the value. */
  focusedField?(target: ComputerTarget): Promise<BrowserFieldFocus>
  /**
   * The picture people act on has this many pixels per screen point. Live video says so when it starts, since without
   * snapshots the backend would otherwise map a point in the video to the wrong place on the screen.
   */
  useScale?(scale: number): void
  /** Whether the computer's screen is locked, for the backends that can tell. Screen video cannot see past the lock. */
  locked?(): Promise<boolean>
  /**
   * Whether this user's session is off the physical screen: the login window or another user is shown there. Nothing
   * this session posts reaches that screen, and its video shows the session's own hidden desktop instead.
   */
  awayFromScreen?(): Promise<boolean>
  /** How often a watched target is worth capturing, in milliseconds. Cheap streaming backends return less than the default. */
  frameInterval?(target: ComputerTarget): number
  /** Prepares slow one-time setup (for example building a native helper) before the first capture needs it. */
  warm?(): void
}

/** A backend refused before doing anything (for example the screen is locked), so the action certainly did not run. */
export class ComputerNotRun extends Error {}
