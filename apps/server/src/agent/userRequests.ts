import { randomUUID } from 'node:crypto'
import { matchesCommand, PermissionApprovals } from './permissionApprovals'
import { readsInWorkspace } from './permissions'
import { projectRoots } from '../workspace/ramuFolder'
import type {
  ActionPlace,
  AgentEvent,
  AgentQuestion,
  AgentSessionInfo,
  PermissionScope,
  AppPreferences,
  ApprovalBrief,
} from '@ramu/shared/types'
import {
  answerMessage,
  GO_AHEAD_REASON,
  questionKey,
  questionAnswer,
  questionState,
  requestOutcomes,
  type QuestionInput,
  type QuestionRequest,
  type QuestionState,
} from '@ramu/shared/chat/questions'
import type { PendingRequest } from './types'
import { WRITING_STATES } from './constants'
import { translate } from '@ramu/shared/i18n'
import type { MessageDispatcher } from './messageDispatcher'
import type { SessionRecorder } from './sessionRecorder'
import type { SessionRegistry } from './sessionRegistry'
import type { SessionStore } from './sessionStore'
import type { AgentService } from '../agent'
import type { Db } from '../db'
import type { SecretFiles } from './secretFiles'
import type { OutwardAction } from '@ramu/shared/outwardActions'
import { checkedOutward, destinationLabel } from './outwardScope'

/** A request a child session raised that its parent's chat shows; the answer goes back to the child. */
interface ForwardedRequest {
  parentId: string
  childId: string
  requestId: string
}

export interface SecretRequestInput {
  label: string
  reason: string
  placeholder?: string
  envName?: string
  url?: string
  more?: import('@ramu/shared/types').SecretField[]
  timeoutMs: number
}
/** A saved value: the file the agent reads it from, and the variable it was also kept as. */
export interface SavedSecret {
  label: string
  file: string
  savedAs?: string
}
export type SecretRequestResult =
  | { status: 'saved'; file: string; savedAs?: string; more?: SavedSecret[] }
  | { status: 'declined' | 'cancelled' | 'timed_out' }

type SecretEvent = Extract<AgentEvent, { kind: 'secret-request' }>

/** What UserRequests needs from the rest of the service. */
export interface UserRequestsHost
  extends
    Pick<MessageDispatcher, 'canSteer' | 'dispatchSteering' | 'updateQueue' | 'wakeWorkspaceQueue' | 'workspaceQueue'>,
    Pick<SessionRecorder, 'record' | 'setState'>,
    Pick<SessionRegistry, 'live' | 'runners'>,
    Pick<SessionStore, 'emit' | 'get' | 'queued' | 'requestEvents'> {
  preferences(): AppPreferences | undefined
  launchSettings(id: string): { asyncQuestions: boolean }
  shutdown(): AgentService['shutdown']
}

/** What Ramu's own approval card offers beside Allow once. */
export interface PermissionOptions {
  /** Always allow: runs this instead of saving an approval rule, such as switching an MCP tool to Allow. */
  always?: () => void
  /** A production deploy: the card offers Allow production deploys in this thread, and nothing lasting. */
  productionDeploy?: boolean
  /** A new project: the card shows where its folder goes and lets the person change it; `parent` holds their choice. */
  projectLocation?: { name: string; parent: string }
  /** A host the agent named that is not linked yet: the card links it before it allows. */
  hostLink?: { name: string }
  /** What the card shows at a glance: the item's name, its facts and a short summary. */
  brief?: ApprovalBrief
  /**
   * Sending, commenting, pushing, publishing, paying or deleting, as described from the call: the card shows it in
   * full with the thread's checks, and offers to always allow its exact destination unless it carries sensitive data.
   */
  outward?: Omit<OutwardAction, 'flags'>
  /** Called once the card is shown, so a caller can let the agent go on with other work while it waits. */
  onShown?: (requestId: string) => void
}

/** The line a production deploy's card adds to say what happens when it is allowed. */
export const PRODUCTION_DEPLOY_NOTE = "This deploys to production; the project's migrations run first."

/** Requests that wait for the user: questions, permission prompts and elicitations, including those a sub-agent raises in its parent's chat. */
export class UserRequests {
  constructor(
    private readonly host: UserRequestsHost,
    private readonly db: Db,
  ) {}

  private questionWaiters = new Map<string, Set<(cancel?: boolean) => void>>()
  private secretWaiters = new Map<
    string,
    { sessionId: string; request: SecretEvent; finish: (result: SecretRequestResult) => boolean }
  >()
  /** Where answered secrets go; set by the server, absent in tests that never answer one. */
  secretFiles: SecretFiles | undefined
  private appPermissions = new Map<
    string,
    { sessionId: string; finish: (allow: boolean, ended?: 'cancelled' | 'expired') => void; options: PermissionOptions }
  >()
  private exists(id: string): boolean {
    try {
      this.host.get(id)
      return true
    } catch {
      return false
    }
  }
  /**
   * Whether Ramu still waits on this card for a caller that did not wait for it (`onShown`). Such a card needs only
   * Ramu, not the provider's process, so it outlives a process that stops or restarts.
   */
  holdsDetached(requestId: string): boolean {
    return !!this.appPermissions.get(requestId)?.options.onShown
  }
  /** Threads that allowed production deploys for themselves; kept in memory, so a restart asks again. */
  private productionAllowed = new Set<string>()
  /**
   * "Always in this thread": the exact requests (or offered command patterns) a thread allowed for itself. Kept in
   * memory like production deploys, so it ends with the thread or a restart and is never saved as a rule.
   */
  private threadAllowed = new Map<string, { keys: Set<string>; patterns: Set<string> }>()
  private allowInThread(id: string, request: Extract<AgentEvent, { kind: 'permission-request' }>, pattern?: string) {
    const grants = this.threadAllowed.get(id) ?? { keys: new Set<string>(), patterns: new Set<string>() }
    if (pattern) grants.patterns.add(pattern)
    else if (request.approvalKey) grants.keys.add(request.approvalKey)
    this.threadAllowed.set(id, grants)
  }
  private allowedInThread(id: string, request: Extract<AgentEvent, { kind: 'permission-request' }>): boolean {
    const grants = this.threadAllowed.get(id)
    if (!grants || !request.approvalKey || request.outward?.sensitive.length) return false
    return (
      grants.keys.has(request.approvalKey) ||
      [...grants.patterns].some((pattern) => matchesCommand(pattern, request.approvalCommand))
    )
  }
  /** A production deploy that needs no card: the thread allowed them. */
  private deploysFreely(id: string): boolean {
    return this.productionAllowed.has(id)
  }
  /** Provider requests whose migrations are running, so a second click does not run them twice. */
  private migrating = new Set<string>()
  /**
   * Runs the thread's project's migrations against production before a deploy goes out, and says what it did; throws
   * when they fail. Set by the server; a host without it deploys nothing to production.
   */
  beforeProduction: (session: AgentSessionInfo) => Promise<string> = async () => {
    throw new Error('This host cannot run the migrations a production deploy needs first.')
  }

  /** App-owned capabilities use the same durable approval UI for every provider, without borrowing its runner. */
  requestPermission(
    id: string,
    toolName: string,
    detail: string,
    signal?: AbortSignal,
    options: PermissionOptions = {},
  ): Promise<boolean> {
    // A chat resting between turns still makes tool calls in a turn Ramu started (a report, a follow-up), so what matters
    // is that the session exists and the service is not stopping, not the state it was last in.
    if (signal?.aborted || this.host.shutdown() || !this.exists(id))
      return Promise.reject(new Error('This permission request is no longer active.'))
    if (options.productionDeploy && this.deploysFreely(id)) return Promise.resolve(true)
    const requestId = randomUUID()
    const outward = options.outward ? checkedOutward(this.db, id, this.host.get(id).cwd, options.outward) : undefined
    // Sensitive data always asks, and a connector tool's Always allow would let the next one go out unseen.
    const always = outward?.sensitive.length ? undefined : options.always
    if (
      outward &&
      !outward.sensitive.length &&
      new PermissionApprovals(this.db).destinationRule(outward.destinationKey)
    ) {
      this.host.record(id, {
        kind: 'permission-request',
        requestId,
        toolName,
        title: `Allow ${toolName}?`,
        detail,
        approvalOnceOnly: true,
        outward,
      })
      this.host.record(id, { kind: 'request-resolved', requestId, outcome: 'allowed-destination' })
      return Promise.resolve(true)
    }
    return new Promise((resolve, reject) => {
      const abort = () => finish(false, 'cancelled')
      const finish = (allow: boolean, ended?: 'cancelled' | 'expired') => {
        if (!this.appPermissions.delete(requestId)) return
        signal?.removeEventListener('abort', abort)
        const cancelled = !!ended
        this.host.record(id, {
          kind: 'request-resolved',
          requestId,
          outcome: ended ?? (allow ? 'allowed' : 'denied'),
        })
        if (
          this.host.get(id).state === 'needs-input' &&
          ![...this.appPermissions.values()].some((entry) => entry.sessionId === id) &&
          !this.hasBlockingQuestions(id) &&
          !this.host.live.get(id)?.pending.size
        )
          this.host.setState(id, 'running')
        if (ended === 'expired') reject(new Error('This permission request expired: its session is gone.'))
        else if (cancelled) reject(new Error('Permission request was cancelled.'))
        else resolve(allow)
      }
      this.appPermissions.set(requestId, { sessionId: id, finish, options })
      this.host.record(id, {
        kind: 'permission-request',
        requestId,
        toolName,
        title: `Allow ${toolName}?`,
        detail,
        approvalOnceOnly: true,
        ...(always ? { approvalAlways: toolName } : {}),
        ...(outward ? { outward } : {}),
        ...(options.productionDeploy ? { productionDeploy: true as const } : {}),
        ...(options.projectLocation ? { projectLocation: { ...options.projectLocation } } : {}),
        ...(options.hostLink ? { hostLink: { ...options.hostLink } } : {}),
        ...(options.brief ? { brief: options.brief } : {}),
      })
      // An agent that goes on while the card waits is still working, and one resting between turns stays at rest.
      if (!options.onShown && ['starting', 'running'].includes(this.host.get(id).state))
        this.host.setState(id, 'needs-input')
      signal?.addEventListener('abort', abort, { once: true })
      if (signal?.aborted) abort()
      else options.onShown?.(requestId)
    })
  }

  /**
   * Hands the agent a message from Ramu, as a late answer is handed over: steered into the running turn when it can be,
   * otherwise queued so it starts the next one. Used for the outcome of an approval the agent did not wait for.
   */
  deliverUpdate(id: string, text: string, from: import('@ramu/shared/types').MessageOrigin): void {
    if (this.host.shutdown()) return
    this.host.updateQueue(
      id,
      [
        ...this.host.queued(id),
        { id: randomUUID(), text, from, mode: this.host.canSteer(this.host.get(id)) ? 'steer' : 'queue' },
      ],
      false,
    )
    this.host.workspaceQueue.add(id)
    queueMicrotask(() => {
      void this.host.dispatchSteering(id)
      this.host.wakeWorkspaceQueue()
    })
  }

  /** Approves a new project's card with the folder the person picked for it. */
  createProjectIn(id: string, requestId: string, parent: string): void {
    const pending = this.appPermissions.get(requestId)
    if (!pending || pending.sessionId !== id || !pending.options.projectLocation)
      throw new Error('That request is no longer pending')
    pending.options.projectLocation.parent = parent
    pending.finish(true)
  }

  /**
   * A production deploy Ramu itself performs (an MCP tool, a platform CLI): asks unless the thread has Full access or
   * allowed production deploys, then runs the migrations. Resolves with what the migrations did, or null when refused;
   * throws when the migrations fail, and then nothing may be deployed.
   */
  async approveProductionDeploy(
    id: string,
    toolName: string,
    detail: string,
    signal?: AbortSignal,
  ): Promise<string | null> {
    if (this.host.get(id).settings.access === 'full') return this.migrateFirst(id)
    const allowed = await this.requestPermission(id, toolName, `${detail}\n${PRODUCTION_DEPLOY_NOTE}`, signal, {
      productionDeploy: true,
    })
    return allowed ? this.migrateFirst(id) : null
  }

  private async migrateFirst(id: string): Promise<string> {
    try {
      return await this.beforeProduction(this.host.get(id))
    } catch (error) {
      throw new Error(
        `${error instanceof Error ? error.message : String(error)}\nNothing was deployed. Fix the cause, then deploy again.`,
        { cause: error },
      )
    }
  }

  /** Shows a secret card in the thread and waits for the person, the timeout, or the run to end. */
  requestSecret(id: string, input: SecretRequestInput, signal?: AbortSignal): Promise<SecretRequestResult> {
    if (signal?.aborted || this.host.shutdown() || !WRITING_STATES.includes(this.host.get(id).state))
      return Promise.reject(new Error('This thread is no longer working.'))
    const request: SecretEvent = {
      kind: 'secret-request',
      requestId: randomUUID(),
      label: input.label,
      reason: input.reason,
      ...(input.placeholder ? { placeholder: input.placeholder } : {}),
      ...(input.envName ? { envName: input.envName } : {}),
      ...(input.url ? { url: input.url } : {}),
      ...(input.more?.length ? { more: input.more } : {}),
    }
    return new Promise((resolve) => {
      const abort = () => finish({ status: 'cancelled' })
      const timer = setTimeout(() => finish({ status: 'timed_out' }), input.timeoutMs)
      const finish = (result: SecretRequestResult) => {
        if (!this.secretWaiters.delete(request.requestId)) return false
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        this.host.record(id, {
          kind: 'request-resolved',
          requestId: request.requestId,
          outcome:
            result.status === 'saved' && (result.savedAs || result.more?.some((value) => value.savedAs))
              ? 'saved-env'
              : result.status,
        })
        if (this.host.get(id).state === 'needs-input' && !this.hasBlockingQuestions(id))
          this.host.setState(id, 'running')
        resolve(result)
        return true
      }
      this.secretWaiters.set(request.requestId, { sessionId: id, request, finish })
      this.host.record(id, request)
      this.host.setState(id, 'needs-input')
      signal?.addEventListener('abort', abort, { once: true })
      if (signal?.aborted) abort()
    })
  }

  /** The secret card this thread still waits on; anything else is refused before a value is stored. */
  pendingSecret(id: string, requestId: string): SecretEvent {
    const waiter = this.secretWaiters.get(requestId)
    if (!waiter || waiter.sessionId !== id) throw new Error('This secret request is no longer active.')
    return waiter.request
  }

  /**
   * Stores each value in its own owner-only file and hands the agent their paths, all at once: one value for the card's
   * first field, then one for each of its `more`. Null declines.
   */
  async answerSecret(
    id: string,
    requestId: string,
    answer: { secret: string; savedAs?: string }[] | null,
  ): Promise<void> {
    const waiter = this.secretWaiters.get(requestId)
    const request = this.pendingSecret(id, requestId)
    if (!answer) {
      waiter!.finish({ status: 'declined' })
      return
    }
    const fields = [request, ...(request.more ?? [])]
    if (answer.length !== fields.length)
      throw new Error(
        fields.length > 1
          ? `This card asks for ${fields.length} values. Update Ramu on this device to answer it.`
          : 'This card asks for one value.',
      )
    const values = answer.map((value) => ({ ...value, secret: value.secret.trim() }))
    if (values.some((value) => !value.secret)) throw new Error('Enter the secret, or decline.')
    const files = await this.writeSecrets(values.map((value) => value.secret))
    const saved = values.map((value, index) => ({
      label: fields[index]!.label,
      file: files[index]!,
      ...(value.savedAs ? { savedAs: value.savedAs } : {}),
    }))
    const [first, ...more] = saved
    // The run may have ended while the files were written; nobody would receive their paths.
    if (
      !waiter!.finish({
        status: 'saved',
        file: first!.file,
        ...(first!.savedAs ? { savedAs: first!.savedAs } : {}),
        ...(more.length ? { more } : {}),
      })
    ) {
      await this.secretFiles!.remove(files)
      throw new Error('This secret request is no longer active.')
    }
  }

  /**
   * Stores values in owner-only files, one each, all or none, and returns their paths. Answers to a secret card and
   * secrets a person gives a thread unasked (the composer's /secret and its send guard) both come through here.
   */
  async writeSecrets(values: string[]): Promise<string[]> {
    if (!this.secretFiles) throw new Error('This host cannot store secrets.')
    return this.secretFiles.writeAll(values)
  }

  /** A child's pending approval or question, by request id: the parent's chat shows it and replies go to the child. */
  readonly childRequests = new Map<string, ForwardedRequest>()

  private forwarded(id: string, requestId: string): ForwardedRequest | undefined {
    const known = this.childRequests.get(requestId)
    if (known?.parentId === id) return known
    // Reconstruct forwarding after reconnect/restart using the durable server-authored origin.
    const event = this.host
      .requestEvents(id)
      .findLast(
        (e) =>
          (e.kind === 'permission-request' || e.kind === 'question' || e.kind === 'elicitation') &&
          e.requestId === requestId,
      )
    if (known && !event) throw new Error('This request does not belong to this thread.')
    const source = event?.requestSource
    if (!source || source.sessionId === id) return undefined
    const forwarded = { parentId: id, childId: source.sessionId, requestId: source.requestId ?? requestId }
    if (forwarded.requestId !== requestId) this.childRequests.set(requestId, forwarded)
    return forwarded
  }

  questionStatus(id: string, requestId: string): QuestionState & { request: QuestionRequest } {
    const events = this.host.requestEvents(id)
    const request = events.find((e): e is QuestionRequest => e.kind === 'question' && e.requestId === requestId)
    if (!request) throw new Error('This question does not belong to this thread.')
    const state = questionState(events, requestId)
    // A wait that ran out while Ramu was closed is applied when anyone next reads the question.
    if (request.goAheadAt && request.goAheadAt <= Date.now() && !state.outcome && this.goAhead(id, request))
      return this.questionStatus(id, requestId)
    return { request, ...state }
  }

  private readonly goingAhead = new Set<string>()
  private readonly goAheadTimers = new Map<string, ReturnType<typeof setTimeout>>()

  /** Sends the recommended answers for a question the person left unanswered past its wait. True when it did. */
  private goAhead(id: string, request: QuestionRequest): boolean {
    const key = `${id}:${request.requestId}`
    if (this.goingAhead.has(key) || !request.goAheadAt) return false
    this.goingAhead.add(key)
    try {
      const state = questionState(this.host.requestEvents(id), request.requestId)
      if (state.outcome) return false
      const answers = Object.fromEntries(
        request.questions
          .filter((question) => !state.answers[questionKey(question)] && question.recommended)
          .map((question) => [questionKey(question), question.recommended!]),
      )
      if (!Object.keys(answers).length) return false
      this.host.record(id, { kind: 'question-state', requestId: request.requestId, reason: GO_AHEAD_REASON })
      this.replyQuestion(id, request.requestId, answers, GO_AHEAD_REASON)
      return true
    } catch {
      return false
    } finally {
      this.goingAhead.delete(key)
    }
  }

  private armGoAhead(id: string, requestId: string, at: number): void {
    const key = `${id}:${requestId}`
    clearTimeout(this.goAheadTimers.get(key))
    const timer = setTimeout(
      () => {
        this.goAheadTimers.delete(key)
        try {
          this.questionStatus(id, requestId)
        } catch {
          /* The thread or its question is gone. */
        }
      },
      Math.max(0, at - Date.now()),
    )
    timer.unref?.()
    this.goAheadTimers.set(key, timer)
  }

  /**
   * Asks the person to approve or decline the next part of a routine run, in the run's thread and in Needs you. Nothing
   * waits on it here: the run reads the answer, so the thread stays as it is meanwhile. Returns the request's id.
   */
  askRoutineApproval(id: string, routineRunId: string, header: string, question: string): string {
    return this.askForRamu(id, { routineRunId }, header, question, [
      ['Approve', 'The run goes on to its next step.'],
      ['Decline', 'The run stops here.'],
    ])
  }

  /** A card whose answer Ramu acts on rather than the agent; its first option is the yes. */
  private askForRamu(
    id: string,
    owner: { routineRunId: string },
    header: string,
    question: string,
    options: [label: string, description: string][],
  ): string {
    const requestId = randomUUID()
    const preferred = this.host.preferences()?.language
    const say = (text: string) => translate(preferred === 'id' ? 'id' : 'en', text)
    this.host.record(id, {
      kind: 'question',
      requestId,
      questions: [
        {
          id: 'approve',
          header,
          question,
          multiSelect: false,
          options: options.map(([label, description]) => ({ label: say(label), description: say(description) })),
        },
      ],
      responseMode: 'message',
      grouping: 'together',
      ...owner,
    })
    return requestId
  }

  async askQuestion(
    id: string,
    input: QuestionInput,
    signal?: AbortSignal,
  ): Promise<QuestionState & { request: QuestionRequest }> {
    if (signal?.aborted) throw new Error('Question request was cancelled.')
    if (this.host.shutdown() || !WRITING_STATES.includes(this.host.get(id).state))
      throw new Error('This thread is no longer working.')
    const questions = input.questions.map((q, i) => ({ ...q, id: q.id ?? String(i) }))
    if (!questions.length || new Set(questions.map(questionKey)).size !== questions.length)
      throw new Error('Questions need unique IDs.')
    for (const question of questions)
      if (question.recommended && !question.options.some((option) => option.label === question.recommended))
        throw new Error(`The recommended answer "${question.recommended}" is not one of the question's options.`)
    if (input.goAheadAfterMinutes && questions.some((question) => !question.recommended))
      throw new Error('Going ahead after a wait needs a recommended option on every question.')
    const requestId = randomUUID()
    const blocking = input.blocking || !this.host.launchSettings(id).asyncQuestions
    const goAheadAt = input.goAheadAfterMinutes ? Date.now() + input.goAheadAfterMinutes * 60_000 : undefined
    this.host.record(id, {
      kind: 'question',
      requestId,
      questions,
      responseMode: blocking ? 'ramu' : 'message',
      grouping: input.grouping ?? 'together',
      dependsOn: input.dependsOn,
      ...(goAheadAt ? { goAheadAt } : {}),
    })
    if (goAheadAt) this.armGoAhead(id, requestId, goAheadAt)
    return blocking ? this.waitForAnswer(id, requestId, signal) : this.questionStatus(id, requestId)
  }

  async waitForAnswer(
    id: string,
    requestId: string,
    signal?: AbortSignal,
  ): Promise<QuestionState & { request: QuestionRequest }> {
    const initial = this.questionStatus(id, requestId)
    if (initial.outcome) return initial
    if (signal?.aborted) throw new Error('Question wait was cancelled.')
    this.host.record(id, { kind: 'question-state', requestId, waiting: true })
    this.host.setState(id, 'needs-input')
    return new Promise((resolve, reject) => {
      const key = `${id}:${requestId}`
      const callbacks = this.questionWaiters.get(key) ?? new Set<(cancel?: boolean) => void>()
      const finish = (aborted = false) => {
        const state = this.questionStatus(id, requestId)
        if (!aborted && !state.outcome) return
        callbacks.delete(check)
        signal?.removeEventListener('abort', cancel)
        if (aborted && state.request.responseMode === 'ramu' && !state.outcome)
          this.host.record(id, { kind: 'request-resolved', requestId, outcome: 'cancelled' })
        if (!callbacks.size) {
          this.questionWaiters.delete(key)
          this.host.record(id, { kind: 'question-state', requestId, waiting: false })
          if (this.host.get(id).state === 'needs-input' && !this.hasBlockingQuestions(id))
            this.host.setState(id, 'running')
        }
        if (aborted) reject(new Error('Question wait was cancelled.'))
        else resolve(state)
      }
      const check = (aborted = false) => finish(aborted)
      const cancel = () => finish(true)
      callbacks.add(check)
      this.questionWaiters.set(key, callbacks)
      signal?.addEventListener('abort', cancel, { once: true })
      check()
    })
  }

  /** Ramu questions this session still waits on an answer for; a routine run's own questions are not the agent's. */
  openQuestions(id: string): QuestionRequest[] {
    const events = this.host.requestEvents(id)
    return events.filter(
      (event): event is QuestionRequest =>
        event.kind === 'question' &&
        !!event.responseMode &&
        !event.routineRunId &&
        !questionState(events, event.requestId).outcome,
    )
  }

  hasBlockingQuestions(id: string): boolean {
    const events = this.host.requestEvents(id)
    const outcomes = requestOutcomes(events)
    return events.some((e) => {
      if (e.kind === 'secret-request') return !outcomes.has(e.requestId)
      if (e.kind !== 'question' && e.kind !== 'permission-request' && e.kind !== 'elicitation') return false
      if (e.kind === 'permission-request') return !outcomes.has(e.requestId)
      const state = questionState(events, e.requestId)
      return !state.outcome && (e.kind === 'elicitation' || e.responseMode !== 'message' || state.waiting)
    })
  }

  saveQuestionDraft(id: string, requestId: string, drafts: Record<string, string>): void {
    const child = this.forwarded(id, requestId)
    if (child && child.childId !== id) return this.saveQuestionDraft(child.childId, child.requestId, drafts)
    const state = this.questionStatus(id, requestId)
    if (state.outcome) return
    const keys = new Set(state.request.questions.map(questionKey))
    this.host.record(id, {
      kind: 'question-state',
      requestId,
      drafts: Object.fromEntries(Object.entries(drafts).filter(([key]) => keys.has(key) && !state.answers[key])),
    })
  }

  closeQuestion(id: string, requestId: string, outcome: 'dismissed' | 'obsolete', reason?: string): void {
    const child = this.forwarded(id, requestId)
    if (child && child.childId !== id) {
      this.closeQuestion(child.childId, child.requestId, outcome, reason)
      // This thread's copy of the helper's card closes with it.
      if (!requestOutcomes(this.host.requestEvents(id)).has(requestId))
        this.host.record(id, { kind: 'request-resolved', requestId, outcome })
      return
    }
    // A Dismiss always takes the card away, even one whose question this thread no longer holds.
    if (
      outcome === 'dismissed' &&
      !this.host.requestEvents(id).some((event) => event.kind === 'question' && event.requestId === requestId)
    )
      return this.host.record(id, { kind: 'request-resolved', requestId, outcome })
    const state = this.questionStatus(id, requestId)
    if (state.outcome) {
      this.resendClosed(id, requestId)
      // The person only wants the card gone; the agent is told its own call found nothing to close.
      if (outcome === 'dismissed') return
      throw new Error('This question is already closed.')
    }
    if (!state.request.responseMode) {
      if (outcome !== 'dismissed') throw new Error('Only you can dismiss a question the agent waits on.')
      return this.dismissProviderQuestion(id, requestId, state.request.questions)
    }
    if (outcome === 'obsolete' && state.request.responseMode !== 'message')
      throw new Error('This question needs an answer. Answer it or stop the thread.')
    if (outcome === 'obsolete' && !reason?.trim()) throw new Error('Explain why this question is no longer needed.')
    this.host.record(id, { kind: 'question-state', requestId, reason })
    this.host.record(id, { kind: 'request-resolved', requestId, outcome })
  }

  /**
   * A view that acts on a closed request still shows its card: it never got the rows that closed it, and it reads an
   * open chat again only after a reconnect. Sending those rows again takes the card away.
   */
  private resendClosed(id: string, requestId: string): void {
    const rows = this.db
      .prepare(
        `SELECT seq, event FROM agent_events WHERE session_id = ?
         AND json_extract(event, '$.kind') IN ('question-state', 'request-resolved')
         AND json_extract(event, '$.requestId') = ? ORDER BY seq`,
      )
      .all(id, requestId) as { seq: number; event: string }[]
    for (const row of rows) this.host.emit(id, JSON.parse(row.event) as AgentEvent, row.seq)
  }

  /**
   * The provider's own question tool waits for an answer, so a dismissal is its answer: Claude Code's tool is refused
   * with the reason, and another provider is told the same in place of each answer.
   */
  private dismissProviderQuestion(id: string, requestId: string, questions: AgentQuestion[]): void {
    const said =
      'The person dismissed this question without answering. Do not assume an answer: go on with what does not depend on it, or ask again later.'
    if (this.host.runners.has(id)) {
      this.host.runners.get(id)!.replyQuestion(requestId, Object.fromEntries(questions.map((q) => [q.question, said])))
      return this.host.record(id, { kind: 'request-resolved', requestId, outcome: 'dismissed' })
    }
    this.takePending(id, requestId, 'question').resolve({ behavior: 'deny', message: said })
    this.host.record(id, { kind: 'request-resolved', requestId, outcome: 'dismissed' })
    this.afterRequest(id)
  }

  private permissionRequest(id: string, requestId: string) {
    const event = this.host
      .requestEvents(id)
      .findLast((event) => event.kind === 'permission-request' && event.requestId === requestId)
    if (!event || event.kind !== 'permission-request')
      throw new Error('This permission request does not belong to this thread.')
    return event
  }

  applySavedPermission(id: string, request: Extract<AgentEvent, { kind: 'permission-request' }>): void {
    if (
      (request.approvalSessionId && request.approvalSessionId !== id) ||
      this.host.shutdown() ||
      (!request.approvalKey && !request.productionDeploy && !request.outward) ||
      requestOutcomes(this.host.requestEvents(id)).get(request.requestId)
    )
      return
    const session = this.host.get(id)
    if (!['running', 'starting', 'needs-input'].includes(session.state)) return
    if (request.productionDeploy) {
      if (this.deploysFreely(id))
        try {
          this.replyPermission(id, request.requestId, true)
        } catch {
          /* A provider may withdraw the request before this microtask. */
        }
      return
    }
    if (request.outward && !request.outward.sensitive.length) {
      const rule = new PermissionApprovals(this.db).destinationRule(request.outward.destinationKey)
      if (rule) {
        try {
          this.answerProvider(id, request.requestId, true)
          this.host.record(id, {
            kind: 'request-resolved',
            requestId: request.requestId,
            outcome: 'allowed-destination',
            savedApprovalId: rule.id,
          })
        } catch {
          /* A provider may withdraw the request before this microtask. */
        }
        return
      }
    }
    if (!request.approvalKey) return
    const approvals = new PermissionApprovals(this.db)
    const rule = approvals.find(
      request.approvalProvider ?? session.provider,
      request.approvalKey,
      approvals.project(session.taskId),
      request.approvalCommand,
      session.settings.access,
    )
    // A command that only reads inside the workspace runs without a card on every provider, as Claude's hook lets it;
    // an "Always ask" rule the person saved still asks.
    if (
      rule?.behavior !== 'ask' &&
      request.approvalCommand &&
      readsInWorkspace(request.approvalCommand, session.cwd, projectRoots(this.db))
    ) {
      try {
        this.replyPermission(id, request.requestId, true)
        this.host.record(id, { kind: 'request-resolved', requestId: request.requestId, outcome: 'allowed-auto' })
      } catch {
        /* A provider may withdraw the request before this microtask. */
      }
      return
    }
    // An "Always ask" rule still wins over what the thread allowed for itself.
    if (rule?.behavior !== 'ask' && this.allowedInThread(id, request)) {
      try {
        this.replyPermission(id, request.requestId, true)
        this.host.record(id, { kind: 'request-resolved', requestId: request.requestId, outcome: 'allowed-thread' })
      } catch {
        /* A provider may withdraw the request before this microtask. */
      }
      return
    }
    if (rule && rule.behavior !== 'ask') {
      try {
        if (rule.builtin) {
          this.replyPermission(id, request.requestId, true)
          this.host.record(id, {
            kind: 'request-resolved',
            requestId: request.requestId,
            outcome: 'allowed-auto',
          })
        } else this.replyPermission(id, request.requestId, true, undefined, rule.scope, rule.pattern)
      } catch {
        /* A provider may withdraw the request before this microtask. */
      }
    }
  }

  replyPermission(
    id: string,
    requestId: string,
    allow: boolean,
    message?: string,
    scope: PermissionScope = 'once',
    pattern?: string,
  ): void {
    const child = this.forwarded(id, requestId)
    if (child && child.childId !== id)
      return this.replyPermission(child.childId, child.requestId, allow, message, scope, pattern)
    const request = this.permissionRequest(id, requestId)
    if (request.approvalSessionId && request.approvalSessionId !== id)
      return this.replyPermission(request.approvalSessionId, requestId, allow, message, scope, pattern)
    if (requestOutcomes(this.host.requestEvents(id)).get(requestId)) {
      this.resendClosed(id, requestId)
      throw new Error('This permission request is already closed.')
    }
    if (
      scope !== 'once' &&
      (!allow ||
        (scope === 'destination'
          ? !request.outward || request.outward.sensitive.length > 0
          : scope === 'thread'
            ? !request.productionDeploy && (!request.approvalKey || !!request.outward?.sensitive.length)
            : request.productionDeploy || (!request.approvalKey && !(scope === 'user' && request.approvalAlways))))
    )
      throw new Error('This request can only be approved once.')
    if (scope === 'user' && request.approvalAlways && request.outward?.sensitive.length)
      throw new Error('This request can only be approved once.')
    if (pattern && (scope === 'once' || !matchesCommand(pattern, request.approvalCommand)))
      throw new Error('Choose an offered command pattern.')
    const appPermission = this.appPermissions.get(requestId)
    if (appPermission) {
      if (appPermission.sessionId !== id) throw new Error('This approval belongs to another thread.')
      if (allow && scope === 'thread')
        if (request.productionDeploy || appPermission.options.productionDeploy) this.productionAllowed.add(id)
        else this.allowInThread(id, request, pattern)
      else if (allow && scope === 'user') appPermission.options.always?.()
      appPermission.finish(allow)
      if (allow && scope === 'destination') this.rememberDestination(id, requestId, request)
      return
    }
    if (request.productionDeploy && allow) {
      if (scope === 'thread') this.productionAllowed.add(id)
      this.deployAfterMigrations(id, requestId)
      return
    }
    const session = this.host.get(id)
    const approvals = new PermissionApprovals(this.db)
    const project = approvals.project(session.taskId)
    if (scope === 'project' && !project) throw new Error('This thread has no project.')
    if (!this.answerProvider(id, requestId, allow, message)) return
    if (allow && scope === 'thread') {
      this.allowInThread(id, request, pattern)
      this.host.record(id, {
        kind: 'request-resolved',
        requestId,
        outcome: 'allowed-thread',
        ...(pattern ? { pattern } : {}),
      })
      return
    }
    if (allow && scope === 'destination') return this.rememberDestination(id, requestId, request)
    if (allow && (scope === 'project' || scope === 'user')) {
      const savedApprovalId = approvals.remember(
        request.approvalProvider ?? session.provider,
        request.approvalKey!,
        scope,
        project,
        { label: pattern ?? `${request.toolName}: ${request.detail.slice(0, 300)}`, pattern },
      )
      this.host.record(id, {
        kind: 'request-resolved',
        requestId,
        outcome: `allowed-${scope}`,
        savedApprovalId,
        ...(pattern ? { pattern } : {}),
      })
    }
  }

  /** Saves an outward action's exact destination as always allowed and marks the card with it, so it can be forgotten. */
  private rememberDestination(
    id: string,
    requestId: string,
    request: Extract<AgentEvent, { kind: 'permission-request' }>,
  ): void {
    const outward = request.outward!
    const savedApprovalId = new PermissionApprovals(this.db).rememberDestination(
      request.approvalProvider ?? this.host.get(id).provider,
      outward.destinationKey,
      destinationLabel(outward),
    )
    this.host.record(id, { kind: 'request-resolved', requestId, outcome: 'allowed-destination', savedApprovalId })
  }

  /** Answers the provider's own request: its runner, or Claude's waiting permission callback. */
  /**
   * Hands the answer to the agent. False when the agent stopped waiting (the turn ended or the call was withdrawn): the
   * card then closes as expired instead of showing an error for an answer nobody can take.
   */
  private answerProvider(id: string, requestId: string, allow: boolean, message?: string): boolean {
    const runner = this.host.runners.get(id)
    const live = runner ? null : this.host.live.get(id)?.pending.get(requestId)
    if (runner ? !this.runnerTook(runner, requestId, allow) : live?.kind !== 'permission') {
      this.host.record(id, { kind: 'request-resolved', requestId, outcome: 'expired' })
      this.afterRequest(id)
      return false
    }
    if (runner) return true
    const pending = this.takePending(id, requestId, 'permission')
    pending.resolve(
      allow
        ? { behavior: 'allow', updatedInput: pending.input }
        : { behavior: 'deny', message: message || 'Denied by the user' },
    )
    this.host.record(id, { kind: 'request-resolved', requestId, outcome: allow ? 'allowed' : 'denied' })
    this.afterRequest(id)
    return true
  }

  private runnerTook(runner: { replyPermission(id: string, allow: boolean): void }, requestId: string, allow: boolean) {
    try {
      runner.replyPermission(requestId, allow)
      return true
    } catch (error) {
      if (error instanceof Error && /no longer pending/i.test(error.message)) return false
      throw error
    }
  }

  /**
   * Lets an allowed production deploy go once the project's migrations ran against production. A failure refuses the
   * command instead, so nothing is deployed, and the thread shows why.
   */
  private deployAfterMigrations(id: string, requestId: string): void {
    if (this.migrating.has(requestId))
      throw new Error('The migrations are running; the deploy goes out when they finish.')
    this.migrating.add(requestId)
    void (async () => {
      const failure = await this.migrateFirst(id).then(
        () => null,
        (error: Error) => error.message,
      )
      if (failure) this.host.record(id, { kind: 'error', message: failure })
      this.answerProvider(id, requestId, !failure, failure ?? undefined)
    })()
      // The request may have ended with the run while the migrations ran; there is nobody left to answer.
      .catch(() => {})
      .finally(() => this.migrating.delete(requestId))
  }

  forgetPermission(id: string, requestId: string, scope: 'project' | 'user' | 'destination'): void {
    const child = this.forwarded(id, requestId)
    if (child && child.childId !== id) return this.forgetPermission(child.childId, child.requestId, scope)
    const request = this.permissionRequest(id, requestId)
    if (request.approvalSessionId && request.approvalSessionId !== id)
      return this.forgetPermission(request.approvalSessionId, requestId, scope)
    const outcome = requestOutcomes(this.host.requestEvents(id)).get(requestId)
    if (scope === 'destination') {
      if (outcome !== 'allowed-destination' || !request.outward)
        throw new Error('This request has no saved approval in that scope.')
      const approvals = new PermissionApprovals(this.db)
      const rule = approvals.destinationRule(request.outward.destinationKey)
      if (rule) approvals.remove(rule.id)
      this.host.record(id, { kind: 'request-resolved', requestId, outcome: 'allowed-destination-forgotten' })
      return
    }
    if (!request.approvalKey || outcome !== `allowed-${scope}`)
      throw new Error('This request has no saved approval in that scope.')
    const session = this.host.get(id)
    const approvals = new PermissionApprovals(this.db)
    const resolution = this.host
      .requestEvents(id)
      .findLast((event) => event.kind === 'request-resolved' && event.requestId === requestId)
    if (resolution?.kind === 'request-resolved' && resolution.savedApprovalId)
      approvals.remove(resolution.savedApprovalId)
    else
      approvals.forget(
        request.approvalProvider ?? session.provider,
        request.approvalKey,
        scope,
        approvals.project(session.taskId),
      )
    this.host.record(id, { kind: 'request-resolved', requestId, outcome: `allowed-${scope}-forgotten` })
  }

  private pendingElicitation(id: string, requestId: string) {
    const events = this.host.requestEvents(id)
    const request = events.find((event) => event.kind === 'elicitation' && event.requestId === requestId)
    if (!request || request.kind !== 'elicitation')
      throw new Error('This input request does not belong to this thread.')
    if (questionState(events, requestId).outcome) {
      this.resendClosed(id, requestId)
      throw new Error('This input request is already closed.')
    }
    return request
  }

  saveElicitationDraft(id: string, requestId: string, drafts: Record<string, string>): void {
    const child = this.forwarded(id, requestId)
    if (child && child.childId !== id) return this.saveElicitationDraft(child.childId, child.requestId, drafts)
    const request = this.pendingElicitation(id, requestId)
    const fields = new Set(request.fields.map((field) => field.id))
    this.host.record(id, {
      kind: 'question-state',
      requestId,
      drafts: Object.fromEntries(Object.entries(drafts).filter(([key]) => fields.has(key))),
    })
  }

  replyElicitation(
    id: string,
    requestId: string,
    action: import('@ramu/shared/types').ElicitationAction,
    answers: Record<string, string>,
  ): void {
    const child = this.forwarded(id, requestId)
    if (child && child.childId !== id) return this.replyElicitation(child.childId, child.requestId, action, answers)
    this.pendingElicitation(id, requestId)
    const runner = this.host.runners.get(id)
    if (!runner?.replyElicitation) throw new Error('That input request is no longer pending.')
    runner.replyElicitation(requestId, action, answers)
    if (action === 'accept') this.host.record(id, { kind: 'question-state', requestId, answers })
  }

  replyQuestion(id: string, requestId: string, answers: Record<string, string>, note?: string): void {
    const child = this.forwarded(id, requestId)
    if (child && child.childId !== id) return this.replyQuestion(child.childId, child.requestId, answers, note)
    const status = this.questionStatus(id, requestId)
    if (status.outcome) {
      this.resendClosed(id, requestId)
      throw new Error('This question is already closed.')
    }
    if (status.request.responseMode) {
      const available = status.request.questions.filter((q) => !status.answers[questionKey(q)])
      const valid = new Set(available.map(questionKey))
      const submitted: Record<string, string> = Object.assign(
        Object.create(null),
        Object.fromEntries(Object.entries(answers).map(([key, text]) => [key, text.trim()])),
      )
      if (!Object.keys(submitted).length || Object.entries(submitted).some(([key, text]) => !valid.has(key) || !text))
        throw new Error('Answer an unanswered question before sending.')
      if (status.request.grouping !== 'independent' && available.some((q) => !submitted[questionKey(q)]))
        throw new Error('These questions are related. Send all their answers together.')
      const combined: Record<string, string> = Object.assign(Object.create(null), status.answers, submitted)
      const done = status.request.questions.every((q) => combined[questionKey(q)])
      const working = WRITING_STATES.includes(this.host.get(id).state)
      const waiting = working && !!this.questionWaiters.get(`${id}:${requestId}`)?.size
      // A finished turn can leave a tool waiter behind; resolving it cannot resume the agent. A routine run reads its own
      // question's answer, so the agent is not sent it.
      const deliverMessage =
        !waiting && !status.request.routineRunId && (status.request.responseMode === 'message' || !working)
      // Persist delivery before closing the question. Unsent answers use the normal durable queue.
      this.db.exec('SAVEPOINT question_answer')
      try {
        if (deliverMessage) {
          const text =
            answerMessage(
              requestId,
              available
                .filter((q) => submitted[questionKey(q)])
                .map((q) => ({ question: q.question, answer: submitted[questionKey(q)]! })),
            ) + (note ? `\n\n${note}` : '')
          this.host.updateQueue(
            id,
            [
              ...this.host.queued(id),
              { id: randomUUID(), text, mode: this.host.canSteer(this.host.get(id)) ? 'steer' : 'queue' },
            ],
            false,
          )
        }
        this.host.record(id, { kind: 'question-state', requestId, answers: submitted })
        if (done) this.host.record(id, { kind: 'request-resolved', requestId, outcome: 'answered' })
        this.db.exec('RELEASE question_answer')
      } catch (error) {
        this.db.exec('ROLLBACK TO question_answer; RELEASE question_answer')
        throw error
      }
      if (deliverMessage) {
        this.host.workspaceQueue.add(id)
        queueMicrotask(() => {
          void this.host.dispatchSteering(id)
          this.host.wakeWorkspaceQueue()
        })
      }
      return
    }
    const canonical = Object.fromEntries(
      status.request.questions.map((q) => [
        questionKey(q),
        (questionAnswer(answers, questionKey(q)) ?? questionAnswer(answers, q.question) ?? '').trim(),
      ]),
    )
    if (Object.values(canonical).some((value) => !value)) throw new Error('Answer all questions before sending.')
    this.host.record(id, { kind: 'question-state', requestId, answers: canonical })
    if (this.host.runners.has(id)) return this.host.runners.get(id)!.replyQuestion(requestId, answers)
    const p = this.takePending(id, requestId, 'question')
    // AskUserQuestion receives the user's answers through updatedInput.answers, keyed by question text.
    p.resolve({
      behavior: 'allow',
      updatedInput: {
        ...p.input,
        answers: Object.fromEntries(status.request.questions.map((q) => [q.question, canonical[questionKey(q)]])),
      },
    })
    this.host.record(id, { kind: 'request-resolved', requestId, outcome: 'answered' })
    this.afterRequest(id)
  }

  private takePending(id: string, requestId: string, kind: PendingRequest['kind']): PendingRequest {
    const p = this.host.live.get(id)?.pending.get(requestId)
    if (!p || p.kind !== kind) throw new Error('That request is no longer pending')
    this.host.live.get(id)!.pending.delete(requestId)
    return p
  }

  private afterRequest(id: string): void {
    if (this.host.live.get(id)?.pending.size === 0 && !this.hasBlockingQuestions(id)) this.host.setState(id, 'running')
  }

  /** Wakes whoever waits on this request now that it is resolved. */
  notifyWaiters(id: string, requestId: string): void {
    for (const notify of [...(this.questionWaiters.get(`${id}:${requestId}`) ?? [])]) notify()
  }

  /**
   * Ends the action cards (`request_action`) nobody can act on any more: the call that asked has returned, the turn has
   * ended, or the browser, computer or device it points at was closed. Each says why, and the call still waiting, if
   * any, returns cancelled. `match` limits it to cards that open such a place.
   */
  endActions(id: string, reason: string, match?: (place: ActionPlace) => boolean): void {
    for (const request of this.openQuestions(id)) {
      if (request.responseMode !== 'ramu') continue
      const place = request.questions.find((question) => question.open)?.open
      if (!place || (match && !match(place))) continue
      this.host.record(id, { kind: 'question-state', requestId: request.requestId, reason })
      const waiters = this.questionWaiters.get(`${id}:${request.requestId}`)
      if (waiters?.size) for (const cancel of [...waiters]) cancel(true)
      else this.host.record(id, { kind: 'request-resolved', requestId: request.requestId, outcome: 'cancelled' })
    }
  }

  /** Cancels every wait on this chat's questions. */
  cancelWaiters(id: string): void {
    // A card nobody waits on in the provider's process stays until the person answers it or the session is deleted.
    for (const permission of [...this.appPermissions.values()])
      if (permission.sessionId === id && !permission.options.onShown) permission.finish(false, 'expired')
    for (const secret of [...this.secretWaiters.values()])
      if (secret.sessionId === id) secret.finish({ status: 'cancelled' })
    for (const [key, callbacks] of this.questionWaiters)
      if (key.startsWith(`${id}:`)) for (const cancel of [...callbacks]) cancel(true)
  }

  /** The session is deleted: even the cards that outlive its process expire, and their callers hear so. */
  expireAll(id: string): void {
    for (const permission of [...this.appPermissions.values()])
      if (permission.sessionId === id) permission.finish(false, 'expired')
    this.cancelWaiters(id)
  }
}
