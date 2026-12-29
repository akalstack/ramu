import { randomUUID } from 'node:crypto'
import {
  admitAgentAction,
  agentBack,
  agentQuiet,
  humanInputReady,
  controllerDisconnected,
  controllerLeft,
  controllerReturned,
  giveToAgent,
  handBack,
  initialLease,
  leaseLapse,
  observed,
  admitHumanInput,
  RECONNECT_MS,
  revokeAgent,
  settleAgentAction,
  takeControl,
  takenByUse,
  type Controller,
  type LeaseRefusal,
  type LeaseState,
} from '@ramu/shared/control/lease'
import type {
  BrowserPageAction,
  BrowserScreenshot,
  BrowserLiveFrame,
  BrowserRecordFrame,
  BrowserDiagnostics,
  BrowserDialog,
  BrowserFieldFocus,
  BrowserLayout,
  BrowserTabAdjust,
  BrowserPageSnapshot,
  BrowserHumanInput,
  BrowserAsk,
} from '@ramu/shared/browserBridge'
import { isReplacedLoad } from '@ramu/shared/browserViewerProblem'
import { BROWSER_INPUT_BUSY, BROWSER_INPUT_REFUSED } from '@ramu/shared/browserLiveViewer'
import type { BrowserTabInfo, BrowserViewport } from '@ramu/shared/types/browser'
import type { BrowserPickAnswer, BrowserPickResult, PickPoll, PickedElement } from '@ramu/shared/browserPick'
import { BrowserUploads } from './browserUploads'
import { BrowserDownloads, type GuestDownload } from './browserDownloads'
import { DoingHold, pressedName, type AgentDoing } from '@ramu/shared/control/doing'
import { agentPointer, PointerHold, type AgentPointer, type PointerAim } from '@ramu/shared/agentPointer'
import { TEMPORARY_PROFILE_ID, resolveProfile, validProfileId } from '@ramu/shared/browser'

// The integrated browser's tab manager. It owns tab identity, which profile each tab uses, navigation rules, limits and
// ownership; the actual web contents come from a factory, so this logic is testable without Electron and Electron
// stays at the edge. Tabs belong to (host, thread, run); user-opened tabs start with human control.

/** One guest page. Implemented over Electron web contents in main; faked in tests. */
export interface GuestPage {
  load(url: string): Promise<void>
  url(): string
  title(): string
  favicon?(): string | null
  back(): void | Promise<void>
  forward(): void | Promise<void>
  reload(): void | Promise<void>
  /** Whether the page itself is gone (closed, or crashed for good), so a reload needs a new one. */
  gone?(): boolean
  /** Reads the page for the agent: visible text and numbered interactive elements. Internal scripts only. */
  inspect(): Promise<PageSnapshot>
  /**
   * Reads the page as an outline, with its frames from other sites. With `keep`, elements keep their refs from the last
   * outline and new ones get the next; the answer's `kept` says whether it is still that page.
   */
  outline?(keep?: boolean): Promise<PageSnapshot>
  /** Reads the page for a viewer without overwriting or invalidating the agent's element references. */
  inspectReadOnly?(): Promise<PageSnapshot>
  /**
   * Lays the page out at a viewer's screen size while that viewer controls it; `null` restores the default viewport.
   * Absent where the page is also shown on a desktop, whose layout must not change under the person at the computer.
   */
  fit?(size: { width: number; height: number } | null): Promise<void>
  /** Lays the page out at a size the agent chose; `null` restores whatever layout the page had before. */
  emulate?(viewport: BrowserViewport | null): Promise<void>
  /** The kind of field that has focus, so the controlling phone can raise its keyboard. */
  focusedField?(): Promise<BrowserFieldFocus>
  /** The kind of field at a point of the picture, before it is pressed. Changes nothing on the page. */
  fieldAt?(point: { x: number; y: number; on?: BrowserLayout }): Promise<BrowserFieldFocus>
  /** Zoom, appearance, a hard reload or clearing the cache, as the controlling person asks. */
  adjust?(change: BrowserTabAdjust): Promise<void>
  /** Clicks or types into an element of the last inspection. `ok: false` says why the page refused. */
  act(
    action: PageAction,
    /** Told where on the page the action is, before the page receives it. */
    aimed?: (aim: PointerAim) => void,
  ): Promise<{
    ok: boolean
    reason?: string
    points?: { x: number; y: number }[]
    wheel?: { x: number; y: number; deltaX: number; deltaY: number }
    insertText?: string
    scroll?: BrowserPageSnapshot['scroll']
  }>
  /** Native input is blocked until the controlling human can safely drive the page. */
  /**
   * Whether a person may drive the page now, and whether that person is at this computer: a native page then also
   * takes its own mouse and keyboard, which must stay blocked while another of their devices has control.
   */
  setHumanInput(enabled: boolean, local?: boolean): void
  input?(input: BrowserHumanInput): Promise<void>
  nextFrame?(after: number): Promise<BrowserLiveFrame | null>
  screenshot?(): Promise<BrowserScreenshot>
  /** The element picker in the page: `start` shows it, `poll` reports a pick, `stop` removes it. */
  pick?(operation: 'start' | 'poll' | 'stop'): Promise<PickPoll>
  /** The component that rendered the element a pick marked, read in the page's own world. */
  component?(marker: string): Promise<PickedElement['component'] | undefined>
  /** A picture of this part of the viewport (CSS pixels), with a little room around it. */
  crop?(box: PickedElement['box']): Promise<BrowserScreenshot>
  diagnostics?(): BrowserDiagnostics
  dialog?(): BrowserDialog | null
  handleDialog?(id: string, accept: boolean, text?: string): Promise<void>
  /** Shows the agent's pointer above a native page, which no picture of the page contains; `null` takes it away. */
  point?(pointer: AgentPointer | null): void
  /** Places the page over this window rectangle (window coordinates); `hide` takes it off screen without closing it. */
  show(bounds: { x: number; y: number; width: number; height: number }): void
  hide(): void
  destroy(): void
}

export type PageSnapshot = Omit<BrowserPageSnapshot, 'tab' | 'snapshot'>

export type PageAction = BrowserPageAction

/** The names of what an agent can press, by ref. A read that goes on from the last one adds to its names. */
function pressedNames(page: PageSnapshot, before?: Map<number, string>): Map<number, string> {
  const names = new Map(before)
  for (const entry of page.nodes ?? page.elements) {
    const name = entry.ref === undefined ? undefined : pressedName(entry)
    if (name) names.set(entry.ref!, name)
  }
  return names
}

/** An action as the person watching is told it: never what is typed, which key, or which choice. */
function doingOf(action: PageAction, names?: Map<number, string>): AgentDoing | null {
  switch (action.kind) {
    case 'hover':
      return null
    case 'click': {
      const name = action.ref === undefined ? undefined : names?.get(action.ref)
      return { kind: 'press', ...(name ? { name } : {}) }
    }
    case 'press':
      return { kind: 'key' }
    default:
      return { kind: action.kind }
  }
}

export interface GuestHandlers {
  onDownload?(download: GuestDownload): boolean
  /** The page tried to navigate (link, redirect or script); return false to stop it. */
  onNavigate(url: string): boolean
  /** The page asked for a new window. */
  onOpenWindow(url: string): void
  onCrash(): void
  /**
   * The person at this computer pressed a key or a mouse button in the page. Their input reaches a tab nobody drives,
   * and the first press makes it theirs, so using the page needs no Take over step. `look` is scrolling or moving into
   * the page: it keeps a page they have, and takes none.
   */
  onHumanInput?(kind?: 'press' | 'look'): void
  /** The person at this computer clicked or typed on the page while it is not theirs to use, so the pane can say why. */
  onBlockedInput?(): void
  /**
   * The main document navigated or replaced its DOM; invalidates element references and refreshes the pane. `failed`
   * when the page would not load and the browser shows its own error instead.
   */
  onDocumentChanged?(failed?: boolean): void
  /** Metadata/UI updates (title, favicon, zoom) refresh the pane without invalidating element references. */
  onChanged?(): void
}

export interface GuestFactory {
  create(partition: string, handlers: GuestHandlers): GuestPage
  /** Drops an in-memory partition's data once its tabs are gone. */
  clearTemporary(partition: string): void | Promise<void>
}

export interface BrowserOwner {
  hostId: string
  threadId: string
  /** Absent for tabs the person opened without an agent run. */
  runId?: string
}

export type TabInfo = BrowserTabInfo

export const MAX_TABS_PER_THREAD = 8
export const MAX_TABS_TOTAL = 24
/** Loaded tabs allowed across threads while the host is low on memory; tabs set aside do not count. */
export const MAX_TABS_LOW_MEMORY = 12
/** A tab used or shown this recently is in use, so low memory never sets it aside. */
const IN_USE_MS = 60_000
/** An agent-owned tab nobody has used for this long is closed, so forgotten pages do not hold memory for ever. */
export const IDLE_TAB_MS = 30 * 60_000

/** Websites are http(s) only. App, file and other schemes never load in a guest, and credentials in URLs are refused. */
export function allowedGuestUrl(raw: string): URL | null {
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    if (url.username || url.password) return null
    return url
  } catch {
    return null
  }
}

export class BrowserError extends Error {
  constructor(
    readonly code:
      | 'bad-url'
      | 'too-many-tabs'
      | 'unknown-tab'
      | 'wrong-owner'
      | 'closed'
      | 'stale-snapshot'
      | 'busy'
      | 'crashed'
      | 'unavailable'
      | LeaseRefusal,
    message: string,
  ) {
    super(message)
  }
}

/**
 * How long a person must have left a tab alone before an agent that needs it takes it back by itself. Shorter would
 * pull a page from under someone reading it; longer would leave the agent waiting on a page nobody is using.
 */
export const HUMAN_IDLE_MS = 15_000

/** What an agent is told when it cannot act, and what to do about it. */
const REFUSALS: Partial<Record<LeaseRefusal, string>> = {
  'human-controlled': `The person is using this tab right now. It comes back to you by itself about ${HUMAN_IDLE_MS / 1000} seconds after they stop: do something else meanwhile, or try again then.`,
  paused: `The person was using this tab when their device lost its connection. It is kept for them for up to ${RECONNECT_MS / 1000} seconds: do something else meanwhile, or try again then.`,
  'agent-controlled': 'Another run is using this tab right now. Use another tab, or try again in a moment.',
  'needs-observation':
    'The page may have changed hands since you last looked. Take a new snapshot before acting on it.',
  'stale-generation': 'The page changed hands since you last looked. Take a new snapshot before acting on it.',
}

const refusedAgent = (refused: LeaseRefusal) =>
  new BrowserError(refused, REFUSALS[refused] ?? `The agent cannot act on this tab (${refused}).`)

/** How often a page the person cannot use right now says that it refused them. */
const BLOCKED_EVERY_MS = 1_000

/** The device id of the person at the computer running a native page (the desktop app's own window). */
export const LOCAL_DEVICE = 'local'

interface Tab {
  id: string
  owner: BrowserOwner
  profileId: string
  partition: string
  page: GuestPage
  /** Where this run's agent last acted on the page, for people watching it. */
  pointer: PointerHold
  /** What it does there, and the names of what the last read offered to press. */
  doing: DoingHold
  names?: Map<number, string>
  lease: LeaseState
  /** What time alone changes about the lease next, and the state it is counted for. */
  lapse?: { timer: ReturnType<typeof setTimeout>; of: string }
  /** The request to act in this page that waits for the person: it is theirs until they answer or hand it back. */
  asked?: string
  /** The person's device went away and did not come back: the page is free, and still theirs to return to. */
  leftByPerson?: boolean
  crashed: boolean
  /** How many pages it has loaded, for viewers to tell that a failed action is behind them. */
  loads: number
  /** Identifies the last inspection; element references from an older one are refused. */
  snapshot: number
  observing: boolean
  /** The agent's latest screenshot, which a click by coordinates is measured on. Any action spends it. */
  shot?: { width: number; height: number; snapshot: number; generation: number }
  replacing: boolean
  respondingDialog: boolean
  /** The controlling person's own input still running. It never makes the tab look busy to that person. */
  humanInput: Promise<unknown>
  humanPending: number
  /** When the person last used the tab (input, navigation, taking it); an agent waits this out before taking it back. */
  humanAt?: number
  /** When the person at this computer last clicked the page while it was not theirs to use. */
  blockedAt?: number
  /** The controlling device asked for its screen size; dropped as soon as that device stops controlling the tab. */
  fit?: { deviceId: string; width: number; height: number }
  zoom?: number
  colorScheme?: 'light' | 'dark'
  /** The agent's chosen layout size; dropped as soon as a person takes control, who gets the page as they left it. */
  viewport?: BrowserViewport
  /** When anyone last used or changed this tab; the idle sweep closes an unused agent-owned tab. */
  lastActive: number
  /** Shown in a pane on this computer; viewers elsewhere keep it in use by asking for its pictures. */
  shown?: boolean
  /** Set aside while the host was low on memory: its page is gone, its address kept until it is used again. */
  resting?: { url: string; title: string }
  /** The page coming back after it was set aside; agent and viewer calls wait for it. */
  waking?: Promise<void>
  /** A person is picking an element in the page. */
  picking?: { deviceId: string; cancelled: boolean }
  /** An agent run waits for the person to pick an element; the answer stays here until that run reads it. */
  pickRequest?: PickRequest
}

interface PickRequest {
  runId: string
  prompt: string
  answer?: BrowserPickAnswer
  wake: Set<() => void>
}

/** How long a new tab may take, a little over a load's own limit, which can tell that its page is already there. */
const OPEN_WAIT_MS = 20_000
/** A person who started picking and walked away stops picking after this long. */
const PICK_TIMEOUT_MS = 5 * 60_000
/** The longest one agent call waits for a pick before it asks again; the broker's own timeout is longer. */
const PICK_WAIT_MS = 20_000

/** What stands in for a page set aside to save memory: it answers with the kept address and does nothing else. */
function restingPage(url: string, title: string): GuestPage {
  const gone = () =>
    Promise.reject(new Error('That page was set aside to save memory. Use the tab again to reload it.'))
  return {
    load: async () => {},
    url: () => url,
    title: () => title,
    back: () => {},
    forward: () => {},
    reload: () => {},
    inspect: gone,
    act: gone,
    setHumanInput: () => {},
    show: () => {},
    hide: () => {},
    destroy: () => {},
  }
}

export class BrowserRuntime {
  private readonly uploads = new BrowserUploads()
  private readonly tabs = new Map<string, Tab>()
  private closed = false
  private readonly temporaryPartitions = new Map<string, string>()
  private cleanupWarning: string | undefined
  warning(): string | undefined {
    return this.cleanupWarning ?? this.downloads?.warning()
  }
  private readonly lockedProfiles = new Set<string>()
  private lowMemory = false
  /** The requests to act in a page already applied, so one told again does not take back a page handed to the agent. */
  private asks = new Map<string, BrowserAsk>()
  constructor(
    private readonly factory: GuestFactory,
    private readonly knownProfiles: () => readonly string[],
    private readonly changed: () => void = () => {},
    private readonly profileAvailable: (id: string) => boolean = () => true,
    private readonly downloads?: BrowserDownloads,
    private readonly now: () => number = Date.now,
  ) {}

  /** Persistent profiles share one partition; Temporary is private to one run (or thread when no run exists). */
  private partitionFor(owner: BrowserOwner, profileId: string): string {
    if (profileId !== TEMPORARY_PROFILE_ID) return `persist:ramu-browser:${profileId}`
    const key = JSON.stringify([owner.hostId, owner.threadId, owner.runId ?? 'user'])
    let partition = this.temporaryPartitions.get(key)
    if (!partition) {
      partition = `ramu-browser-temp:${randomUUID()}`
      this.temporaryPartitions.set(key, partition)
    }
    return partition
  }

  /** `viewer` is the device asking; the answer then says whether that device is the one in control. */
  private info(tab: Tab, viewer?: string): TabInfo {
    const controller = tab.lease.controller
    const favicon = tab.page.favicon?.()
    return {
      id: tab.id,
      hostId: tab.owner.hostId,
      threadId: tab.owner.threadId,
      runId: tab.owner.runId ?? null,
      profileId: tab.profileId,
      ...(favicon ? { faviconUrl: favicon } : {}),
      url: tab.page.url(),
      title: tab.page.title(),
      controller: controller.kind === 'agent' && tab.lease.quiet ? 'none' : controller.kind,
      ...(controller.kind === 'agent' ? { agentTab: true as const } : {}),
      generation: tab.lease.generation,
      crashed: tab.crashed,
      loads: tab.loads,
      ...(tab.pointer.current ? { pointer: tab.pointer.current } : {}),
      ...(tab.doing.current ? { doing: tab.doing.current } : {}),
      inputReady: humanInputReady(tab.lease) && !tab.replacing && !tab.respondingDialog,
      paused: tab.lease.paused,
      ...(this.isFree(tab) ? { free: true } : {}),
      ...(tab.lease.released && controller.kind === 'none' ? { released: true } : {}),
      ...(tab.blockedAt ? { blockedAt: tab.blockedAt } : {}),
      ...(tab.resting ? { resting: true } : {}),
      ...(tab.fit ? { fitted: true } : {}),
      ...(tab.page.input ? { canDrag: true as const } : {}),
      ...(tab.viewport ? { viewport: tab.viewport } : {}),
      ...(tab.zoom && tab.zoom !== 1 ? { zoom: tab.zoom } : {}),
      ...(tab.colorScheme ? { colorScheme: tab.colorScheme } : {}),
      ...(tab.picking ? { picking: true } : {}),
      ...(tab.pickRequest && !tab.pickRequest.answer ? { pickRequest: tab.pickRequest.prompt } : {}),
      ...(viewer !== undefined
        ? {
            controlledHere: controller.kind === 'human' && controller.deviceId === viewer && !tab.lease.paused,
            ...(controller.kind === 'human' && controller.deviceId === viewer && tab.lease.paused
              ? { pausedHere: true }
              : {}),
          }
        : {}),
    }
  }

  list(owner?: Pick<BrowserOwner, 'hostId' | 'threadId'>, viewer?: string): TabInfo[] {
    return [...this.tabs.values()]
      .filter((tab) => !owner || (tab.owner.hostId === owner.hostId && tab.owner.threadId === owner.threadId))
      .map((tab) => this.info(tab, viewer))
  }

  /**
   * Opens a tab for this owner. A profile that is gone falls back to Default (and the caller is told); a user-opened
   * tab starts human-controlled, an agent-run tab with the run that opened it.
   */
  async open(
    owner: BrowserOwner,
    url: string,
    selectedProfile?: string,
    initialController?: Controller,
    replacingId?: string,
  ): Promise<{ tab: TabInfo; profileFellBack: boolean }> {
    if (this.closed) throw new BrowserError('closed', 'The browser is shutting down.')
    const target = allowedGuestUrl(url)
    if (!target) throw new BrowserError('bad-url', 'Only http and https pages can be opened.')
    const replacement = replacingId ? this.tabs.get(replacingId) : null
    const replacing =
      replacement && replacement.owner.hostId === owner.hostId && replacement.owner.threadId === owner.threadId ? 1 : 0
    const inThread = this.list(owner).length - replacing
    if (inThread >= MAX_TABS_PER_THREAD)
      throw new BrowserError(
        'too-many-tabs',
        `This thread already has ${MAX_TABS_PER_THREAD} tabs open, the most one thread may have. Close one with browser_close, or reuse one with browser_navigate, before opening another.`,
      )
    const cap = this.lowMemory ? MAX_TABS_LOW_MEMORY : MAX_TABS_TOTAL
    const loaded = this.lowMemory ? [...this.tabs.values()].filter((tab) => !tab.resting).length : this.tabs.size
    if (loaded - replacing >= cap)
      throw new BrowserError(
        'too-many-tabs',
        this.lowMemory
          ? `This computer is low on memory and already has ${cap} browser tabs loaded across threads, the most it allows until memory frees up. Close one of this thread's tabs with browser_close or reuse one with browser_navigate; otherwise tell the person the browser is full for now.`
          : `This computer already has ${cap} browser tabs open across threads, the most it allows. Close one of this thread's tabs with browser_close or reuse one with browser_navigate; otherwise tell the person the browser is full for now.`,
      )
    const { id: profileId, fellBack } = resolveProfile(selectedProfile, this.knownProfiles())
    if (!this.profileAvailable(profileId) || this.lockedProfiles.has(profileId))
      throw new BrowserError('busy', 'This profile is being cleared. Wait for it to finish.')
    const partition = this.partitionFor(owner, profileId)
    const id = randomUUID()
    const page = this.createPage(id, partition)
    let lease = initialLease()
    // A person opening a page controls it; a tab an agent opened for its own run belongs to that run, until the
    // person takes it. Either way the agent must inspect the page before it acts.
    const first =
      initialController?.kind === 'none'
        ? null
        : initialController?.kind === 'human'
          ? takeControl(lease, initialController.deviceId)
          : owner.runId
            ? giveToAgent(lease, LOCAL_DEVICE, owner.runId)
            : takeControl(lease, LOCAL_DEVICE)
    if (first?.ok) lease = first.state
    const tab: Tab = {
      id,
      owner,
      profileId,
      partition,
      page,
      pointer: new PointerHold((pointer) => {
        this.tabs.get(id)?.page.point?.(pointer)
        this.changed()
      }),
      doing: new DoingHold(() => this.changed()),
      lease,
      crashed: false,
      loads: 0,
      snapshot: 0,
      observing: false,
      replacing: false,
      respondingDialog: false,
      humanInput: Promise.resolve(),
      humanPending: 0,
      lastActive: this.now(),
    }
    this.tabs.set(id, tab)
    this.syncInput(tab)
    let loadTimer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        page.load(target.toString()),
        new Promise<never>((_resolve, reject) => {
          loadTimer = setTimeout(
            () =>
              reject(
                new Error(
                  'The new browser page did not finish loading, so its tab was closed. Check the website before trying again.',
                ),
              ),
            OPEN_WAIT_MS,
          )
        }),
      ])
    } catch (error) {
      if (this.tabs.get(id) === tab) this.destroy(tab)
      throw error
    } finally {
      clearTimeout(loadTimer)
    }
    if (this.tabs.get(id) !== tab) throw new BrowserError('closed', 'That tab is closed.')
    this.changed()
    return { tab: this.info(tab), profileFellBack: fellBack }
  }

  /** A guest page for the tab `id`, wired to the tab by id so a page restored after being set aside behaves the same. */
  private createPage(id: string, partition: string): GuestPage {
    return this.factory.create(partition, {
      onHumanInput: (kind = 'press') => {
        const tab = this.tabs.get(id)
        if (!tab) return
        const controller = tab.lease.controller
        if (kind === 'press' && this.isFreeHere(tab)) this.takeControl(id, LOCAL_DEVICE)
        else if (controller.kind === 'human' && controller.deviceId === LOCAL_DEVICE) tab.humanAt = this.now()
      },
      onBlockedInput: () => {
        const tab = this.tabs.get(id)
        if (!tab) return
        // Typing into it is one refusal, not one for every key.
        if (this.now() - (tab.blockedAt ?? 0) < BLOCKED_EVERY_MS) return
        tab.blockedAt = this.now()
        this.changed()
      },
      onDownload: (item) => {
        const tab = this.tabs.get(id)
        if (!tab || tab.lease.paused || tab.lease.draining) return false
        const controller = tab.lease.controller
        if (controller.kind === 'none') return false
        return (
          this.downloads?.accept(
            {
              ...tab.owner,
              tabId: id,
              runId: controller.kind === 'agent' ? controller.runId : 'human',
              generation: tab.lease.generation,
            },
            item,
          ) ?? false
        )
      },
      onNavigate: (next) => {
        if (!allowedGuestUrl(next)) return false
        const current = this.tabs.get(id)
        if (current) this.invalidate(current)
        return true
      },
      onOpenWindow: (next) => void this.popup(id, next),
      onDocumentChanged: (failed) => {
        const current = this.tabs.get(id)
        if (current) {
          if (!failed) current.loads++
          // The agent acted on the page that was here before.
          current.pointer.clear()
          this.invalidate(current)
          this.changed()
        }
      },
      onChanged: () => {
        const current = this.tabs.get(id)
        if (current) {
          current.lastActive = this.now()
          this.changed()
        }
      },
      onCrash: () => {
        const tab = this.tabs.get(id)
        if (tab) {
          this.downloads?.revoke(id)
          tab.crashed = true
          tab.pointer.clear()
          tab.doing.clear()
          this.invalidate(tab)
          tab.page.setHumanInput(false)
          this.changed()
        }
      },
    })
  }

  /** A page's window.open becomes a tab in the same thread and profile, when it is an allowed address and fits. */
  private async popup(fromId: string, url: string): Promise<void> {
    const from = this.tabs.get(fromId)
    const normalized = allowedGuestUrl(url)
    if (!from || !normalized) return
    const targetHref = normalized.toString()
    const duplicate = [...this.tabs.values()].some(
      (tab) =>
        tab.owner.hostId === from.owner.hostId &&
        tab.owner.threadId === from.owner.threadId &&
        allowedGuestUrl(tab.page.url())?.toString() === targetHref,
    )
    if (duplicate) return
    try {
      const opened = await this.open(from.owner, url, from.profileId, from.lease.controller)
      // Signing in often goes on in a window of its own.
      if (from.asked) this.tab(opened.tab.id).asked = from.asked
      // A popup follows the person's takeover, rather than silently handing its new page back to the agent.
      if (from.lease.controller.kind === 'human') this.takeControl(opened.tab.id, from.lease.controller.deviceId)
      else {
        const popup = this.tab(opened.tab.id)
        // A popup of a handed-back tab is handed back too, so a late press cannot take it.
        popup.lease = { ...popup.lease, released: from.lease.released, quiet: from.lease.quiet }
        if (from.lease.controller.kind === 'none' && popup.lease.controller.kind === 'agent')
          popup.lease = revokeAgent(popup.lease, popup.lease.controller.runId)
        this.syncInput(popup)
        this.changed()
      }
    } catch {
      // Over the limit or shutting down: the popup is simply dropped.
    }
  }

  private tab(id: string): Tab {
    const tab = this.tabs.get(id)
    if (!tab) throw new BrowserError('unknown-tab', 'That tab is closed.')
    tab.lastActive = this.now()
    if (tab.resting) this.restore(tab)
    return tab
  }

  /** A tab set aside comes back where it was, the first time anyone uses or shows it. */
  private restore(tab: Tab) {
    const { url } = tab.resting!
    tab.resting = undefined
    tab.page = this.createPage(tab.id, tab.partition)
    this.invalidate(tab)
    this.syncInput(tab)
    tab.waking = tab.page
      .load(url)
      .catch(() => {})
      .finally(() => {
        tab.waking = undefined
        this.changed()
      })
    this.changed()
  }

  /** Waits for a tab that was set aside to load again, so the call that brought it back acts on the real page. */
  async wake(id: string): Promise<void> {
    await this.tab(id).waking
  }

  /**
   * The host's memory pressure. While it is low, the loaded-tab limit drops and the background tabs of threads that are
   * not working are set aside: their pages close but keep their address, and load again when used or shown. A tab an
   * agent or a person controls, one on screen or one used in the last minute is never touched.
   */
  setLowMemory(low: boolean): number {
    this.lowMemory = low
    if (!low) return 0
    const now = this.now()
    const busyThreads = new Set(
      [...this.tabs.values()]
        .filter((tab) => tab.lease.controller.kind !== 'none' || tab.lease.inFlight || tab.lease.draining)
        .map((tab) => `${tab.owner.hostId}\n${tab.owner.threadId}`),
    )
    let rested = 0
    for (const tab of this.tabs.values()) {
      if (
        tab.resting ||
        tab.shown ||
        tab.waking ||
        tab.crashed ||
        tab.replacing ||
        tab.respondingDialog ||
        tab.humanPending ||
        tab.leftByPerson ||
        tab.asked ||
        busyThreads.has(`${tab.owner.hostId}\n${tab.owner.threadId}`) ||
        now - tab.lastActive < IN_USE_MS
      )
        continue
      tab.resting = { url: tab.page.url(), title: tab.page.title() }
      this.downloads?.revoke(tab.id)
      this.uploads.closeTab(tab.id)
      try {
        tab.page.destroy()
      } catch {
        // A page already gone is set aside all the same.
      }
      tab.page = restingPage(tab.resting.url, tab.resting.title)
      this.invalidate(tab)
      rested++
    }
    if (rested) this.changed()
    return rested
  }

  /** Human navigation and controls: only while the person controls the tab. */
  async navigate(id: string, url: string): Promise<TabInfo> {
    const tab = this.tab(id)
    const target = allowedGuestUrl(url)
    if (!target) throw new BrowserError('bad-url', 'Only http and https pages can be opened.')
    this.requireHuman(tab)
    this.invalidate(tab)
    this.revive(tab)
    await this.loadAsHuman(tab, () => tab.page.load(target.toString()))
    this.changed()
    return this.info(tab)
  }

  /** A load of the person's. One that another of theirs replaced is over, not failed. */
  private async loadAsHuman(tab: Tab, load: () => void | Promise<void>) {
    try {
      await load()
    } catch (error) {
      if (tab.page.gone?.()) tab.crashed = true
      if (!isReplacedLoad(error instanceof Error ? error.message : String(error))) throw error
    }
  }

  /**
   * Makes a page that stopped working usable again before it loads something. Answers with the address the tab was on
   * when its page was gone and a new, empty one took its place, which has no history to go back in or to reload.
   */
  private revive(tab: Tab): string | null {
    if (!tab.crashed) return null
    tab.crashed = false
    if (!tab.page.gone?.()) return null
    const url = tab.page.url()
    tab.page.destroy()
    tab.page = this.createPage(tab.id, tab.partition)
    tab.fit = tab.viewport = tab.zoom = tab.colorScheme = undefined
    this.invalidate(tab)
    this.syncInput(tab)
    return allowedGuestUrl(url) ? url : null
  }

  private requireHuman(tab: Tab) {
    if (tab.replacing || tab.respondingDialog || !humanInputReady(tab.lease))
      throw new BrowserError(
        'not-controller',
        'Take over and wait for the agent’s action to finish before going to another address.',
      )
  }
  requireHumanDevice(id: string, deviceId: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>): void {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    if (tab.lease.controller.kind !== 'human' || tab.lease.controller.deviceId !== deviceId || tab.lease.paused)
      throw new BrowserError('not-controller', 'Take over before changing this page.')
  }

  private invalidate(tab: Tab) {
    tab.lastActive = this.now()
    tab.snapshot += 1
    tab.lease = { ...tab.lease, observed: false }
  }

  /** Nobody drives the tab and nothing is settling, so a person can use it straight away. */
  private isFree(tab: Tab): boolean {
    return (
      takenByUse(tab.lease) &&
      !tab.lease.paused &&
      !tab.lease.inFlight &&
      !tab.lease.draining &&
      !tab.crashed &&
      !tab.replacing &&
      !tab.respondingDialog
    )
  }

  /** The person at this computer can use the tab at once: nobody drives it, or the device that had it went away. */
  private isFreeHere(tab: Tab): boolean {
    return (
      this.isFree(tab) ||
      (tab.lease.controller.kind === 'human' &&
        tab.lease.paused &&
        !tab.lease.draining &&
        !tab.crashed &&
        !tab.replacing &&
        !tab.respondingDialog)
    )
  }

  /**
   * Keeps the timer for what time alone changes: an agent that stopped using the page, a device that stayed away, a
   * hand-back that is no longer recent. An agent's is counted again from each use; the others only once.
   */
  private followLease(tab: Tab) {
    const due = leaseLapse(tab.lease)
    const { controller, generation, paused, released } = tab.lease
    const of = JSON.stringify([controller.kind, generation, paused, released])
    if (due && tab.lapse?.of === of && controller.kind !== 'agent') return
    clearTimeout(tab.lapse?.timer)
    tab.lapse = undefined
    if (!due || this.tabs.get(tab.id) !== tab) return
    const timer = setTimeout(() => {
      tab.lapse = undefined
      if (this.tabs.get(tab.id) !== tab) return
      // The agent is still reading the page or answering its dialog.
      if (tab.observing || tab.respondingDialog) return this.followLease(tab)
      const next = leaseLapse(tab.lease)?.next
      if (!next) return
      const newOwner = next.generation !== tab.lease.generation
      if (newOwner) {
        this.downloads?.revoke(tab.id)
        tab.leftByPerson = tab.lease.controller.kind === 'human'
      }
      tab.lease = next
      if (newOwner) this.invalidate(tab)
      this.syncInput(tab)
      this.changed()
    }, due.ms)
    timer.unref?.()
    tab.lapse = { timer, of }
  }

  /** The run that holds the tab uses it, so it counts as using it for a while more. */
  private agentUses(tab: Tab, runId: string) {
    const { controller, quiet } = tab.lease
    if (this.tabs.get(tab.id) !== tab || controller.kind !== 'agent' || controller.runId !== runId) return
    tab.lease = agentBack(tab.lease, runId)
    this.syncInput(tab)
    if (quiet) this.changed()
  }

  /**
   * The run waits for the person or has shown them the page, so its pages are free at once instead of a while after its
   * last action. It carries on where it was if they have not used them.
   */
  agentRests(owner: Pick<BrowserOwner, 'hostId' | 'threadId'>, runId: string, id?: string): void {
    let changed = false
    for (const tab of this.tabs.values()) {
      if (tab.owner.hostId !== owner.hostId || tab.owner.threadId !== owner.threadId) continue
      if (id !== undefined && tab.id !== id) continue
      const next = agentQuiet(tab.lease, runId)
      if (next === tab.lease) continue
      tab.lease = next
      this.syncInput(tab)
      changed = true
    }
    if (changed) this.changed()
  }

  /**
   * The pages agents asked the person to act in, all of them each time. Such a page is the person's until they answer
   * or hand it back, however long they stop to read, and no agent reads it meanwhile: what they type there is theirs.
   * `done` goes straight back to the run that asked.
   */
  holdForPerson(hostId: string, asks: readonly BrowserAsk[], done?: BrowserAsk): void {
    const pagesOf = (ask: BrowserAsk) => {
      const thread = [...this.tabs.values()].filter(
        (tab) => tab.owner.hostId === hostId && tab.owner.threadId === ask.threadId,
      )
      if (ask.tabId) return thread.filter((tab) => tab.id === ask.tabId)
      const own = thread.filter((tab) => tab.owner.runId === ask.runId)
      return own.length ? own : thread
    }
    const known = this.asks
    this.asks = new Map(asks.map((ask) => [ask.id, ask]))
    for (const ask of asks) {
      if (known.has(ask.id)) continue
      for (const tab of pagesOf(ask)) {
        tab.asked = ask.id
        tab.lease = { ...agentQuiet(tab.lease), released: false }
        this.syncInput(tab)
      }
    }
    for (const tab of this.tabs.values()) {
      if (!tab.asked || this.asks.has(tab.asked)) continue
      const { controller } = tab.lease
      if (done?.id === tab.asked && controller.kind === 'human') this.handBack(tab.id, controller.deviceId, done.runId)
      tab.asked = undefined
    }
    this.changed()
  }

  /** Refuses an agent, any run of the thread, a page the person was asked to act in and has not answered about. */
  refuseWhileAsked(id: string): void {
    if (this.tabs.get(id)?.asked)
      throw new BrowserError(
        'human-controlled',
        'You asked the person to act in this tab, so it is theirs until they answer. It comes back by itself once they choose Done: do something else meanwhile.',
      )
  }

  private syncInput(tab: Tab) {
    this.followLease(tab)
    const ready = !tab.crashed && !tab.replacing && !tab.respondingDialog && humanInputReady(tab.lease)
    const controller = tab.lease.controller
    if (controller.kind !== 'agent' || tab.lease.quiet || tab.crashed) {
      tab.pointer.clear()
      tab.doing.clear()
    }
    // A tab nobody drives takes this computer's own mouse and keyboard, and the first press makes it the person's.
    const free = this.isFreeHere(tab)
    tab.page.setHumanInput(
      ready || free,
      free || (ready && controller.kind === 'human' && controller.deviceId === LOCAL_DEVICE),
    )
    // The agent and other devices always get the default layout back once the fitted device stops controlling. A free
    // page a phone looks at keeps the phone's, so its first tap lands on the page as it was seen.
    if (
      tab.fit &&
      ((controller.kind === 'none' ? !free : controller.kind !== 'human' || controller.deviceId !== tab.fit.deviceId) ||
        tab.lease.paused ||
        tab.crashed)
    )
      this.dropFit(tab)
    if (tab.viewport && controller.kind === 'human') {
      tab.viewport = undefined
      void tab.page.emulate?.(null).catch(() => {})
    }
  }

  /** The controlling device changes how the page is shown; zoom and appearance stay with the tab for everyone. */
  async adjustAsHuman(
    id: string,
    deviceId: string,
    change: BrowserTabAdjust,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
  ): Promise<TabInfo> {
    this.requireHumanDevice(id, deviceId, owner)
    const tab = this.tab(id)
    if (!tab.page.adjust)
      throw new BrowserError('unavailable', 'Update Ramu on this computer to change the page display.')
    await tab.page.adjust(change)
    if (change.zoom !== undefined) tab.zoom = change.zoom
    if (change.colorScheme) tab.colorScheme = change.colorScheme === 'system' ? undefined : change.colorScheme
    this.changed()
    return this.info(tab)
  }

  private dropFit(tab: Tab) {
    tab.fit = undefined
    void tab.page.fit?.(null).catch(() => {})
  }

  /** What a touch is about to press, for the keyboard to rise with the tap. Never the field's value, and no control. */
  async fieldAtForViewer(
    id: string,
    deviceId: string,
    point: { x: number; y: number; on?: BrowserLayout },
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
  ): Promise<BrowserFieldFocus> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    if (!this.isFree(tab)) this.requireHumanDevice(id, deviceId, owner)
    if (!tab.page.fieldAt || tab.crashed) return { editable: false }
    return tab.page.fieldAt(point).catch(() => ({ editable: false }))
  }

  /** Only the controlling device learns whether a field has focus; the answer never includes the field's value. */
  async focusedFieldForHuman(
    id: string,
    deviceId: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
  ): Promise<BrowserFieldFocus> {
    this.requireHumanDevice(id, deviceId, owner)
    const tab = this.tab(id)
    if (!tab.page.focusedField || tab.crashed) return { editable: false }
    return tab.page.focusedField().catch(() => ({ editable: false }))
  }

  /**
   * The controlling device lays the page out for its screen, as a phone browser would; `null` restores it. A page
   * nobody drives can be laid out by the phone that looks at it, unless it is on this computer's screen, and goes back
   * when anyone else takes it.
   */
  async fitToViewer(
    id: string,
    deviceId: string,
    size: { width: number; height: number } | null,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
  ): Promise<{ fitted: boolean }> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    const mayFit = () => {
      const { controller, paused } = tab.lease
      return controller.kind === 'none'
        ? this.isFree(tab) && !tab.viewport && !tab.shown && (!tab.fit || tab.fit.deviceId === deviceId)
        : controller.kind === 'human' && controller.deviceId === deviceId && !paused
    }
    if (tab.lease.controller.kind !== 'none') this.requireHumanDevice(id, deviceId, owner)
    if (!tab.page.fit || !mayFit()) return { fitted: false }
    if (size && tab.fit?.width === size.width && tab.fit.height === size.height) return { fitted: true }
    await tab.page.fit(size)
    // Control may have changed while the page resized; never leave a stale layout behind.
    if (!mayFit()) {
      tab.fit = undefined
      await tab.page.fit(null).catch(() => {})
      return { fitted: false }
    }
    tab.fit = size ? { deviceId, ...size } : undefined
    this.changed()
    return { fitted: !!size }
  }

  async changeProfile(id: string, profileId: string): Promise<TabInfo> {
    const tab = this.tab(id)
    this.requireHuman(tab)
    const target = resolveProfile(profileId, this.knownProfiles())
    if (target.fellBack) throw new Error('That browser profile is no longer available. Choose another profile.')
    if (target.id === tab.profileId) return this.info(tab)
    const generation = tab.lease.generation,
      revision = tab.snapshot
    tab.replacing = true
    this.syncInput(tab)
    this.changed()
    let replacementId: string | undefined
    try {
      const opened = await this.open(
        { hostId: tab.owner.hostId, threadId: tab.owner.threadId },
        tab.page.url(),
        target.id,
        tab.lease.controller,
        id,
      )
      replacementId = opened.tab.id
      if (this.tabs.get(id) !== tab || tab.lease.generation !== generation || tab.snapshot !== revision)
        throw new BrowserError('stale-snapshot', 'The original page changed. Review the profile change again.')
      this.destroy(tab)
      this.changed()
      return opened.tab
    } catch (error) {
      if (replacementId && this.tabs.has(replacementId)) this.destroy(this.tab(replacementId))
      throw error
    } finally {
      if (this.tabs.get(id) === tab) {
        tab.replacing = false
        this.syncInput(tab)
        this.changed()
      }
    }
  }

  back(id: string) {
    return this.historyAsHuman(id, 'back')
  }
  forward(id: string) {
    return this.historyAsHuman(id, 'forward')
  }
  reload(id: string) {
    return this.historyAsHuman(id, 'reload')
  }
  private async historyAsHuman(id: string, direction: 'back' | 'forward' | 'reload') {
    const tab = this.tab(id)
    this.requireHuman(tab)
    this.invalidate(tab)
    const lost = this.revive(tab)
    tab.replacing = true
    this.syncInput(tab)
    try {
      await this.loadAsHuman(tab, () => (lost ? tab.page.load(lost) : tab.page[direction]()))
    } finally {
      if (this.tabs.get(id) === tab) {
        tab.replacing = false
        this.invalidate(tab)
        this.syncInput(tab)
        this.changed()
      }
    }
  }

  /** Shows a tab where the pane is; the renderer reports the pane's rectangle. */
  show(id: string, bounds: { x: number; y: number; width: number; height: number }): void {
    const tab = this.tab(id)
    tab.shown = true
    // Shown on this computer while a phone only looked at it: it is the person's page here again.
    if (tab.fit && tab.lease.controller.kind === 'none') this.dropFit(tab)
    tab.page.show(bounds)
  }

  hide(id: string): void {
    const tab = this.tabs.get(id)
    if (!tab) throw new BrowserError('unknown-tab', 'That tab is closed.')
    tab.shown = false
    tab.lastActive = this.now()
    tab.page.hide()
  }

  close(id: string): void {
    this.destroy(this.tab(id))
    this.changed()
  }

  /** Closes an owned tab from a viewer without requiring Take over first. */
  closeForViewer(id: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>): void {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    this.destroy(tab)
    this.changed()
  }

  private destroy(tab: Tab) {
    if (tab.picking) tab.picking.cancelled = true
    this.endPickRequest(tab, { status: 'cancelled' })
    tab.pointer.clear()
    tab.doing.clear()
    this.downloads?.revoke(tab.id)
    this.uploads.closeTab(tab.id)
    try {
      tab.page.destroy()
    } catch {
      // A page that is already gone must not leave its tab registered or its temporary data behind.
    }
    clearTimeout(tab.lapse?.timer)
    this.tabs.delete(tab.id)
    const last = ![...this.tabs.values()].some((other) => other.partition === tab.partition)
    if (last && tab.profileId === TEMPORARY_PROFILE_ID) {
      for (const [key, partition] of this.temporaryPartitions)
        if (partition === tab.partition) this.temporaryPartitions.delete(key)
      const failed = () => {
        this.cleanupWarning =
          'Could not clean up temporary browser data. It will not be reused. Restart Ramu to release it.'
        this.changed()
      }
      try {
        void Promise.resolve(this.factory.clearTemporary(tab.partition)).catch(failed)
      } catch {
        failed()
      }
    }
  }

  // ---- Ownership ----

  /** The person releases a tab to an agent run in its thread; a fresh observation is required before it acts. */
  giveToAgent(id: string, deviceId: string, runId: string): TabInfo {
    const tab = this.tab(id)
    const result = giveToAgent(tab.lease, deviceId, runId)
    if (!result.ok) throw new BrowserError(result.refused, 'This tab is controlled by another device.')
    this.downloads?.revoke(id)
    tab.asked = undefined
    tab.lease = result.state
    tab.owner = { ...tab.owner, runId }
    tab.leftByPerson = false
    this.invalidate(tab)
    this.syncInput(tab)
    this.changed()
    return this.info(tab)
  }

  /**
   * The person hands a tab back, to the thread's active run or, without one, to nobody until the next run's first
   * browser command takes it. Input of theirs that arrives late does not take it again.
   */
  handBack(id: string, deviceId: string, runId?: string): TabInfo {
    const tab = this.tab(id)
    const result = handBack(tab.lease, deviceId, runId ?? null)
    if (!result.ok) throw new BrowserError(result.refused, 'This tab is controlled by another device.')
    this.downloads?.revoke(id)
    tab.asked = undefined
    tab.lease = result.state
    if (runId) tab.owner = { ...tab.owner, runId }
    this.invalidate(tab)
    this.syncInput(tab)
    this.changed()
    return this.info(tab)
  }

  /**
   * Control follows who is using the tab, with no handover step. A run's command takes a tab nobody uses, another run's
   * included, and one the person has left alone for HUMAN_IDLE_MS; while the person is still using it, or their device
   * may come back to it, the run is refused with a message to wait, so a page never moves under someone typing into it.
   */
  adoptReleased(id: string, runId: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    this.assertOwner(tab, owner)
    const controller = tab.lease.controller
    if (controller.kind === 'agent' && controller.runId === runId) return this.agentUses(tab, runId)
    if (controller.kind === 'none' || (controller.kind === 'agent' && tab.lease.quiet)) {
      this.giveToAgent(id, LOCAL_DEVICE, runId)
      return
    }
    if (controller.kind !== 'human' || tab.humanPending > 0 || tab.lease.paused) return
    if (this.now() - (tab.humanAt ?? 0) < HUMAN_IDLE_MS) return
    // The page drops the person's screen size: the agent sees and acts on the page as it is normally laid out.
    if (tab.fit) this.dropFit(tab)
    this.giveToAgent(id, controller.deviceId, runId)
  }

  /**
   * A person using a tab nobody uses, or one held by a device that went away, takes it at once, so viewing and using
   * are the same step. A tab an agent or a connected device uses is left to it, as is one the person just handed back.
   * Returns the new generation when it took the tab just now, which the input that took it carries, or null when
   * control did not change.
   */
  claimForHuman(id: string, deviceId: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>): number | null {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    const controller = tab.lease.controller
    if (takenByUse(tab.lease) || (controller.kind === 'human' && tab.lease.paused)) {
      this.takeControl(id, deviceId)
      return this.tab(id).lease.generation
    }
    if (controller.kind === 'human' && controller.deviceId === deviceId) tab.humanAt = this.now()
    return null
  }

  takeControl(id: string, deviceId: string): TabInfo {
    const tab = this.tab(id)
    const result = takeControl(tab.lease, deviceId)
    if (!result.ok) throw new BrowserError(result.refused, 'Another device controls this tab. Ask it to hand over.')
    this.downloads?.revoke(id)
    tab.lease = result.state
    tab.leftByPerson = false
    tab.humanAt = this.now()
    this.invalidate(tab)
    this.syncInput(tab)
    this.changed()
    return this.info(tab, deviceId)
  }

  /** The device lost its connection: its tabs wait a moment for it. `forGood` when it may not come back. */
  controllerDisconnected(deviceId: string, forGood = false): void {
    let changed = false
    for (const tab of this.tabs.values()) {
      // A free page it only looked at goes back to the layout everyone else sees.
      if (tab.fit?.deviceId === deviceId && tab.lease.controller.kind === 'none') {
        this.dropFit(tab)
        changed = true
      }
      const away = controllerDisconnected(tab.lease, deviceId)
      const next =
        forGood && away.controller.kind === 'human' && away.controller.deviceId === deviceId
          ? controllerLeft(away)
          : away
      if (next === tab.lease) continue
      if (next.controller.kind === 'none') tab.leftByPerson = true
      this.downloads?.revoke(tab.id)
      tab.lease = next
      this.invalidate(tab)
      this.syncInput(tab)
      changed = true
    }
    if (changed) this.changed()
  }

  /** The device is back in front of its page, so it carries on with the tabs it still has. */
  controllerReturned(deviceId: string): void {
    let changed = false
    for (const tab of this.tabs.values()) {
      const next = controllerReturned(tab.lease, deviceId)
      if (next === tab.lease) continue
      tab.lease = next
      tab.humanAt = this.now()
      this.syncInput(tab)
      changed = true
    }
    if (changed) this.changed()
  }

  /**
   * This app lost its background service: agents and other devices reach the pages through it, so their hold ends or
   * waits. The person at this computer uses the page directly and keeps it.
   */
  pauseForDisconnect() {
    let changed = false
    // The service says again which pages wait for an answer once it is back; an answer given meanwhile was missed.
    this.asks.clear()
    for (const tab of this.tabs.values()) {
      tab.asked = undefined
      const next =
        tab.lease.controller.kind === 'agent'
          ? revokeAgent(tab.lease, tab.lease.controller.runId)
          : tab.lease.controller.kind === 'human' && tab.lease.controller.deviceId !== LOCAL_DEVICE
            ? controllerDisconnected(tab.lease, tab.lease.controller.deviceId)
            : tab.lease
      if (next === tab.lease) continue
      this.downloads?.revoke(tab.id)
      tab.lease = next
      this.invalidate(tab)
      this.syncInput(tab)
      changed = true
    }
    if (changed) this.changed()
  }

  /** The agent looked at the page; this satisfies the observe-after-release rule. */
  observeForAgent(id: string, runId: string): TabInfo {
    const tab = this.tab(id)
    this.agentUses(tab, runId)
    tab.lease = observed(tab.lease, runId)
    return this.info(tab)
  }

  /**
   * Reads the page for a human viewer. When the person already controls the tab, advances the snapshot so
   * `uploadAsHuman` can bind to a file input; while the agent owns the tab, uses a read-only inspection so viewer
   * reads never disturb or invalidate the agent's active element references.
   */
  async inspectForViewer(
    id: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
  ): Promise<PageSnapshot & { tab: TabInfo; snapshot: number }> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    if (tab.crashed) throw new BrowserError('crashed', 'This page stopped working. Reload it.')
    if (tab.replacing)
      throw new BrowserError('busy', 'Wait for the current browser operation to finish, then inspect again.')
    if (tab.lease.controller.kind === 'human') return this.inspectForAgent(id, 'viewer', owner)
    const read = tab.page.inspectReadOnly ? tab.page.inspectReadOnly() : tab.page.inspect()
    const page = await read
    if (this.tabs.get(id) !== tab) throw new BrowserError('closed', 'That tab is closed.')
    return { ...page, snapshot: tab.snapshot, tab: this.info(tab) }
  }

  /**
   * Reads the page for an agent run. Allowed while the person controls the tab too (visibility is a separate grant
   * from control), and it starts a new snapshot: element references from an earlier one stop working. `keep` names the
   * snapshot that goes on instead, for what an action changed on the same page.
   */
  async inspectForAgent(
    id: string,
    runId: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
    read: { outline?: boolean; keep?: number } = {},
  ): Promise<PageSnapshot & { tab: TabInfo; snapshot: number }> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    if (tab.crashed) throw new BrowserError('crashed', 'This page stopped working. Reload it.')
    if (tab.replacing || tab.observing || tab.lease.inFlight || tab.lease.draining || tab.humanPending)
      throw new BrowserError('busy', 'Wait for the current browser operation to finish, then inspect again.')
    this.agentUses(tab, runId)
    const generation = tab.lease.generation
    const revision = tab.snapshot
    tab.observing = true
    try {
      // A page whose frames cannot be reached, such as with its DevTools open, is still read as text and controls.
      const outline = read.outline ? tab.page.outline?.(read.keep === revision) : undefined
      const page = (outline && (await outline.catch(() => null))) || (await tab.page.inspect())
      if (this.tabs.get(id) !== tab) throw new BrowserError('closed', 'That tab is closed.')
      if (tab.lease.generation !== generation || tab.snapshot !== revision)
        throw new BrowserError('stale-snapshot', 'The page or its controller changed. Take a new snapshot first.')
      if (!page.kept) tab.snapshot += 1
      tab.names = pressedNames(page, page.kept ? tab.names : undefined)
      tab.lease = observed(tab.lease, runId)
      return { ...page, snapshot: tab.snapshot, tab: this.info(tab) }
    } finally {
      tab.observing = false
      this.agentUses(tab, runId)
    }
  }

  /** Runs a click or typing action against the latest snapshot, under the lease rules. */
  private uploadOwner(id: string, runId: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>) {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    if (tab.lease.controller.kind !== 'agent' || tab.lease.controller.runId !== runId || tab.lease.paused)
      throw new BrowserError('human-controlled', 'Upload requires control of this browser tab.')
    return { ...owner, runId, tabId: id, generation: tab.lease.generation }
  }
  private downloadStore(): BrowserDownloads {
    if (!this.downloads) throw new BrowserError('unavailable', 'Downloads are unavailable on this browser runtime.')
    return this.downloads
  }
  prepareDownload(id: string, runId: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>) {
    this.downloadStore().prepare(this.uploadOwner(id, runId, owner))
    return { expiresInSeconds: 60, maximumBytes: 32 * 1024 * 1024 }
  }
  prepareHumanDownload(id: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>): void {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    if (tab.lease.controller.kind !== 'human' || tab.lease.paused || tab.lease.draining)
      throw new Error('Take over before allowing a download.')
    this.downloadStore().prepare({ ...owner, runId: 'human', tabId: id, generation: tab.lease.generation })
  }
  listDownloads(owner: Pick<BrowserOwner, 'hostId' | 'threadId'>, tabId?: string) {
    return this.downloadStore().list(owner.hostId, owner.threadId, tabId)
  }
  readDownload(
    id: string,
    runId: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
    downloadId: string,
    offset: number,
  ) {
    return this.downloadStore().read(downloadId, this.uploadOwner(id, runId, owner), offset)
  }
  cancelDownload(downloadId: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>): void {
    this.downloadStore().cancel(downloadId, owner.hostId, owner.threadId)
  }
  saveDownload(downloadId: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>, path: string): void {
    this.downloadStore().save(downloadId, owner.hostId, owner.threadId, path)
  }
  readDownloadAsHuman(downloadId: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>, offset: number) {
    return this.downloadStore().readOwned(downloadId, owner.hostId, owner.threadId, offset)
  }
  beginUpload(id: string, runId: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>, name: string, size: number) {
    return { uploadId: this.uploads.begin(this.uploadOwner(id, runId, owner), name, size) }
  }
  uploadChunk(
    id: string,
    runId: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
    uploadId: string,
    offset: number,
    data: string,
  ) {
    return { received: this.uploads.chunk(uploadId, this.uploadOwner(id, runId, owner), offset, data) }
  }
  cancelUpload(id: string, runId: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>, uploadId: string) {
    // Cancellation can release staged bytes after human takeover too; it never changes the page or its control.
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    this.uploads.cancel(uploadId, { ...owner, runId, tabId: id, generation: tab.lease.generation })
    return null
  }
  /** Someone else having the page comes first: told that the page changed, an agent would only read it and try again. */
  private assertAgentHolds(tab: Tab, runId: string) {
    const admitted = admitAgentAction(observed(tab.lease, runId), runId, tab.lease.generation)
    if (!admitted.ok) throw refusedAgent(admitted.refused)
  }
  async uploadForAgent(
    id: string,
    runId: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
    uploadId: string,
    snapshot: number,
    ref: number,
  ) {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    this.assertAgentHolds(tab, runId)
    if (snapshot !== tab.snapshot)
      throw new BrowserError('stale-snapshot', 'The page changed. Take a fresh snapshot before uploading.')
    return this.agentAction(id, runId, tab.lease.generation, owner, (page) => {
      const file = this.uploads.consume(uploadId, this.uploadOwner(id, runId, owner))
      this.invalidate(tab)
      tab.doing.show({ kind: 'upload' })
      return page.act({ kind: 'upload', snapshot, ref, ...file })
    })
  }

  async actForAgent(
    id: string,
    runId: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
    action: PageAction,
  ): Promise<{ ok: boolean; reason?: string; scroll?: BrowserPageSnapshot['scroll'] }> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    this.assertAgentHolds(tab, runId)
    const shot = tab.shot
    tab.shot = undefined
    const byPoint = action.kind === 'click' && action.ref === undefined
    if (action.kind === 'click' && action.ref === undefined) {
      if (!shot || shot.snapshot !== tab.snapshot || shot.generation !== tab.lease.generation)
        throw new BrowserError('stale-snapshot', 'Take a new screenshot first, then click a point on it.')
      const { x, y } = action
      if (!(x >= 0 && y >= 0 && x < shot.width && y < shot.height))
        throw new BrowserError('stale-snapshot', `That point is outside the ${shot.width}×${shot.height} screenshot.`)
      action = { ...action, x: x / shot.width, y: y / shot.height }
    }
    const needsSnapshot =
      (action.kind === 'click' && !byPoint) ||
      action.kind === 'hover' ||
      action.kind === 'drag' ||
      action.kind === 'type' ||
      action.kind === 'select' ||
      action.ref !== undefined ||
      (action.snapshot !== undefined && action.kind !== 'scroll')
    if (needsSnapshot && action.snapshot !== tab.snapshot)
      throw new BrowserError('stale-snapshot', 'The page changed since it was read. Take a new snapshot first.')
    const isPageScroll = action.kind === 'scroll' && action.ref === undefined
    const prevObserved = tab.lease.observed
    const temporaryObserve =
      isPageScroll &&
      !prevObserved &&
      tab.lease.controller.kind === 'agent' &&
      tab.lease.controller.runId === runId &&
      !tab.lease.paused
    const generation = tab.lease.generation
    if (temporaryObserve) tab.lease = observed(tab.lease, runId)
    try {
      return await this.agentAction(id, runId, generation, owner, async (page) => {
        let aimed = false
        const doing = doingOf(action, tab.names)
        if (doing) tab.doing.show(doing)
        const result = await page.act(action, (aim) => {
          aimed = true
          const live = tab.lease.controller
          if (live.kind === 'agent' && live.runId === runId) tab.pointer.show(agentPointer(aim))
        })
        // A key goes to what already has focus. Anything else without a place, such as scrolling the whole page, moves
        // what was under the pointer.
        if (action.kind === 'press') tab.pointer.keep()
        else if (!aimed) tab.pointer.clear()
        return {
          ok: result.ok,
          ...(result.reason ? { reason: result.reason } : {}),
          ...(result.scroll ? { scroll: result.scroll } : {}),
        }
      })
    } finally {
      const live = this.tabs.get(id)
      if (temporaryObserve && live && live.lease.generation === generation) {
        live.lease = { ...live.lease, observed: prevObserved }
      }
    }
  }

  async screenshotForAgent(
    id: string,
    runId: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
  ): Promise<BrowserScreenshot> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    if (!tab.page.screenshot)
      throw new BrowserError('unavailable', 'Screenshots are unavailable in this browser runtime.')
    if (tab.crashed || tab.replacing || tab.observing || tab.lease.inFlight || tab.lease.draining || tab.humanPending)
      throw new BrowserError('busy', 'Wait for the current browser operation to finish.')
    this.agentUses(tab, runId)
    const generation = tab.lease.generation,
      revision = tab.snapshot
    tab.observing = true
    try {
      const image = await tab.page.screenshot()
      if (this.tabs.get(id) !== tab || tab.lease.generation !== generation || tab.snapshot !== revision)
        throw new BrowserError('stale-snapshot', 'The page or its controller changed during capture. Capture again.')
      tab.lease = observed(tab.lease, runId)
      tab.shot = { width: image.width, height: image.height, snapshot: revision, generation }
      return image
    } finally {
      tab.observing = false
      this.agentUses(tab, runId)
    }
  }

  /**
   * A picture for a person watching the tab from a live view. It reads only: no lease, snapshot or control changes,
   * and it waits rather than racing an agent's own capture.
   */
  async previewForViewer(
    id: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
  ): Promise<BrowserScreenshot | null> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    if (!tab.page.screenshot || tab.crashed || tab.replacing || tab.observing) return null
    return tab.page.screenshot()
  }

  diagnosticsForAgent(id: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>): BrowserDiagnostics {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    if (!tab.page.diagnostics) throw new BrowserError('unavailable', 'Browser diagnostics are unavailable.')
    return tab.page.diagnostics()
  }
  async captureForViewer(id: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>): Promise<BrowserScreenshot> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    if (tab.crashed) throw new BrowserError('crashed', 'This page stopped working. Reload it.')
    if (!tab.page.screenshot)
      throw new BrowserError('busy', 'Wait for the browser page to finish its current operation.')
    const image = await tab.page.screenshot()
    // Control changing hands meanwhile does not matter to someone watching, as with the live frames below; their input
    // is admitted by its own generation.
    if (this.tabs.get(id) !== tab) throw new BrowserError('closed', 'That browser tab is closed.')
    this.assertOwner(tab, owner)
    return image
  }

  async nextFrameForViewer(
    id: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
    after: number,
  ): Promise<BrowserLiveFrame | null> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    if (!tab.page.nextFrame)
      throw new BrowserError('unavailable', 'Live browser frames are unavailable. Update this host.')
    // A page that is loading is watched as it loads.
    if (tab.crashed) throw new BrowserError('crashed', 'This page stopped working. Reload it.')
    const frame = await tab.page.nextFrame(after)
    if (this.tabs.get(id) !== tab) throw new BrowserError('closed', 'That browser tab is closed.')
    this.assertOwner(tab, owner)
    return frame
  }

  /**
   * The next live frame for the run that controls the tab. A frame during which control changed, even there and back,
   * is dropped, so nothing the person did is ever recorded. It reads only: no lease or snapshot changes.
   */
  async recordFrameForAgent(
    id: string,
    runId: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
    after: number,
  ): Promise<BrowserRecordFrame> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    const { generation } = tab.lease
    const controls = () => {
      const { controller, paused, generation: now } = tab.lease
      return !tab.asked && controller.kind === 'agent' && controller.runId === runId && !paused && now === generation
    }
    if (!controls()) throw new BrowserError('human-controlled', 'This run does not control that tab.')
    const frame = await this.nextFrameForViewer(id, owner, after)
    if (!controls()) throw new BrowserError('human-controlled', 'Control of that tab changed.')
    return { frame, generation }
  }

  /**
   * The person picks an element in the page. Picking is using the page, so a tab the agent drives is taken over as Take
   * control would. Resolves with the element, or null when they cancelled, control moved, the tab closed or they left
   * it. A pick an agent asked for goes to that agent (`forAgent`), which gets the tab back.
   */
  async pickAsHuman(
    id: string,
    deviceId: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
  ): Promise<(BrowserPickResult & { forAgent?: true }) | null> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    if (!tab.page.pick)
      throw new BrowserError('unavailable', "Picking an element needs the browser in Ramu's desktop app.")
    if (tab.crashed) throw new BrowserError('crashed', 'This page stopped working. Reload it.')
    if (tab.picking) tab.picking.cancelled = true
    const driven = tab.lease.controller.kind === 'agent' && !tab.lease.quiet
    // The agent that asked had the page, or nobody did: it goes back to it, rather than wait for the person to leave it.
    const goesBack = tab.lease.controller.kind !== 'human'
    if (driven) this.takeControl(id, deviceId)
    else this.claimForHuman(id, deviceId, owner)
    this.requireHumanDevice(id, deviceId, owner)
    const picking = { deviceId, cancelled: false }
    tab.picking = picking
    this.changed()
    const { generation } = tab.lease
    const deadline = this.now() + PICK_TIMEOUT_MS
    const ended = () =>
      this.tabs.get(id) !== tab ||
      picking.cancelled ||
      tab.picking !== picking ||
      tab.lease.generation !== generation ||
      this.now() > deadline
    try {
      await tab.page.pick('start')
      for (;;) {
        await new Promise((resolve) => setTimeout(resolve, 150))
        if (ended()) return null
        const poll = await tab.page.pick('poll').catch((): PickPoll => ({ status: 'idle' }))
        if (ended() || poll.status === 'cancelled') return null
        // The page navigated away and took the picker with it: keep picking on the new page.
        if (poll.status === 'idle') await tab.page.pick('start').catch(() => {})
        if (poll.status !== 'picked') continue
        const component = await tab.page.component?.(poll.marker).catch(() => undefined)
        const element: PickedElement = { ...poll.element, ...(component ? { component } : {}) }
        const image = await tab.page.crop?.(element.box).catch(() => undefined)
        const result: BrowserPickResult = { element, ...(image ? { image } : {}) }
        tab.humanAt = this.now()
        const request = tab.pickRequest
        if (!request || request.answer) return result
        request.answer = { status: 'picked', ...result }
        for (const wake of [...request.wake]) wake()
        // The agent that asked carries on with the page it handed over.
        if (goesBack) {
          try {
            this.giveToAgent(id, deviceId, request.runId)
          } catch {
            // Another device took the tab meanwhile; the agent asks for it again as usual.
          }
        }
        return { ...result, forAgent: true }
      }
    } finally {
      if (tab.picking === picking) tab.picking = undefined
      if (this.tabs.get(id) === tab) await tab.page.pick('stop').catch(() => {})
      this.changed()
    }
  }

  /** Stops the person's picking without picking anything. */
  cancelPick(id: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>): void {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    if (tab.picking) tab.picking.cancelled = true
  }

  /**
   * An agent run asks the person to pick an element and waits up to `waitMs` for it. `waiting` means ask again: the
   * request stays on the tab, shown in its pane, until the person picks or declines, or the run cancels or ends.
   */
  async pickForAgent(
    id: string,
    runId: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
    prompt: string,
    waitMs: number,
  ): Promise<BrowserPickAnswer> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    if (!tab.page.pick)
      throw new BrowserError('unavailable', "Picking an element needs the browser in Ramu's desktop app.")
    let request = tab.pickRequest
    if (!request || request.runId !== runId) {
      if (request) this.endPickRequest(tab, { status: 'cancelled' })
      request = { runId, prompt: prompt.slice(0, 500), wake: new Set() }
      tab.pickRequest = request
      this.changed()
    }
    this.agentRests(owner, runId, id)
    const asked = request
    if (!asked.answer)
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer)
          asked.wake.delete(done)
          resolve()
        }
        const timer = setTimeout(done, Math.max(0, Math.min(PICK_WAIT_MS, waitMs)))
        asked.wake.add(done)
      })
    if (this.tabs.get(id) !== tab || tab.pickRequest !== asked) return asked.answer ?? { status: 'cancelled' }
    if (!asked.answer) return { status: 'waiting' }
    tab.pickRequest = undefined
    this.changed()
    return asked.answer
  }

  /** The run that asked stops waiting (its call was cancelled). */
  cancelPickForAgent(id: string, runId: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>): void {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    if (tab.pickRequest?.runId !== runId) return
    this.endPickRequest(tab, { status: 'cancelled' })
    if (tab.picking) tab.picking.cancelled = true
  }

  /** The person says no to an agent's request to pick an element. */
  declinePick(id: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>): void {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    const request = tab.pickRequest
    if (!request || request.answer) return
    request.answer = { status: 'declined' }
    for (const wake of [...request.wake]) wake()
    if (tab.picking) tab.picking.cancelled = true
    this.changed()
  }

  private endPickRequest(tab: Tab, answer: BrowserPickAnswer) {
    const request = tab.pickRequest
    if (!request) return
    tab.pickRequest = undefined
    request.answer ??= answer
    for (const wake of [...request.wake]) wake()
    this.changed()
  }

  dialogForAgent(id: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>): BrowserDialog | null {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    return tab.page.dialog?.() ?? null
  }

  async handleDialogForAgent(
    id: string,
    runId: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
    dialogId: string,
    accept: boolean,
    text?: string,
  ): Promise<void> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    if (!tab.page.handleDialog || tab.page.dialog?.()?.id !== dialogId)
      throw new BrowserError('stale-snapshot', 'That website dialog is no longer open. Inspect dialog status again.')
    if (tab.respondingDialog) throw new BrowserError('busy', 'This dialog is already being answered.')
    // The exact live dialog id is an observation. Its reply can unblock an earlier in-flight click.
    const generation = tab.lease.generation
    const admitted = admitAgentAction(observed(tab.lease, runId), runId, generation)
    if (!admitted.ok) throw refusedAgent(admitted.refused)
    tab.lease = admitted.state
    tab.respondingDialog = true
    this.syncInput(tab)
    try {
      await tab.page.handleDialog(dialogId, accept, text)
    } finally {
      if (this.tabs.get(id) === tab) {
        tab.respondingDialog = false
        tab.lease = settleAgentAction(tab.lease, generation)
        this.invalidate(tab)
        this.syncInput(tab)
        this.changed()
      }
    }
  }

  async handleDialogAsHuman(
    id: string,
    dialogId: string,
    accept: boolean,
    text?: string,
    deviceId = LOCAL_DEVICE,
  ): Promise<void> {
    const tab = this.tab(id)
    if (tab.lease.controller.kind !== 'human' || tab.lease.controller.deviceId !== deviceId || tab.lease.paused)
      throw new BrowserError('not-controller', 'Take over before answering the website dialog.')
    if (tab.respondingDialog) throw new BrowserError('busy', 'This dialog is already being answered.')
    if (!tab.page.handleDialog || tab.page.dialog?.()?.id !== dialogId)
      throw new BrowserError('stale-snapshot', 'That website dialog is no longer open.')
    tab.respondingDialog = true
    this.syncInput(tab)
    try {
      await tab.page.handleDialog(dialogId, accept, text)
    } finally {
      if (this.tabs.get(id) === tab) {
        tab.respondingDialog = false
        this.invalidate(tab)
        this.syncInput(tab)
        this.changed()
      }
    }
  }

  async waitForAgent(
    id: string,
    runId: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
    text: string | undefined,
    timeoutMs: number,
    urlIncludes?: string,
    outline = false,
  ): Promise<BrowserPageSnapshot & { matched: boolean }> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    const generation = tab.lease.generation
    const deadline = Date.now() + Math.max(0, Math.min(10000, timeoutMs))
    for (;;) {
      if (
        this.tabs.get(id) !== tab ||
        tab.lease.generation !== generation ||
        tab.lease.controller.kind !== 'agent' ||
        tab.lease.controller.runId !== runId
      )
        throw new BrowserError('stale-generation', 'Browser control changed while waiting. Inspect the page again.')
      try {
        const snapshot = await this.inspectForAgent(id, runId, owner, { outline })
        const shown = snapshot.nodes?.map((node) => node.name ?? '').join('\n') ?? snapshot.text
        const matched =
          (text === undefined || shown.includes(text)) &&
          (urlIncludes === undefined || snapshot.url.includes(urlIncludes))
        if (matched || Date.now() >= deadline) return { ...snapshot, matched }
      } catch (error) {
        if (
          this.tabs.get(id) !== tab ||
          tab.lease.generation !== generation ||
          tab.lease.controller.kind !== 'agent' ||
          tab.lease.controller.runId !== runId
        )
          throw new BrowserError('stale-generation', 'Browser control changed while waiting. Inspect the page again.')
        const transient = error instanceof BrowserError && (error.code === 'stale-snapshot' || error.code === 'busy')
        if (!transient || Date.now() >= deadline) throw error
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(250, Math.max(1, deadline - Date.now()))))
    }
  }

  async navigateForAgent(
    id: string,
    runId: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
    raw: string,
  ): Promise<TabInfo> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    const url = allowedGuestUrl(raw)
    if (!url) throw new BrowserError('bad-url', 'Only http and https pages can be opened.')
    // Going to an address needs no element reference, so the run need not have read the page first.
    tab.lease = observed(tab.lease, runId)
    return this.agentAction(
      id,
      runId,
      tab.lease.generation,
      owner,
      async (page) => {
        this.invalidate(tab)
        await page.load(url.toString())
        return this.info(tab)
      },
      true,
    )
  }

  /** Back, forward or reload for the run that controls the tab, as the person would from the toolbar. */
  async historyForAgent(
    id: string,
    runId: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
    move: 'back' | 'forward' | 'reload',
  ): Promise<TabInfo> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    tab.lease = observed(tab.lease, runId)
    return this.agentAction(
      id,
      runId,
      tab.lease.generation,
      owner,
      async (page, lost) => {
        this.invalidate(tab)
        await (lost ? page.load(lost) : page[move]())
        return this.info(tab)
      },
      true,
    )
  }

  /** Lays the page out at a phone, tablet or desktop size for the run that controls it; `null` restores it. */
  async resizeForAgent(
    id: string,
    runId: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
    viewport: BrowserViewport | null,
  ): Promise<TabInfo> {
    if (
      viewport &&
      ![viewport.width, viewport.height].every((side) => Number.isInteger(side) && side >= 200 && side <= 4000)
    )
      throw new Error('Use a width and height from 200 to 4000 pixels.')
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    tab.lease = observed(tab.lease, runId)
    return this.agentAction(id, runId, tab.lease.generation, owner, async (page) => {
      if (!page.emulate) throw new BrowserError('unavailable', 'Update Ramu on this computer to resize the page.')
      await page.emulate(viewport)
      tab.pointer.clear()
      this.invalidate(tab)
      tab.viewport = viewport ? { width: viewport.width, height: viewport.height, mobile: viewport.mobile } : undefined
      this.changed()
      return this.info(tab)
    })
  }

  /** Light or dark mode for the page, as the person's appearance switch sets it; it stays with the tab. */
  async appearanceForAgent(
    id: string,
    runId: string,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
    colorScheme: NonNullable<BrowserTabAdjust['colorScheme']>,
  ): Promise<TabInfo> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    tab.lease = observed(tab.lease, runId)
    return this.agentAction(id, runId, tab.lease.generation, owner, async (page) => {
      if (!page.adjust)
        throw new BrowserError('unavailable', 'Update Ramu on this computer to change the page display.')
      await page.adjust({ colorScheme })
      tab.colorScheme = colorScheme === 'system' ? undefined : colorScheme
      this.changed()
      return this.info(tab)
    })
  }

  /**
   * Closes a tab this thread owns. Closing acts on the tab rather than on what its page shows, so it needs no fresh
   * observation, and a tab left by an earlier run of the thread can still be closed. A tab the person controls, or
   * another run holds, stays open.
   */
  async closeForAgent(id: string, runId: string, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>): Promise<void> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    const controller = tab.lease.controller
    if (controller.kind === 'human')
      throw new BrowserError('human-controlled', 'The person controls this tab. Leave it open for them.')
    if (controller.kind === 'agent' && controller.runId !== runId)
      throw new BrowserError('agent-controlled', 'Another run controls this tab.')
    this.close(id)
  }

  private assertOwner(tab: Tab, owner: Pick<BrowserOwner, 'hostId' | 'threadId'>) {
    // Identity comes from the server-derived owner, never from the caller's claim about the tab.
    if (tab.owner.hostId !== owner.hostId || tab.owner.threadId !== owner.threadId)
      throw new BrowserError('wrong-owner', 'That tab belongs to another thread.')
  }

  /**
   * Runs one agent mutation if the run holds a current lease. The action runs against the tab's page and settles the
   * lease whether it succeeds or throws, so a failed action never blocks a later takeover.
   */
  async agentAction<T>(
    id: string,
    runId: string,
    generation: number,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
    /** `lost` is the address of a page that was gone, when a new one has just taken its place. */
    action: (page: GuestPage, lost: string | null) => Promise<T>,
    /** The action loads a page, so one that stopped working is no obstacle. */
    loads = false,
  ): Promise<T> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    if (tab.crashed && !loads) throw new BrowserError('crashed', 'This page stopped working. Reload it.')
    const admitted = admitAgentAction(tab.lease, runId, generation)
    if (!admitted.ok) throw refusedAgent(admitted.refused)
    if (tab.replacing || tab.observing || tab.lease.inFlight || tab.lease.draining || tab.humanPending)
      throw new BrowserError('busy', 'Wait for the current browser operation to finish and inspect again.')
    tab.lease = admitted.state
    this.syncInput(tab)
    const lost = this.revive(tab)
    try {
      return await action(tab.page, lost)
    } finally {
      const live = this.tabs.get(id)
      if (live) {
        live.lease = settleAgentAction(live.lease, generation)
        this.syncInput(live)
        this.changed()
      }
    }
  }

  /** A run ended or was stopped: its leases are revoked, its temporary tabs close and user-opened tabs stay. */
  async inputAsHuman(
    id: string,
    deviceId: string,
    generation: number,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
    input: BrowserHumanInput,
  ): Promise<void> {
    return this.humanAction(id, deviceId, generation, owner, async (page) => {
      if (!page.input) throw new BrowserError('unavailable', 'Remote input is unavailable.')
      // The first tap on a page not yet laid out for the phone: never pressed first and moved after.
      if (input.kind === 'click' && input.fit && !this.tab(id).fit)
        await this.fitToViewer(id, deviceId, input.fit, owner).catch(() => {})
      await page.input(input)
    })
  }
  async uploadAsHuman(
    id: string,
    deviceId: string,
    generation: number,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
    snapshot: number,
    ref: number,
    file: { name: string; data: string },
  ) {
    const tab = this.tab(id)
    if (snapshot !== tab.snapshot)
      throw new BrowserError('stale-snapshot', 'Read the page again before choosing an upload input.')
    return this.humanAction(id, deviceId, generation, owner, (page) =>
      page.act({ kind: 'upload', snapshot, ref, ...file }),
    )
  }
  private async humanAction<T>(
    id: string,
    deviceId: string,
    generation: number,
    owner: Pick<BrowserOwner, 'hostId' | 'threadId'>,
    work: (page: GuestPage) => Promise<T>,
  ): Promise<T> {
    const tab = this.tab(id)
    this.assertOwner(tab, owner)
    const admit = () => {
      const admitted = admitHumanInput(tab.lease, deviceId, generation)
      if (!admitted.ok) throw new BrowserError(admitted.refused, BROWSER_INPUT_REFUSED)
      if (tab.crashed) throw new BrowserError('crashed', 'This page stopped working. Reload it.')
      if (!humanInputReady(tab.lease) || tab.observing || tab.replacing)
        throw new BrowserError('busy', BROWSER_INPUT_BUSY)
    }
    admit()
    tab.humanAt = this.now()
    // The person's input runs in order, after their previous input, and is not counted as agent work: the tab stays
    // ready for them while a click they made is still loading the next page.
    tab.humanPending++
    this.invalidate(tab)
    const run = tab.humanInput.then(() => {
      admit()
      return work(tab.page)
    })
    tab.humanInput = run.catch(() => {})
    try {
      return await run
    } finally {
      tab.humanPending--
      if (this.tabs.get(id) === tab) {
        this.syncInput(tab)
        this.changed()
      }
    }
  }

  endRun(owner: Required<BrowserOwner>): void {
    this.downloads?.endRun(owner.hostId, owner.threadId, owner.runId)
    this.uploads.endRun(owner.hostId, owner.threadId, owner.runId)
    let changed = false
    for (const tab of [...this.tabs.values()]) {
      if (tab.owner.hostId !== owner.hostId || tab.owner.threadId !== owner.threadId) continue
      if (tab.pickRequest?.runId === owner.runId) this.endPickRequest(tab, { status: 'cancelled' })
      if (tab.owner.runId === owner.runId && tab.profileId === TEMPORARY_PROFILE_ID && !tab.asked) {
        this.destroy(tab)
        changed = true
      } else {
        const next = revokeAgent(tab.lease, owner.runId)
        if (next !== tab.lease) {
          tab.lease = next
          this.invalidate(tab)
          this.syncInput(tab)
          changed = true
        }
      }
    }
    if (changed) this.changed()
  }

  /** Profile administration closes every affected tab before site data is removed, and blocks racing opens. */
  async withClosedProfile<T>(profileId: string, operation: () => Promise<T>): Promise<T> {
    if (!validProfileId(profileId) || profileId === TEMPORARY_PROFILE_ID)
      throw new Error('Choose a persistent browser profile.')
    if (this.lockedProfiles.has(profileId)) throw new BrowserError('busy', 'This profile is already being changed.')
    this.lockedProfiles.add(profileId)
    try {
      for (const tab of [...this.tabs.values()]) if (tab.profileId === profileId) this.destroy(tab)
      this.changed()
      return await operation()
    } finally {
      this.lockedProfiles.delete(profileId)
    }
  }

  /**
   * Closes tabs the agent (or nobody) controls that have been idle for `idleMs`. A tab the person controls, or left when
   * their device went away, is never closed for being idle, and profile data is untouched: only the page goes. Returns how many were closed.
   */
  sweepIdle(idleMs = IDLE_TAB_MS): number {
    const now = this.now()
    const idle = [...this.tabs.values()].filter(
      (tab) =>
        tab.lease.controller.kind !== 'human' &&
        !tab.leftByPerson &&
        !tab.asked &&
        !tab.lease.draining &&
        now - tab.lastActive >= idleMs,
    )
    for (const tab of idle) this.destroy(tab)
    if (idle.length) this.changed()
    return idle.length
  }

  private idleTimer?: ReturnType<typeof setInterval>
  /** Runs `sweepIdle` every `everyMs` until `closeAll`. The timer never keeps the process alive. */
  startIdleSweep(everyMs = 60_000): void {
    if (this.idleTimer || this.closed) return
    this.idleTimer = setInterval(() => this.sweepIdle(), everyMs)
    this.idleTimer.unref?.()
  }

  closeAll(): void {
    clearInterval(this.idleTimer)
    this.downloads?.close()
    this.uploads.close()
    this.closed = true
    for (const tab of [...this.tabs.values()]) this.destroy(tab)
  }
}
