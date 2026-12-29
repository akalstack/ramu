import { z } from 'zod'
import { parseThreadReference, threadLink, threadLinkTaskId } from '@ramu/shared/chat/chatReferences'
import { redactSecrets } from '@ramu/shared/secrets'
import type { RemoteStatus } from './remoteThreads'
import type { AgentHostService } from '../remote/agentHosts'
import { recallKinds, type SessionSearch } from '../memory/sessionSearch'

/** The most a message waits to learn which host holds a thread it links. */
const NAME_HOST_MS = 2000
/** How many threads this host remembers the host of, so the next read asks that host first. */
const REMEMBERED = 500
/** What this host answers a linked host it was not told may read threads: nothing about the thread asked for. */
export const THREADS_CLOSED = 'This host does not let you read its threads by link.'
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const LINK = /ramu-thread:[^\s<>()[\]"'`]+/g

const identity = z.object({ id: z.string().max(100), name: z.string().max(200), email: z.string().max(320) })
/** The thread that asks, as its host describes it. The answering host applies its own rules to this as well. */
const reader = z.object({
  /** The repository's remotes by `remoteKey`; empty for a chat without a repository. */
  remotes: z.array(z.string().max(500)).max(20),
  identity: identity.nullable(),
  /** The asking host keeps identities apart, which it does once it has two. */
  separate: z.boolean(),
})
export type ThreadReader = z.infer<typeof reader>

const recallWanted = z.object({
  startSeq: z.number().int().min(1),
  limit: z.number().int().min(1).max(100),
  kinds: recallKinds.optional(),
  last: z.number().int().min(1).max(100).optional(),
  maxChars: z.number().int().min(100).max(20_000).optional(),
})
export type RecallWanted = z.infer<typeof recallWanted>

/** What a linked host may ask about one thread here, named by its whole id: nothing lists or searches threads. */
export const linkedThreadRead = z.object({
  threadId: z.string().min(1).max(100),
  sessionId: z.string().min(1).max(100).optional(),
  scope: z.enum(['repository', 'all']),
  reader,
  recall: recallWanted.optional(),
})
export type LinkedThreadRead = z.infer<typeof linkedThreadRead>

/** No host this one can ask has the thread, so its id may be a wrong copy. */
export class ThreadNotFound extends Error {}

type Refusal = 'missing' | 'identity' | 'scope' | 'recall-off'
export type LinkedThreadAnswer =
  { refused: Refusal } | { status: Omit<RemoteStatus, 'step' | 'tools'> } | { recall: Record<string, unknown> }

const sameWords = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
/** One identity on two hosts: copied settings keep its id, and one set up by hand has the same name and Git email. */
const sameIdentity = (a: ThreadReader['identity'], b: ThreadReader['identity']) =>
  !!a && !!b && (a.id === b.id || (sameWords(a.name, b.name) && sameWords(a.email, b.email)))

/**
 * Why a thread may not read another host's thread, or null when it may. Each host that keeps identities apart must find
 * the two the same; for the asking host, the same repository is the same identity. Identity is judged first, so a
 * refusal for the scope never tells of a thread the reader could not have anyway.
 */
export function readRefusal(
  asking: ThreadReader,
  target: ThreadReader,
  scope: LinkedThreadRead['scope'],
): 'identity' | 'scope' | null {
  const sameRepository = asking.remotes.some((remote) => target.remotes.includes(remote))
  const same = sameIdentity(asking.identity, target.identity)
  if ((target.separate && !same) || (asking.separate && !same && !sameRepository)) return 'identity'
  return scope === 'all' || sameRepository ? null : 'scope'
}

/** Every text an answer holds, without the secrets a person or a command may have put in it. */
function redacted(value: unknown): unknown {
  if (typeof value === 'string') return redactSecrets(value)
  if (Array.isArray(value)) return value.map(redacted)
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redacted(item)]))
  return value
}

/** This host's side: reads one thread for a linked host, under this host's own rules. */
export class ThreadReadsForHosts {
  constructor(
    private readonly here: {
      /** The thread's project, or null when it is not on this host. */
      projectOf: (threadId: string) => string | null
      readerOf: (projectId: string) => ThreadReader
      status: (threadId: string) => Omit<RemoteStatus, 'step' | 'tools'>
      history: Pick<SessionSearch, 'on' | 'readThread'>
    },
  ) {}

  has(threadId: string): boolean {
    return this.here.projectOf(threadId) !== null
  }

  read({ threadId, sessionId, scope, reader: asking, recall }: LinkedThreadRead): LinkedThreadAnswer {
    const projectId = this.here.projectOf(threadId)
    if (projectId === null) return { refused: 'missing' }
    const refused = readRefusal(asking, this.here.readerOf(projectId), scope)
    if (refused) return { refused }
    if (!recall) return { status: redacted(this.here.status(threadId)) as Omit<RemoteStatus, 'step' | 'tools'> }
    if (!this.here.history.on()) return { refused: 'recall-off' }
    const { startSeq, limit, ...narrowing } = recall
    const read = this.here.history.readThread(threadId, sessionId, startSeq, limit, narrowing)
    return read ? { recall: redacted(read) as Record<string, unknown> } : { refused: 'missing' }
  }
}

/** The whole id a link or an agent's text names, or null for a title or a shortened id, which only this host resolves. */
export function wholeThreadId(reference: string): { threadId: string; sessionId?: string } | null {
  const written = reference.trim()
  const event = parseThreadReference(written)
  if (event) return { threadId: event.taskId, sessionId: event.sessionId }
  const threadId = threadLinkTaskId(written) ?? (UUID.test(written) ? written : null)
  return threadId ? { threadId } : null
}

const list = (names: string[]) => names.join(', ')

type Found =
  | { host: { id: string; name: string } }
  | { host: null; answered: string[]; away: string[]; old: string[]; closed: string[] }

/** The asking side: finds which linked host holds a thread that is not here, and reads it there without changing it. */
export class LinkedThreads {
  private readonly places = new Map<string, string>()

  constructor(
    private readonly hosts: Pick<AgentHostService, 'list' | 'invoke'>,
    private readonly readerOf: (projectId: string) => ThreadReader,
    /** The linked host this host started the thread on, if it did. */
    private readonly startedOn: (threadId: string) => string | null = () => null,
  ) {}

  private remember(threadId: string, hostId: string) {
    this.places.delete(threadId)
    this.places.set(threadId, hostId)
    if (this.places.size > REMEMBERED) this.places.delete(this.places.keys().next().value!)
  }

  /** Asks only for the id, so a host that does not hold the thread learns nothing of who asks. */
  private async find(threadId: string): Promise<Found> {
    const linked = this.hosts.list()
    const known = this.startedOn(threadId) ?? this.places.get(threadId)
    const place = linked.find((host) => host.id === known)
    if (place) return { host: place }
    const answered: string[] = []
    const away: string[] = []
    const old: string[] = []
    const closed: string[] = []
    return await new Promise((resolve) => {
      let waiting = linked.length
      const settle = () => {
        if (!waiting) resolve({ host: null, answered, away, old, closed })
      }
      settle()
      for (const host of linked)
        void this.hosts
          .invoke(host.id, 'hostThreads.find', [threadId])
          .then(
            (found) => {
              if (found !== true) return void answered.push(host.name)
              this.remember(threadId, host.id)
              resolve({ host })
            },
            (error: unknown) => void (isOld(error) ? old : isClosed(error) ? closed : away).push(host.name),
          )
          .finally(() => {
            waiting--
            settle()
          })
    })
  }

  private async read(
    reference: string,
    projectId: string,
    scope: LinkedThreadRead['scope'],
    recall?: RecallWanted,
  ): Promise<{ host: string; threadId: string; answer: Exclude<LinkedThreadAnswer, { refused: Refusal }> }> {
    const target = wholeThreadId(reference)
    if (!target)
      throw new Error(
        `No thread on this host matches "${reference}". For a thread on a linked host, pass its whole id or its link.`,
      )
    const found = await this.find(target.threadId)
    if (!found.host) throw new ThreadNotFound(missing(found, !this.hosts.list().length))
    const { id, name } = found.host
    let answer: LinkedThreadAnswer
    try {
      answer = (await this.hosts.invoke(id, 'hostThreads.read', [
        {
          ...target,
          scope,
          reader: this.readerOf(projectId),
          ...(recall ? { recall } : {}),
        } satisfies LinkedThreadRead,
      ])) as LinkedThreadAnswer
    } catch (error) {
      throw new Error(
        isClosed(error)
          ? `That thread is on the linked host ${name}. ${askToOpen(name)}`
          : isOld(error)
            ? `That thread is on the linked host ${name}, which runs an earlier Ramu that can't show it here. Ask the person to update Ramu there.`
            : `That thread is on the linked host ${name}, which can't be reached now (${error instanceof Error ? error.message : String(error)}). Try again once it is online.`,
        { cause: error },
      )
    }
    if (!('refused' in answer)) return { host: name, threadId: target.threadId, answer }
    if (answer.refused === 'missing') this.places.delete(target.threadId)
    throw new Error(refusedText(answer.refused, name))
  }

  /** A thread's state and latest report there, for thread_status. */
  async status(
    reference: string,
    projectId: string,
    scope: LinkedThreadRead['scope'],
  ): Promise<Record<string, unknown>> {
    const { host, threadId, answer } = await this.read(reference, projectId, scope)
    return {
      ...('status' in answer ? answer.status : {}),
      threadId,
      link: threadLink(threadId),
      relation: 'unrelated',
      host,
      next: `It is on ${host}, where this thread can read it but not message or change it.`,
    }
  }

  /** A thread's original events there, for session_recall. */
  async recall(reference: string, projectId: string, scope: LinkedThreadRead['scope'], wanted: RecallWanted) {
    const { host, answer } = await this.read(reference, projectId, scope, wanted)
    return { host, ...('recall' in answer ? answer.recall : {}) }
  }

  /** Which linked host holds each thread a message links and this host does not have, for the message's context. */
  async hint(prompt: string, isHere: (threadId: string) => boolean): Promise<string> {
    if (!prompt.includes('ramu-thread:') || !this.hosts.list().length) return ''
    const ids = new Set<string>()
    for (const [link] of prompt.matchAll(LINK)) {
      const id = wholeThreadId(link.replace(/[.,;:!?]+$/, ''))?.threadId
      if (id && !isHere(id)) ids.add(id)
    }
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), NAME_HOST_MS)
    })
    const lines = await Promise.all(
      [...ids].slice(0, 5).map(async (id) => {
        const found = await Promise.race([this.find(id), late])
        return found?.host
          ? `The thread ${threadLink(id)} is on the linked host ${JSON.stringify(found.host.name)}. session_recall and thread_status read it there with that link.`
          : ''
      }),
    )
    clearTimeout(timer)
    return lines.filter(Boolean).join('\n')
  }
}

/** The host answered, but knows no such call: it runs a version from before linked hosts could read threads. */
const isOld = (error: unknown) => /Unknown method|A paired host may only/.test(String(error))

const isClosed = (error: unknown) => String(error).includes(THREADS_CLOSED)
/** The switch the person turns on, on the host that has the thread. */
const askToOpen = (names: string) =>
  `The person can let this host read it: on ${names}, turn on "Can read threads here by link" for this host in Settings → Hosts and phones.`

function missing({ answered, away, old, closed }: Extract<Found, { host: null }>, alone: boolean): string {
  if (alone)
    return "That thread isn't on this host, and no other host is linked for agents. It was deleted, or it is on a host the person can link in Settings → Hosts and phones."
  return [
    `That thread isn't on this host${answered.length ? ` or on ${list(answered)}` : ''}.`,
    away.length ? `It may be on ${list(away)}, which can't be reached now; try again once online.` : '',
    old.length
      ? `It may be on ${list(old)}, which ${old.length > 1 ? 'run' : 'runs'} an earlier Ramu that can't be asked; the person can update Ramu there.`
      : '',
    closed.length
      ? `It may be on ${list(closed)}, which ${closed.length > 1 ? "don't" : "doesn't"} let this host read threads yet. ${askToOpen(list(closed))}`
      : '',
    away.length || old.length || closed.length
      ? ''
      : 'It was deleted, or it is on a host that is not linked for agents.',
  ]
    .filter(Boolean)
    .join(' ')
}

function refusedText(refusal: Refusal, host: string): string {
  switch (refusal) {
    case 'missing':
      return `That thread is no longer on the linked host ${host}.`
    case 'identity':
      return `That thread is on the linked host ${host} and belongs to another identity, so this thread may not read it.`
    case 'scope':
      return `That thread is in another repository, on the linked host ${host}. Pass scope "all" if you mean to read across repositories.`
    case 'recall-off':
      return `Recall past conversations is turned off on the linked host ${host}.`
  }
}
