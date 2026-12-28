import type { BrowserFieldFocus } from '@ramu/shared/browserBridge'
import { createHash, randomUUID } from 'node:crypto'
import {
  ComputerNotRun,
  MAX_COMPUTER_TEXT,
  type ComputerAction,
  type ComputerBackend,
  type ComputerCapture,
  type ComputerFrameMeta,
  type ComputerGrant,
  type ComputerSearch,
} from '@ramu/shared/computerBridge'
import {
  admitAgentAction,
  admitHumanInput,
  agentBack,
  agentQuiet,
  controllerDisconnected,
  controllerLeft,
  controllerReturned,
  giveToAgent,
  handBack,
  handOff,
  humanInputReady,
  initialLease,
  leaseLapse,
  observed,
  RECONNECT_MS,
  revokeAgent,
  settleAgentAction,
  takeControl,
  takenByUse,
  type LeaseState,
} from '@ramu/shared/control/lease'
import { COMPUTER_INPUT_BUSY, COMPUTER_LOCAL_INPUT, COMPUTER_REFUSALS } from '@ramu/shared/computerControl'
import { refNumber, type OutlineNode } from '@ramu/shared/screenOutline'
import { SCREEN_ERRORS } from '@ramu/shared/screenViewerProblem'
import { agentPointer, aimAt, PointerHold, type AgentPointer } from '@ramu/shared/agentPointer'
import { DoingHold, pressedName, type AgentDoing } from '@ramu/shared/control/doing'
import { CLAIM_WAIT_MS, ClaimWaitEnded, claimKey, claimTimedOut, type TargetClaims } from './claims'

/** Viewers refresh at most about four times a second however many are watching. */
const VIEW_MIN_INTERVAL_MS = 250
/** The background capture stops this long after the last viewer request. */
const VIEW_IDLE_STOP_MS = 5000
const VIEW_FIRST_FRAME_MS = 90_000

/** How long a device's request for control stays open for the current controller to answer. */
export const HANDOFF_REQUEST_MS = 120_000
/** How long a person must leave the session alone before an agent that needs it takes it back by itself. */
export const HUMAN_IDLE_MS = 15_000
/** A device in control that has not asked for the screen for this long lost its connection. */
export const DEVICE_SEEN_MS = 10_000

/** What an agent is told when the person has the screen, where the viewers' own words would not say what to do. */
const AGENT_REFUSALS = {
  ...COMPUTER_REFUSALS,
  'human-controlled': `The person is using this screen right now. Do something else meanwhile; about ${HUMAN_IDLE_MS / 1000} seconds after they stop, open it again and observe it.`,
  paused: `The person was using this screen when their device lost its connection. It is kept for them for up to ${RECONNECT_MS / 1000} seconds: do something else meanwhile, or try again then.`,
}

export class ComputerRefusal extends Error {}
/** The action waited in line while another thread used the target, so it was not run on a picture that is now old. */
export class ComputerWaited extends ComputerRefusal {}
const refuse = (message: string): never => {
  throw new ComputerRefusal(message)
}

export interface ComputerObservation extends ComputerFrameMeta {
  id: string
  capture: ComputerCapture
}

/**
 * One computer session: a grant for one target, a control lease and a single mutation queue. Agent actions need the
 * latest observation id and consume it; an action with an uncertain outcome is never replayed. Pure policy: capture
 * and input go through the backend.
 */
export class ComputerSession {
  private held: LeaseState
  private get lease(): LeaseState {
    return this.held
  }
  /** Every change of control passes here, so what time alone changes about it is always counted from it. */
  private set lease(next: LeaseState) {
    this.held = next
    this.followLease()
  }
  private lapse: { timer: ReturnType<typeof setTimeout>; of: string } | null = null
  /** Captures the agent waits for: it is using the screen however long they take. */
  private looking = 0
  private latest: {
    id: string
    width: number
    height: number
    capturedAt: number
    outline?: OutlineNode[]
    /** What a search found beyond the outline. */
    found?: OutlineNode[]
    /** False when the agent got this observation as an outline alone, so it has no picture to take a point from. */
    pictured?: boolean
  } | null = null
  /** The outline a run last read, which its next one is compared with. */
  private read: { runId: string; nodes: OutlineNode[] } | null = null
  private sequence = 0
  private queue: Promise<unknown> = Promise.resolve()
  private closed = false

  constructor(
    private grant: ComputerGrant,
    private readonly backend: ComputerBackend,
    private readonly now: () => number = Date.now,
    /** The computer whose screen this is: `local` is the execution host itself. */
    readonly runtime: { id: string; name: string } = { id: 'local', name: 'This computer' },
    /** Shared by every thread's session, so two threads never act on the same target at once. */
    private readonly claims?: TargetClaims,
    firstGeneration = 0,
  ) {
    this.held = { ...initialLease(), generation: firstGeneration }
  }

  /**
   * Keeps the timer for what time alone changes: an agent that stopped using the screen, a device in control that is
   * out of reach and then stayed away, a hand-back that is no longer recent. The person at the computer itself is never
   * counted as away. An agent's is counted again from each use, a device's from each time it is seen.
   */
  private followLease(seen = false) {
    const { controller, generation, paused, released } = this.held
    const watched =
      controller.kind === 'human' && !paused && controller.deviceId !== 'local' ? controller.deviceId : null
    const due = watched ? { ms: DEVICE_SEEN_MS } : leaseLapse(this.held)
    const of = JSON.stringify([controller.kind, generation, paused, released])
    if (due && !seen && this.lapse?.of === of && controller.kind !== 'agent') return
    clearTimeout(this.lapse?.timer)
    this.lapse = null
    if (!due || this.closed) return
    const timer = setTimeout(() => {
      this.lapse = null
      if (this.closed) return
      if (watched) return this.controllerDisconnected(watched)
      if (this.looking) return this.followLease()
      const next = leaseLapse(this.held)?.next
      if (!next) return
      if (next.generation !== this.held.generation) this.latest = null
      this.lease = next
      if (next.quiet || next.controller.kind === 'none') this.agentGone()
    }, due.ms)
    timer.unref?.()
    this.lapse = { timer, of }
  }

  /** A device asked for this screen, so it is there; one that lost its connection a moment ago carries on. */
  seen(deviceId: string) {
    const { controller } = this.held
    if (controller.kind !== 'human' || controller.deviceId !== deviceId) return
    if (this.held.paused) {
      this.humanAt = this.now()
      this.lease = controllerReturned(this.held, deviceId)
    } else this.followLease(true)
  }

  /** The run waits for the person, so the screen is free for them at once. */
  rest(runId: string) {
    const next = agentQuiet(this.held, runId)
    if (next === this.held) return
    this.lease = next
    this.agentGone()
  }

  /**
   * Acting needs the target to itself. While another thread has it, this waits in line, so the model makes no extra
   * turns to poll; true when it waited, since the screen has then changed under it.
   */
  private async waitForTarget(signal?: AbortSignal): Promise<boolean> {
    if (!this.claims) return false
    try {
      return await this.claims.acquire(claimKey(this.runtime.id, this.grant.target), this, signal, this.claimWaitMs)
    } catch (error) {
      if (!(error instanceof ClaimWaitEnded)) throw error
      if (error.reason === 'timeout') return refuse(claimTimedOut(this.grant.target, this.claimWaitMs))
      return refuse(
        error.reason === 'aborted'
          ? 'The call was cancelled while it waited for its turn.'
          : 'This run ended while it waited for its turn.',
      )
    }
  }
  /** How long a call waits in line; shorter only in tests. */
  claimWaitMs = CLAIM_WAIT_MS

  get target() {
    return this.grant.target
  }

  /** The window of the app the agent chose to work in; viewers see that window too. */
  private window: number | undefined
  private get aim() {
    return this.window === undefined ? this.grant.target : { ...this.grant.target, window: this.window }
  }

  /** Told where the agent acts and what it does there, for the views that show it, and null once that goes away. */
  pointerChanged: (pointer: AgentPointer | null, doing: AgentDoing | null) => void = () => {}
  private readonly pointer: PointerHold = new PointerHold((pointer) => this.pointerChanged(pointer, this.doing.current))
  private readonly doing: DoingHold = new DoingHold((doing) => this.pointerChanged(this.pointer.current, doing))
  /** The size of the picture the pointer was placed on: another size is another window, page or orientation. */
  private pointerOn = { width: 0, height: 0 }

  private pointAt(points: { x: number; y: number }[], picture: { width: number; height: number }, press: boolean) {
    const aim = aimAt(points, picture, press)
    this.pointerOn = { width: picture.width, height: picture.height }
    // A picture of the whole display has this computer's real pointer in it. An app's window never does: Open Computer
    // Use leaves the real pointer alone, and draws its own in a window of its own.
    const inPicture = this.runtime.id === 'local' && this.grant.target.kind === 'display'
    this.pointer.show(aim && agentPointer(aim, inPicture))
  }

  /** The agent no longer has the screen, so it is neither pointed at nor said to be used. */
  private agentGone() {
    this.pointer.clear()
    this.doing.clear()
  }

  /** Says what an action does as it is sent. `pressed` is the outline's element for one named by ref. */
  private sayDoing(action: ComputerAction, pressed?: OutlineNode) {
    if (action.kind === 'move') return
    const kind = action.kind === 'click' || action.kind === 'action' ? 'press' : action.kind
    const name = kind === 'press' ? pressedName(pressed) : undefined
    this.doing.show({ kind, ...(name ? { name } : {}) })
  }

  /** Shows where an action goes as it is sent. Typing and keys stay at the last place. */
  private pointFor(action: ComputerAction, picture: { width: number; height: number }) {
    switch (action.kind) {
      case 'click':
        // An element's place is known once the runtime reports where it landed.
        if (!action.ref) this.pointAt([{ x: action.x!, y: action.y! }], picture, true)
        return
      case 'drag':
        return this.pointAt(
          [
            { x: action.fromX, y: action.fromY },
            { x: action.toX, y: action.toY },
          ],
          picture,
          true,
        )
      case 'scroll':
        // An app scrolls its own scroll area, wherever the point given was.
        if (this.grant.target.kind === 'app') return this.pointer.keep()
        return this.pointAt([{ x: action.x!, y: action.y! }], picture, false)
      case 'move':
        return this.pointAt([action], picture, false)
      default:
        if (action.kind !== 'type' || !action.ref) this.pointer.keep()
    }
  }

  private interrupted: { generation: number } | null = null
  /** When a person last used the session; an agent waits this out before taking it back. */
  private humanAt = 0
  /** Whether the app on this computer is open: without it, `local` has no viewer to hand control back from. */
  localViewer: () => boolean = () => true

  /**
   * Whether a person is using the session, so an agent has to wait. The person at the computer keeps it while the app is
   * open there, a device until it is left alone, and one that lost its connection for a moment more.
   */
  get personUsing(): boolean {
    const owner = this.lease.controller
    if (owner.kind !== 'human') return false
    if (this.lease.paused) return true
    return (owner.deviceId === 'local' && this.localViewer()) || this.now() - this.humanAt < HUMAN_IDLE_MS
  }
  private handoff: { deviceId: string; generation: number; at: number } | null = null

  /** Control was taken by local mouse or keyboard use at the current generation. Cleared by the next change of owner. */
  get interruption(): 'local-input' | null {
    return this.interrupted && this.interrupted.generation === this.lease.generation ? 'local-input' : null
  }

  /** The device asking the current human controller for control, while that request is still valid. */
  get handoffRequest(): string | null {
    const request = this.handoff
    if (!request || request.generation !== this.lease.generation) return null
    if (this.now() - request.at > HANDOFF_REQUEST_MS) return null
    if (this.lease.controller.kind !== 'human' || this.lease.controller.deviceId === request.deviceId) return null
    return request.deviceId
  }

  /** Whether this session can notice the person using the real mouse and keyboard without being told. */
  get detectsLocalInput(): boolean {
    return this.grant.target.kind === 'app' || !!this.backend.localInputActive
  }

  /** The person's own mouse or keyboard use wins: the agent or remote controller is paused and local control begins. */
  private async yieldToLocalInput(deviceId: string | null): Promise<void> {
    if (this.grant.target.kind !== 'display' || deviceId === 'local' || !this.backend.localInputActive) return
    let active: boolean
    try {
      active = await this.backend.localInputActive(this.grant.target)
    } catch {
      return
    }
    if (!active || this.closed) return
    const result = takeControl(this.lease, 'local')
    if (!result.ok) return
    this.lease = result.state
    this.humanAt = this.now()
    this.latest = null
    this.backend.releaseInput(this.grant.target)
    this.agentGone()
    this.interrupted = { generation: this.lease.generation }
    refuse(COMPUTER_LOCAL_INPUT)
  }

  /** Another device asks the human controller for control. It becomes the controller only if they approve. */
  requestHandoff(deviceId: string) {
    this.alive()
    const owner = this.lease.controller
    if (owner.kind !== 'human') refuse('Nobody else is controlling this computer. Take over directly.')
    else if (owner.deviceId === deviceId) refuse('This device already controls the computer.')
    this.handoff = { deviceId, generation: this.lease.generation, at: this.now() }
  }

  /** The controller approves the pending request: the requester controls from a new generation. */
  approveHandoff(deviceId: string) {
    this.alive()
    const requester = this.handoffRequest
    if (!requester) refuse('No device is asking for control.')
    const result = handOff(this.lease, deviceId, requester!)
    if (!result.ok) refuse(COMPUTER_REFUSALS[result.refused])
    else {
      this.lease = result.state
      this.latest = null
      this.handoff = null
      this.backend.releaseInput(this.grant.target)
    }
  }

  declineHandoff(deviceId: string) {
    const owner = this.lease.controller
    if (owner.kind === 'human' && owner.deviceId === deviceId) this.handoff = null
  }
  get state(): Readonly<LeaseState> {
    return this.lease
  }

  /** The observationId currently accepted by `act`, or null if none is active. */
  currentObservationId(): string | null {
    return this.latest?.id ?? null
  }

  /** The outline this run last read here. Null before its first look. */
  lastRead(runId: string): OutlineNode[] | null {
    return this.read?.runId === runId ? this.read.nodes : null
  }

  /** Where a ref of the latest observation stands in its picture, when the screen says so. */
  pointOf(ref: string): { x: number; y: number } {
    const node = this.latest?.outline?.find((entry) => entry.ref === refNumber(ref))
    if (!node?.at)
      return refuse('That ref is not in the latest observation, or has no place on the screen. Observe again.')
    return node.at
  }

  /** Looks for words the outline of the latest observation had no room for. What is found can be acted on by ref. */
  async search(runId: string, observationId: string, words: string): Promise<ComputerSearch | null> {
    this.alive()
    const generation = this.lease.generation
    if (!this.backend.search || this.latest?.id !== observationId || this.lastRead(runId) === null) return null
    this.looking++
    const found = await this.backend.search(this.aim, words).finally(() => this.looking--)
    if (generation !== this.lease.generation || this.closed) refuse('Control changed during the search. Observe again.')
    if (found && this.latest?.id === observationId) this.latest.found = found.nodes
    return found
  }

  /** Told what the agent was given of an observation: its outline, and whether the picture came with it. */
  shown(runId: string, frame: ComputerObservation, pictured: boolean) {
    if (frame.capture.outline) this.read = { runId, nodes: frame.capture.outline }
    if (this.latest?.id === frame.id) this.latest.pictured = pictured
  }

  /**
   * The agent run takes the session. Control follows use: it takes a session nobody drives, and one a person has left
   * alone for HUMAN_IDLE_MS. While they are still using it, or their device may come back to it, it is refused with a
   * message to wait. The person at the computer itself always wins (`yieldToLocalInput`).
   */
  open(runId: string) {
    this.alive()
    if (this.lease.controller.kind === 'agent' && this.lease.controller.runId === runId) {
      this.lease = agentBack(this.lease, runId)
      return
    }
    const owner = this.lease.controller
    if (owner.kind === 'human') {
      if (this.personUsing)
        refuse(
          this.lease.paused
            ? AGENT_REFUSALS.paused
            : `The person is using this ${this.grant.target.kind === 'app' ? 'app' : 'computer'} right now. It comes back to you by itself about ${HUMAN_IDLE_MS / 1000} seconds after they stop: do something else meanwhile, or try again then.`,
        )
      const handed = giveToAgent(this.lease, owner.deviceId, runId)
      if (!handed.ok) return refuse(COMPUTER_REFUSALS[handed.refused])
      this.lease = handed.state
      this.latest = null
      this.pointer.clear()
      this.backend.releaseInput(this.grant.target)
      return
    }
    const result = giveToAgent(this.lease, '', runId)
    if (!result.ok) refuse(COMPUTER_REFUSALS[result.refused])
    else {
      this.lease = result.state
      this.latest = null
    }
  }

  /**
   * The agent looks in order to act, so it takes its turn on the target first: a picture taken while another thread
   * drives it would be out of date by the time this one acts. `window` chooses one window of the app from then on, and
   * 0 goes back to its front window.
   */
  async observe(runId: string, signal?: AbortSignal, window?: number): Promise<ComputerObservation> {
    this.alive()
    if (!this.grant.observe) refuse('Screen observation is not granted for this computer.')
    const owner = this.lease.controller
    if (owner.kind === 'agent' && owner.runId !== runId) refuse(COMPUTER_REFUSALS['agent-controlled'])
    if (owner.kind === 'none') refuse('Open the computer session first.')
    if (window !== undefined && this.grant.target.kind !== 'app')
      refuse('A window can be chosen only when one app is shared.')
    if (this.grant.input) await this.waitForTarget(signal)
    if (window !== undefined && (window || undefined) !== this.window) {
      this.window = window || undefined
      this.pointer.clear()
    }
    return this.frame(runId)
  }

  /**
   * A viewer's frame. Requires the observe grant; never touches the agent's observation or the lease. While anyone is
   * watching the host keeps capturing in the background, so a request returns as soon as a newer frame exists instead
   * of waiting for a capture of its own. `since` is the hash of the frame the viewer already shows.
   */
  async view(since?: string, waitMs = 0): Promise<ComputerObservation & { hash: string }> {
    this.alive()
    if (!this.grant.observe) refuse('Screen observation is not granted for this computer.')
    this.watchedAt = this.now()
    this.startPump()
    const deadline = this.now() + waitMs
    for (;;) {
      this.alive()
      const current = this.shared
      if (current && current.generation === this.lease.generation && (since === undefined || current.hash !== since))
        return { ...current.frame, hash: current.hash }
      if (this.pumpError) {
        const error = this.pumpError
        this.pumpError = null
        throw error
      }
      const remaining = deadline - this.now()
      if (current && waitMs > 0 && remaining <= 0 && current.generation === this.lease.generation)
        return { ...current.frame, hash: current.hash }
      if (waitMs <= 0 && !current) await this.waitForFrame(VIEW_FIRST_FRAME_MS)
      else await this.waitForFrame(Math.max(20, Math.min(remaining, 100)))
      if (!this.shared && this.now() > deadline + VIEW_FIRST_FRAME_MS) refuse('The screen could not be captured.')
    }
  }

  private shared: { frame: ComputerObservation; generation: number; hash: string } | null = null
  private watchedAt = 0
  private pumping = false
  private pumpError: Error | null = null
  private frameWaiters = new Set<() => void>()

  private waitForFrame(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer)
        this.frameWaiters.delete(done)
        resolve()
      }
      const timer = setTimeout(done, ms)
      this.frameWaiters.add(done)
    })
  }

  private startPump() {
    if (this.pumping) return
    this.pumping = true
    void (async () => {
      try {
        // Stops a few seconds after the last viewer request, and when the grant is revoked.
        while (!this.closed && this.now() - this.watchedAt < VIEW_IDLE_STOP_MS) {
          const started = this.now()
          try {
            const generation = this.lease.generation
            const capture = await this.backend.capture(this.aim, { forViewer: true })
            if (this.closed) break
            // Control changed hands meanwhile, as when a turn begins or ends. People watching only want the next
            // picture, so it is taken again: it is an error only for an agent, which acts on what it saw.
            if (generation !== this.lease.generation) continue
            const frame = this.observation(capture, generation)
            const hash = createHash('sha256').update(capture.data).digest('hex').slice(0, 32)
            this.shared = { frame, generation, hash }
            this.pumpError = null
          } catch (error) {
            this.pumpError = error instanceof Error ? error : new Error(String(error))
            for (const wake of [...this.frameWaiters]) wake()
            break
          }
          for (const wake of [...this.frameWaiters]) wake()
          const spent = this.now() - started
          const every = this.backend.frameInterval?.(this.grant.target) ?? VIEW_MIN_INTERVAL_MS
          if (spent < every) await new Promise((r) => setTimeout(r, every - spent))
        }
      } finally {
        this.pumping = false
      }
    })()
  }

  /** An agent's observation, with everything it reads beside the picture. */
  private async frame(runId: string): Promise<ComputerObservation> {
    const generation = this.lease.generation
    this.lease = agentBack(this.lease, runId)
    this.looking++
    const capture = await this.backend.capture(this.aim, undefined).finally(() => this.looking--)
    if (generation !== this.lease.generation || this.closed) refuse('Control changed during capture. Observe again.')
    if (this.window !== capture.window) this.pointer.clear()
    this.window = capture.window
    return this.observation(capture, generation, runId)
  }

  private observation(capture: ComputerCapture, generation: number, runId?: string): ComputerObservation {
    if (capture.width !== this.pointerOn.width || capture.height !== this.pointerOn.height) this.pointer.clear()
    const meta = {
      id: randomUUID(),
      targetId: this.grant.target.id,
      sequence: ++this.sequence,
      capturedAt: this.now(),
      width: capture.width,
      height: capture.height,
      scale: capture.scale,
      generation,
    }
    if (runId) {
      this.latest = {
        id: meta.id,
        width: capture.width,
        height: capture.height,
        capturedAt: meta.capturedAt,
        ...(capture.outline ? { outline: capture.outline } : {}),
      }
      this.lease = observed(this.lease, runId)
    }
    return { ...meta, capture }
  }

  /** A picture that came back with an action goes straight to anyone watching, ahead of the next capture. */
  private publish(capture: ComputerCapture | void, generation: number) {
    if (!capture || this.closed || generation !== this.lease.generation) return
    const frame = this.observation(capture, generation)
    const hash = createHash('sha256').update(capture.data).digest('hex').slice(0, 32)
    this.shared = { frame, generation, hash }
    for (const wake of [...this.frameWaiters]) wake()
  }

  /** Queued per session; the generation is fixed when the call is made, so a takeover cancels everything waiting. */
  async act(
    runId: string,
    observationId: string,
    action: ComputerAction,
    signal?: AbortSignal,
  ): Promise<ComputerObservation | null> {
    this.alive()
    if (!this.grant.input) refuse('Input is not granted for this computer.')
    const generation = this.lease.generation
    const isDevice = this.runtime.id.startsWith('test-device:')
    const run = async (): Promise<ComputerObservation | null> => {
      this.alive()
      const latest = this.latest
      if (!latest || latest.id !== observationId) refuse('That observation is out of date. Observe the screen again.')
      const resolved: ComputerAction =
        action.kind === 'scroll' && !action.ref
          ? {
              ...action,
              x: action.x ?? Math.floor(latest!.width / 2),
              y: action.y ?? Math.floor(latest!.height / 2),
            }
          : action
      const byRef = 'ref' in resolved && resolved.ref !== undefined
      const outline = latest!.outline
      let pressed: OutlineNode | undefined
      validateAction(resolved, latest!.width, latest!.height, isDevice || !!outline)
      if (byRef && outline) {
        const ref = refNumber((resolved as { ref: string }).ref)
        const node = [...outline, ...(latest!.found ?? [])].find((entry) => entry.ref === ref)
        if (!node) return refuse('That ref is not in the latest observation. Observe again.')
        pressed = node
        if (resolved.kind === 'action' && !node.actions?.includes(resolved.name))
          refuse(
            node.actions?.length
              ? `Ref ${ref} cannot do that. It can: ${node.actions.join(', ')}.`
              : `Ref ${ref} can only be clicked, typed into or scrolled.`,
          )
      }
      const aimed = 'x' in action ? action.x !== undefined : action.kind === 'drag' && !action.named
      if (aimed && !byRef && latest!.pictured === false)
        refuse(
          'That observation came without a picture to take a point from. Use a ref, or observe with picture first.',
        )
      if (await this.waitForTarget(signal)) {
        this.latest = null
        throw new ComputerWaited(
          'Another thread used this screen while the action waited its turn, so the action did not run. Observe the screen now and act on what it shows.',
        )
      }
      await this.yieldToLocalInput(null)
      const admitted = admitAgentAction(this.lease, runId, generation)
      if (!admitted.ok) return refuse(AGENT_REFUSALS[admitted.refused])
      this.lease = admitted.state
      const previous = latest!
      this.latest = null // every action consumes the observation, even if it fails
      try {
        this.sayDoing(resolved, pressed)
        this.pointFor(resolved, previous)
        let landed: { x: number; y: number } | undefined
        const after = byRef
          ? await this.backend.perform(this.aim, resolved, {
              landed: (at) => void (landed = at),
              ...(outline ? { seen: outline } : {}),
            })
          : await this.backend.perform(this.aim, resolved)
        // Without a reported place the pointer goes, rather than stay where the agent no longer acts.
        if (byRef && !landed) this.pointer.clear()
        else if (landed && !this.closed && generation === this.lease.generation) this.pointAt([landed], previous, true)
        if (after && !this.closed && generation === this.lease.generation) {
          const frame = this.observation(after, generation, runId)
          const hash = createHash('sha256').update(after.data).digest('hex').slice(0, 32)
          this.shared = { frame, generation, hash }
          for (const wake of [...this.frameWaiters]) wake()
          return frame
        }
        return null
      } catch (error) {
        if (error instanceof ComputerNotRun) {
          this.agentGone()
          if (!this.closed && generation === this.lease.generation) this.latest = previous
          throw new ComputerRefusal(error.message)
        }
        throw new ComputerRefusal(
          `The action may or may not have run (${error instanceof Error ? error.message : 'failed'}). Observe the screen before deciding what to do.`,
        )
      } finally {
        this.lease = settleAgentAction(this.lease, generation)
      }
    }
    const next = this.queue.then(run, run)
    this.queue = next.catch(() => undefined)
    return next
  }

  /** A human takes control. Queued agent work is dropped and held input is released. */
  takeControl(deviceId: string) {
    this.alive()
    const result = takeControl(this.lease, deviceId)
    if (!result.ok) refuse(COMPUTER_REFUSALS[result.refused])
    else {
      this.humanAt = this.now()
      this.lease = result.state
      this.latest = null
      this.agentGone()
      this.backend.releaseInput(this.grant.target)
    }
  }

  /**
   * The person gives control back, to the run at work or, without one, to nobody. The agent still has to observe before
   * it can act, and input of theirs that arrives late does not take the screen again.
   */
  giveToAgent(deviceId: string, runId: string | null) {
    this.alive()
    const result = handBack(this.lease, deviceId, runId)
    if (!result.ok) refuse(COMPUTER_REFUSALS[result.refused])
    else {
      this.lease = result.state
      this.latest = null
      this.backend.releaseInput(this.grant.target)
    }
  }

  /**
   * Human input waits for the agent's in-flight work and never replays after reconnect. It is not refused for an old
   * picture: a person acts on what they see, and a slow app snapshot is no reason to swallow their click.
   */
  async humanInput(deviceId: string, generation: number, action: ComputerAction) {
    await this.admitPerson(deviceId, generation, action.kind !== 'move')
    validateAction(action, Infinity, Infinity)
    this.claims?.take(claimKey(this.runtime.id, this.grant.target), this)
    try {
      this.publish(await this.backend.perform(this.aim, action, { byPerson: true }), this.lease.generation)
    } catch (error) {
      throw this.personFailure(error)
    }
  }

  /** Other things the person does to the screen itself, such as turning a device, under the same control rules. */
  async humanDoes(deviceId: string, generation: number, work: () => Promise<unknown>) {
    await this.admitPerson(deviceId, generation, true)
    this.claims?.take(claimKey(this.runtime.id, this.grant.target), this)
    try {
      await work()
    } catch (error) {
      throw this.personFailure(error)
    }
  }

  private async admitPerson(deviceId: string, generation: number, takes: boolean) {
    this.alive()
    if (!this.grant.input) refuse('Input is not granted for this computer.')
    // A session nobody drives, or one this device held before it went away, is the person's at their first input: no
    // Take over step. A pointer passing over the screen is not one, nor is input that arrives late after they handed
    // it back. It carries the generation that taking it started.
    const owner = this.lease.controller
    const free = takenByUse(this.lease) && takes
    if (free || (owner.kind === 'human' && owner.deviceId === deviceId && this.lease.paused)) {
      this.takeControl(deviceId)
      generation = this.lease.generation
    }
    const admitted = admitHumanInput(this.lease, deviceId, generation)
    if (!admitted.ok) return refuse(COMPUTER_REFUSALS[admitted.refused])
    if (!humanInputReady(this.lease)) refuse(COMPUTER_INPUT_BUSY)
    this.humanAt = this.now()
    // The person at the computer outranks a remote controller.
    await this.yieldToLocalInput(deviceId)
  }

  private personFailure(error: unknown) {
    if (error instanceof ComputerNotRun) return new ComputerRefusal(error.message)
    const message = error instanceof Error ? error.message : String(error)
    // A missing grant is something the person can fix; any other failure's detail is a tool's, kept in the log.
    if (message === SCREEN_ERRORS.accessibility) return new ComputerRefusal(message)
    console.warn(`[computer] input: ${message}`)
    return new ComputerRefusal(SCREEN_ERRORS.input)
  }

  /** Only the device in control learns whether a text field has focus, and only its kind. */
  async focusedField(deviceId: string): Promise<BrowserFieldFocus> {
    this.alive()
    const controller = this.lease.controller
    if (controller.kind !== 'human' || controller.deviceId !== deviceId || this.lease.paused) return { editable: false }
    return (await this.backend.focusedField?.(this.grant.target)) ?? { editable: false }
  }

  /**
   * The human controller's viewer went away: input stops, and the screen waits a moment for it to come back. `forGood`
   * when the person closed it, which frees the screen at once.
   */
  controllerDisconnected(deviceId: string, forGood = false) {
    const before = this.lease
    const away = controllerDisconnected(before, deviceId)
    const theirs = away.controller.kind === 'human' && away.controller.deviceId === deviceId
    const next = forGood && theirs ? controllerLeft(away) : away
    if (next === before) return
    this.lease = next
    this.latest = null
    this.backend.releaseInput(this.grant.target)
  }

  /** A run ended or Stop was pressed: its lease and queued work are revoked. */
  stop(runId: string) {
    const before = this.lease
    this.lease = revokeAgent(this.lease, runId)
    this.latest = null
    if (this.lease !== before) {
      this.agentGone()
      this.backend.releaseInput(this.grant.target)
      this.claims?.release(this)
    }
  }

  /** The grant was revoked or the session closed. Nothing continues. */
  revoke() {
    this.closed = true
    clearTimeout(this.lapse?.timer)
    this.latest = null
    this.agentGone()
    this.claims?.release(this)
    this.backend.releaseInput(this.grant.target)
  }

  private alive() {
    if (this.closed) refuse('This computer session was closed.')
  }
}

const NO_REFS = 'This screen has no refs. Use x and y from the picture.'

function validateAction(action: ComputerAction, width: number, height: number, allowRef = false) {
  const inside = (x: number, y: number) =>
    Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0 && x < width && y < height
  if (action.kind === 'type') {
    if (action.ref !== undefined && !allowRef) refuse(NO_REFS)
    const canClear = action.clear === true && action.ref !== undefined
    if ((!canClear && !action.text) || action.text.length > MAX_COMPUTER_TEXT)
      refuse(`Text must be ${canClear ? '0' : '1'}–${MAX_COMPUTER_TEXT} characters.`)
  }
  if ((action.kind === 'action' || action.kind === 'select') && !allowRef) refuse(NO_REFS)
  if (action.kind === 'key' && !action.key) refuse('A key is required.')
  if (action.kind === 'click') {
    if (action.ref !== undefined && !allowRef) refuse(NO_REFS)
    if (action.x !== undefined || action.y !== undefined) {
      if (action.x === undefined || action.y === undefined || !inside(action.x, action.y))
        refuse(`Point (${action.x}, ${action.y}) is outside the ${width}×${height} observed screen.`)
    } else if (!action.ref) {
      refuse('Give the ref of a control in the latest observation, or x and y.')
    }
  }
  if (action.kind === 'scroll') {
    if (Number.isFinite(width) && action.dx === 0 && action.dy === 0) refuse('Give a non-zero dx or dy to scroll.')
    if (action.ref !== undefined && !allowRef) refuse(NO_REFS)
    if (!action.ref && (action.x === undefined || action.y === undefined || !inside(action.x, action.y)))
      refuse(`Point (${action.x}, ${action.y}) is outside the ${width}×${height} observed screen.`)
  }
  if (action.kind === 'move' && !inside(action.x, action.y))
    refuse(`Point (${action.x}, ${action.y}) is outside the ${width}×${height} observed screen.`)
  if (action.kind === 'drag' && !(inside(action.fromX, action.fromY) && inside(action.toX, action.toY)))
    refuse(`That drag leaves the ${width}×${height} observed screen.`)
}
