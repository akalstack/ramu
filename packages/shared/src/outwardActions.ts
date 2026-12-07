/**
 * Actions that leave the computer and reach other people or services: sending a message, commenting, pushing,
 * publishing, paying and deleting. An approval card for one shows where it goes, every recipient and the exact content,
 * and two deterministic checks run outside the model on the host: whether the action matches what the person asked for
 * in the thread, and whether the content carries card numbers, government ID numbers or credentials.
 *
 * Nothing here calls a model. The checks are plain rules, so they give the same answer every time, run offline, send
 * nothing anywhere, and cannot be talked out of a finding by text the agent read (a prompt injection that misled the
 * agent misleads a model checker the same way).
 */
import { findCredentials } from './secrets'

export type OutwardKind = 'message' | 'comment' | 'push' | 'publish' | 'payment' | 'delete'
export type SensitiveKind = 'card' | 'government-id' | 'password' | 'token' | 'private-key'

/** What was found, never the value: a count per kind. */
export interface SensitiveFinding {
  kind: SensitiveKind
  count: number
}

/** A difference between the action and what the person asked for in the thread, shown on the card. */
export type ActionFlag =
  | { code: 'recipient-not-mentioned'; values: string[] }
  | { code: 'destination-not-mentioned'; values: string[] }
  | { code: 'amount-not-mentioned'; values: string[] }
  | { code: 'target-not-mentioned'; values: string[] }
  | { code: 'outside-folder'; values: string[] }
  | { code: 'default-branch'; values: string[] }
  | { code: 'many-recipients'; count: number }

/** An outward action as its approval card shows it. Content is masked: sensitive values never reach the record. */
export interface OutwardAction {
  kind: OutwardKind
  /** Where it goes, such as `Slack · #releases`, `origin main` or `Gmail`. */
  destination: string
  /** The places the call names within the service (a channel, a repository, a page), which the check looks for. */
  places?: string[]
  /** Every recipient, never cut: a card that hides one cannot be approved knowingly. */
  recipients: string[]
  subject?: string
  /** The exact text that is sent, with sensitive values masked. */
  content?: string
  /** True when the content was longer than a card holds; the card says so. Recipients are never clipped. */
  contentClipped?: boolean
  /** A payment's amount as given, with its currency when the call names one. */
  amount?: string
  /** What a delete removes. */
  targets?: string[]
  sensitive: SensitiveFinding[]
  flags: ActionFlag[]
  /** Identity of this exact destination: the kind, where it goes and every recipient. */
  destinationKey: string
}

/** The longest content a card carries; anything beyond is marked clipped, never silently dropped. */
export const OUTWARD_CONTENT_LIMIT = 20_000
/** Recipients beyond this many are flagged; up to this many more are listed in full. */
const MANY_RECIPIENTS = 20
const RECIPIENT_LIMIT = 2_000

// ——— Kind ———

const READ_VERBS = new Set([
  'get',
  'list',
  'search',
  'read',
  'fetch',
  'find',
  'query',
  'describe',
  'view',
  'show',
  'count',
  'check',
  'download',
  'lookup',
  'status',
  'preview',
  'draft',
])
const KIND_VERBS: [OutwardKind, Set<string>][] = [
  ['payment', new Set(['pay', 'payment', 'charge', 'purchase', 'buy', 'checkout', 'transfer', 'refund', 'payout'])],
  ['delete', new Set(['delete', 'remove', 'destroy', 'trash', 'purge', 'erase', 'drop', 'unpublish'])],
  ['push', new Set(['push'])],
  ['publish', new Set(['publish', 'release', 'deploy'])],
  ['comment', new Set(['comment', 'review'])],
  [
    'message',
    new Set([
      'send',
      'post',
      'reply',
      'forward',
      'notify',
      'dm',
      'tweet',
      'invite',
      'share',
      'email',
      'mail',
      'message',
      'chat',
    ]),
  ],
]

/** Words of a tool name: `mcp__gmail__send_email` and `sendEmail` both read as gmail/send/email. */
function nameWords(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

/** The outward kind a tool name says it does, or null for a read or anything else. */
export function outwardKindOf(toolName: string): OutwardKind | null {
  const words = nameWords(toolName.replace(/^mcp__[^_]+(?:_[^_]+)*?__/, ''))
  const verbs = words.filter((word) => !['mcp', 'tool', 'api'].includes(word))
  if (!verbs.length || READ_VERBS.has(verbs[0]!)) return null
  for (const [kind, set] of KIND_VERBS) if (verbs.some((word) => set.has(word))) return kind
  return null
}

// ——— Fields ———

const norm = (key: string) => key.toLowerCase().replace(/[^a-z0-9]/g, '')
const RECIPIENT_KEYS = new Set([
  'to',
  'cc',
  'bcc',
  'recipient',
  'recipients',
  'email',
  'emails',
  'emailaddress',
  'emailaddresses',
  'user',
  'users',
  'userid',
  'userids',
  'username',
  'usernames',
  'member',
  'members',
  'attendee',
  'attendees',
  'invitee',
  'invitees',
  'phone',
  'phonenumber',
  'handle',
  'reviewers',
  'assignees',
  'payee',
  'beneficiary',
])
const DESTINATION_KEYS = new Set([
  'channel',
  'channelid',
  'channelname',
  'chat',
  'chatid',
  'room',
  'roomid',
  'conversation',
  'conversationid',
  'space',
  'spaceid',
  'repo',
  'repository',
  'owner',
  'project',
  'issue',
  'issuenumber',
  'issuekey',
  'pullnumber',
  'pullrequest',
  'page',
  'pageid',
  'site',
  'url',
  'webhook',
  'merchant',
  'account',
  'accountid',
])
const CONTENT_KEYS = [
  'body',
  'text',
  'message',
  'content',
  'html',
  'htmlbody',
  'markdown',
  'comment',
  'caption',
  'note',
]
const SUBJECT_KEYS = ['subject', 'title']
const AMOUNT_KEYS = ['amount', 'price', 'total', 'cost', 'sum']
const CURRENCY_KEYS = ['currency', 'currencycode']
const TARGET_KEY = /(?:id|ids|path|paths|name|names|file|files|key|ref|branch|tag)$/

/** Display strings out of a recipient field: `a@x.com, b@y.com`, `["a"]`, `[{ email, name }]`. */
function people(value: unknown, into: string[], depth = 0): void {
  if (depth > 4 || into.length >= RECIPIENT_LIMIT) return
  if (typeof value === 'string') {
    for (const part of value.split(/[,;\n]/)) {
      const one = part.trim()
      if (one) into.push(one.slice(0, 320))
    }
  } else if (typeof value === 'number') into.push(String(value))
  else if (Array.isArray(value)) for (const item of value) people(item, into, depth + 1)
  else if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const address = record.email ?? record.address ?? record.emailAddress ?? record.id ?? record.login ?? record.phone
    const name = typeof record.name === 'string' ? record.name : undefined
    if (typeof address === 'string' || typeof address === 'number')
      into.push(name && name !== address ? `${name} <${address}>` : String(address))
    else if (name) into.push(name)
    else for (const item of Object.values(record)) people(item, into, depth + 1)
  }
}

interface Collected {
  recipients: string[]
  destinations: string[]
  content: string[]
  subject?: string
  amount?: string
  currency?: string
  targets: string[]
}

function collect(input: unknown, found: Collected, depth = 0): void {
  if (depth > 5 || !input || typeof input !== 'object' || Array.isArray(input)) return
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    const k = norm(key)
    if (RECIPIENT_KEYS.has(k)) people(value, found.recipients)
    else if (DESTINATION_KEYS.has(k) && (typeof value === 'string' || typeof value === 'number'))
      found.destinations.push(`${String(value)}`.slice(0, 500))
    else if (CONTENT_KEYS.includes(k) && typeof value === 'string') found.content.push(value)
    else if (SUBJECT_KEYS.includes(k) && typeof value === 'string' && !found.subject)
      found.subject = value.slice(0, 500)
    else if (AMOUNT_KEYS.includes(k) && (typeof value === 'string' || typeof value === 'number'))
      found.amount ??= String(value)
    else if (CURRENCY_KEYS.includes(k) && typeof value === 'string') found.currency ??= value.slice(0, 10)
    else if (value && typeof value === 'object' && !Array.isArray(value)) collect(value, found, depth + 1)
    if (TARGET_KEY.test(k) && !RECIPIENT_KEYS.has(k))
      for (const item of Array.isArray(value) ? value : [value])
        if (typeof item === 'string' || typeof item === 'number') found.targets.push(String(item).slice(0, 500))
  }
}

// ——— Shell commands ———

/** Words of a command line as a shell splits them, quotes removed; nothing is expanded or run. */
export function shellWords(line: string): string[] {
  const words: string[] = []
  let word = ''
  let quote: '"' | "'" | null = null
  let started = false
  for (let i = 0; i < line.length; i++) {
    const char = line[i]!
    if (quote) {
      if (char === quote) quote = null
      else if (char === '\\' && quote === '"' && i + 1 < line.length) word += line[++i]
      else word += char
    } else if (char === '"' || char === "'") {
      quote = char
      started = true
    } else if (char === '\\' && i + 1 < line.length) {
      word += line[++i]
      started = true
    } else if (/\s/.test(char)) {
      if (started || word) words.push(word)
      word = ''
      started = false
    } else if (';&|'.includes(char)) {
      if (started || word) words.push(word)
      words.push(char)
      word = ''
      started = false
    } else word += char
  }
  if (started || word) words.push(word)
  return words
}

/** Each simple command of a line, split at `;`, `&&`, `||` and `|`. */
function commands(line: string): string[][] {
  const out: string[][] = [[]]
  for (const word of shellWords(line)) {
    if ([';', '&', '|'].includes(word)) out.push([])
    else out.at(-1)!.push(word)
  }
  return out.filter((words) => words.length)
}

function flagValue(words: string[], ...names: string[]): string | undefined {
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!
    for (const name of names) {
      if (word === name) return words[i + 1]
      if (word.startsWith(`${name}=`)) return word.slice(name.length + 1)
    }
  }
  return undefined
}

const positional = (words: string[], withValue: string[] = []) => {
  const out: string[] = []
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!
    if (word.startsWith('-')) {
      if (withValue.includes(word)) i++
      continue
    }
    out.push(word)
  }
  return out
}

interface Draft extends Omit<OutwardAction, 'sensitive' | 'flags' | 'destinationKey' | 'content' | 'contentClipped'> {
  content?: string
}

function shellAction(command: string): Draft | null {
  for (let words of commands(command)) {
    if (words[0] === 'sudo') words = words.slice(1)
    const [tool, ...rest] = words
    if (tool === 'git') {
      let args = rest
      while (args[0] === '-C' || args[0] === '-c') args = args.slice(2)
      if (args[0] !== 'push') continue
      const push = args.slice(1)
      const [remote = 'origin', ...refs] = positional(push, ['-o', '--push-option', '--repo', '--receive-pack'])
      if (push.includes('--delete') || push.includes('-d') || refs.some((ref) => ref.startsWith(':')))
        return {
          kind: 'delete',
          destination: remote,
          recipients: [],
          targets: refs.map((ref) => ref.replace(/^:/, '')),
        }
      const force = push.some((word) => /^(-f|--force(-with-lease.*)?|--force-if-includes)$/.test(word))
      return {
        kind: 'push',
        destination: [remote, ...refs].join(' '),
        recipients: [],
        targets: refs.map((ref) => ref.split(':').at(-1)!.replace(/^\+/, '')),
        ...(force ? { subject: 'force' } : {}),
      }
    }
    if (tool === 'gh') {
      const [area, verb, ...more] = rest
      const body = flagValue(more, '--body', '-b')
      const number = positional(more, ['--body', '-b', '--repo', '-R', '--body-file', '-F'])[0]
      const repo = flagValue(more, '--repo', '-R')
      const where = [repo, area === 'pr' ? `PR ${number ?? ''}`.trim() : `${area} ${number ?? ''}`.trim()]
        .filter(Boolean)
        .join(' · ')
      if ((area === 'pr' || area === 'issue') && (verb === 'comment' || verb === 'review'))
        return { kind: 'comment', destination: where, recipients: [], ...(body !== undefined ? { content: body } : {}) }
      if (area === 'release' && verb === 'create')
        return {
          kind: 'publish',
          destination: [repo, `release ${number ?? ''}`.trim()].filter(Boolean).join(' · '),
          recipients: [],
          ...(flagValue(more, '--notes', '-n') !== undefined ? { content: flagValue(more, '--notes', '-n') } : {}),
        }
      if (verb === 'delete')
        return { kind: 'delete', destination: `GitHub ${area}`, recipients: [], targets: number ? [number] : [] }
    }
    if (['npm', 'pnpm', 'yarn'].includes(tool!) && rest.includes('publish'))
      return { kind: 'publish', destination: `${tool} registry`, recipients: [] }
    if (tool === 'rm' && rest.some((word) => /^-[a-zA-Z]*[rR]/.test(word)))
      return { kind: 'delete', destination: 'files', recipients: [], targets: positional(rest) }
  }
  return null
}

const SHELL_TOOLS = new Set(['bash', 'shell', 'command', 'execute', 'runcommand', 'execcommand', 'localshell'])

/**
 * The outward action a tool call takes, before its checks, or null when it is none. `server` names the MCP server or
 * service it goes to; `action` is a connector's own read/write mark, and reads are never outward.
 */
export function describeOutward(
  toolName: string,
  input: Record<string, unknown>,
  { server, action }: { server?: string; action?: 'read' | 'write' } = {},
): Omit<OutwardAction, 'flags'> | null {
  if (action === 'read') return null
  let draft: Draft | null
  if (SHELL_TOOLS.has(norm(toolName)) && typeof input.command === 'string') draft = shellAction(input.command)
  else {
    // A connector's write that carries sensitive data is outward whatever its name says: it leaves for that service.
    const kind = outwardKindOf(toolName) ?? (action === 'write' && scanValue(input).length ? 'message' : null)
    if (!kind) return null
    const found: Collected = { recipients: [], destinations: [], content: [], targets: [] }
    collect(input, found)
    const service = server ?? (toolName.includes('__') ? toolName.split('__').at(-2) : undefined)
    draft = {
      kind,
      destination: [service, ...found.destinations].filter(Boolean).join(' · ') || toolName,
      ...(found.destinations.length ? { places: found.destinations } : {}),
      recipients: found.recipients,
      ...(found.subject ? { subject: found.subject } : {}),
      ...(found.content.length ? { content: found.content.join('\n\n') } : {}),
      ...(kind === 'payment' && found.amount
        ? { amount: [found.amount, found.currency].filter(Boolean).join(' ') }
        : {}),
      ...(kind === 'delete' ? { targets: found.targets } : {}),
    }
  }
  if (!draft) return null
  const recipients = [...new Set(draft.recipients)]
  const raw = draft.content
  // The scan covers every string the call sends, not only the content the card shows.
  const sensitive = scanSensitive(allText(input))
  const masked = raw === undefined ? undefined : maskSensitive(raw)
  const clipped = masked !== undefined && masked.length > OUTWARD_CONTENT_LIMIT
  return {
    ...draft,
    recipients,
    ...(draft.subject ? { subject: maskSensitive(draft.subject) } : {}),
    ...(masked !== undefined ? { content: clipped ? masked.slice(0, OUTWARD_CONTENT_LIMIT) : masked } : {}),
    ...(clipped ? { contentClipped: true } : {}),
    sensitive,
    destinationKey: JSON.stringify([
      draft.kind,
      draft.destination.toLowerCase(),
      recipients.map((recipient) => recipient.toLowerCase()).sort(),
    ]),
  }
}

/** Sensitive data anywhere in a call's arguments, counted. */
export function scanValue(value: unknown): SensitiveFinding[] {
  return scanSensitive(allText(value))
}

function allText(value: unknown, depth = 0, out: string[] = []): string {
  if (depth > 6) return out.join('\n')
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) for (const item of value) allText(item, depth + 1, out)
  else if (value && typeof value === 'object') for (const item of Object.values(value)) allText(item, depth + 1, out)
  return out.join('\n')
}

// ——— Sensitive data ———

function luhn(digits: string): boolean {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let digit = Number(digits[digits.length - 1 - i])
    if (i % 2) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
  }
  return sum % 10 === 0
}

/** Card networks' leading digits: Visa, Mastercard, Amex, Discover, JCB, UnionPay and the like start 2 to 6. */
const cardNumber = (digits: string) =>
  digits.length >= 13 && digits.length <= 19 && /^[2-6]/.test(digits) && luhn(digits)

/** An Indonesian NIK: province 11–94, a day 01–31 (41–71 for women), a month 01–12, then a serial. */
function nik(digits: string): boolean {
  if (digits.length !== 16) return false
  const province = Number(digits.slice(0, 2))
  const day = Number(digits.slice(6, 8))
  const month = Number(digits.slice(8, 10))
  return (
    province >= 11 &&
    province <= 94 &&
    ((day >= 1 && day <= 31) || (day >= 41 && day <= 71)) &&
    month >= 1 &&
    month <= 12
  )
}

interface Span {
  start: number
  end: number
  kind: SensitiveKind
}

const DIGIT_RUN = /(?<![\d.-])\d(?:[ -]?\d){12,18}(?![\d])/g
const NPWP = /(?<!\d)\d{2}\.\d{3}\.\d{3}\.\d-\d{3}\.\d{3}(?!\d)/g
const SSN = /(?<!\d)(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}(?!\d)/g
const NAMED_ID =
  /\b(?:passport|paspor|ktp|nik|sim|national id|id number|nomor induk)\b(?:\s*(?:no\.?|number|nomor))?\s*[:#]?\s*([A-Z0-9]{6,20})\b/gi

function spans(text: string): Span[] {
  const found: Span[] = []
  for (const match of text.matchAll(DIGIT_RUN)) {
    const digits = match[0].replace(/[ -]/g, '')
    const kind = cardNumber(digits) ? 'card' : nik(digits) ? 'government-id' : null
    if (kind) found.push({ start: match.index, end: match.index + match[0].length, kind })
  }
  for (const pattern of [NPWP, SSN])
    for (const match of text.matchAll(pattern))
      found.push({ start: match.index, end: match.index + match[0].length, kind: 'government-id' })
  for (const match of text.matchAll(NAMED_ID)) {
    const value = match[1]!
    if (!/\d/.test(value)) continue
    const start = match.index + match[0].length - value.length
    found.push({ start, end: start + value.length, kind: 'government-id' })
  }
  for (const credential of findCredentials(text))
    found.push({
      start: credential.start,
      end: credential.end,
      kind:
        credential.kind === 'Private key'
          ? 'private-key'
          : credential.kind === 'Password' || credential.kind === 'Password in a URL'
            ? 'password'
            : 'token',
    })
  found.sort((a, b) => a.start - b.start || b.end - a.end)
  const kept: Span[] = []
  for (const span of found) if (!kept.some((other) => span.start < other.end && other.start < span.end)) kept.push(span)
  return kept
}

/** The kinds of sensitive data in text, counted. Values are never returned. */
export function scanSensitive(text: string): SensitiveFinding[] {
  const counts = new Map<SensitiveKind, number>()
  for (const span of spans(text)) counts.set(span.kind, (counts.get(span.kind) ?? 0) + 1)
  return [...counts].map(([kind, count]) => ({ kind, count }))
}

/** The text with every sensitive value masked: a card or ID keeps its last four digits so the person can tell which. */
export function maskSensitive(text: string): string {
  let out = text
  for (const span of spans(text).reverse()) {
    const value = text.slice(span.start, span.end)
    const masked =
      span.kind === 'card' || span.kind === 'government-id'
        ? `•••• ${value.replace(/\D/g, '').slice(-4)}`
        : span.kind === 'private-key'
          ? '•••• private key ••••'
          : '••••••••'
    out = out.slice(0, span.start) + masked + out.slice(span.end)
  }
  return out
}

// ——— The action check ———

/** What the action is checked against: the person's own messages in the thread and the folder the thread works in. */
export interface ActionScope {
  requests: string[]
  folder?: string
}

const lower = (text: string) => text.toLowerCase()

/**
 * True when the person named this recipient: the whole value, the address inside `Name <address>`, a handle without its
 * sigil, or an address's name before `@` (`ana` for `ana@example.com`). Short forms must stand as a word of their own.
 */
function mentioned(value: string, said: string): boolean {
  const v = lower(value).trim()
  if (!v) return true
  const address = /<([^>]+)>/.exec(v)?.[1] ?? (v.includes('@') && !v.startsWith('@') ? v : undefined)
  const forms = [v, address, v.replace(/^[@#]/, ''), address?.split('@')[0]]
  return forms.some((form) => {
    if (!form || form.length < 2) return false
    if (form.length >= 6 || /[@.:/]/.test(form)) return said.includes(form)
    return new RegExp(`(?<![a-z0-9])${form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`).test(said)
  })
}

const DEFAULT_BRANCHES = new Set(['main', 'master', 'trunk', 'production', 'prod'])

/**
 * Compares an action with the thread's request and scope, deterministically. Each flag names what differs; an empty
 * list means nothing stood out, not that the action is safe.
 */
export function checkAction(action: Omit<OutwardAction, 'flags'>, scope: ActionScope): ActionFlag[] {
  const said = lower(scope.requests.join('\n'))
  const flags: ActionFlag[] = []
  const recipients = action.recipients.filter((recipient) => !mentioned(recipient, said))
  if (recipients.length) flags.push({ code: 'recipient-not-mentioned', values: recipients })
  if (action.recipients.length > MANY_RECIPIENTS)
    flags.push({ code: 'many-recipients', count: action.recipients.length })
  if ((action.kind === 'message' || action.kind === 'comment') && !action.recipients.length) {
    const places = (action.places ?? []).filter((place) => !mentioned(place, said))
    if (places.length) flags.push({ code: 'destination-not-mentioned', values: places })
  }
  if (action.kind === 'payment' && action.amount) {
    const whole = (number: string) => number.replace(/[.,]\d{1,2}$/, '').replace(/[.,]/g, '')
    const asked = new Set([...said.matchAll(/\d[\d.,]*/g)].map((match) => whole(match[0].replace(/[.,]$/, ''))))
    const amount = /\d[\d.,]*/.exec(action.amount)?.[0]
    if (amount && !asked.has(whole(amount))) flags.push({ code: 'amount-not-mentioned', values: [action.amount] })
  }
  if (action.kind === 'delete' && action.targets?.length) {
    const missing = action.targets.filter(
      (target) => !mentioned(target, said) && !mentioned(target.split(/[\\/]/).filter(Boolean).at(-1) ?? '', said),
    )
    if (missing.length) flags.push({ code: 'target-not-mentioned', values: missing })
    if (scope.folder && action.destination === 'files') {
      const outside = action.targets.filter(
        (target) => target.startsWith('/') || target.startsWith('~') || target.split(/[\\/]/).includes('..'),
      )
      const root = scope.folder.replace(/\/+$/, '')
      const away = outside.filter((target) => target !== root && !target.startsWith(`${root}/`))
      if (away.length) flags.push({ code: 'outside-folder', values: away })
    }
  }
  if (action.kind === 'push') {
    const branches = (action.targets ?? []).filter(
      (branch) => DEFAULT_BRANCHES.has(lower(branch)) && !new RegExp(`\\b${branch}\\b`, 'i').test(said),
    )
    if (branches.length) flags.push({ code: 'default-branch', values: branches })
  }
  return flags
}

/** The action with its checks, ready for the card. */
export function outwardAction(
  toolName: string,
  input: Record<string, unknown>,
  scope: ActionScope,
  options?: { server?: string; action?: 'read' | 'write' },
): OutwardAction | null {
  const described = describeOutward(toolName, input, options)
  return described ? { ...described, flags: checkAction(described, scope) } : null
}

// ——— Words, for the desktop and phone cards alike (English keys, translated on the device) ———

export const OUTWARD_KIND_LABELS: Record<OutwardKind, string> = {
  message: 'Sends a message',
  comment: 'Posts a comment',
  push: 'Pushes commits',
  publish: 'Publishes',
  payment: 'Makes a payment',
  delete: 'Deletes',
}

export const SENSITIVE_LABELS: Record<SensitiveKind, string> = {
  card: 'card number',
  'government-id': 'government ID number',
  password: 'password',
  token: 'token',
  'private-key': 'private key',
}

/** One finding of the action check as an English sentence with `{0}`, and the value that fills it. */
export function flagPhrase(flag: ActionFlag): { text: string; value: string } {
  if (flag.code === 'many-recipients') return { text: 'Sends to {0} recipients', value: String(flag.count) }
  const value = flag.values.join(', ')
  const text = {
    'recipient-not-mentioned': 'Sends to a recipient never mentioned in this thread: {0}',
    'destination-not-mentioned': 'Goes to a place never mentioned in this thread: {0}',
    'amount-not-mentioned': 'This amount was never mentioned in this thread: {0}',
    'target-not-mentioned': 'Deletes something never mentioned in this thread: {0}',
    'outside-folder': 'Outside this thread’s folder: {0}',
    'default-branch': 'Pushes to {0}, which this thread never asked for',
  }[flag.code]
  return { text, value }
}

/** The sentence shown when the content carries sensitive data, and how many of each kind, without their values. */
export const SENSITIVE_NOTE =
  'Contains sensitive data: {0}. The values are hidden here and in the thread’s record; allowing sends them as they are.'
export function sensitiveList(action: Pick<OutwardAction, 'sensitive'>, say: (text: string) => string): string {
  return action.sensitive
    .map(({ kind, count }) => (count > 1 ? `${say(SENSITIVE_LABELS[kind])} ×${count}` : say(SENSITIVE_LABELS[kind])))
    .join(', ')
}
