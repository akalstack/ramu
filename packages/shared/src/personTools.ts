// What a person who can ask may do with the owner's MCP servers, the same for the host that checks each call and the
// screens that show it.

/** `ask`: each call waits for the owner. `free`: it runs, except what always asks. */
export type PersonToolUse = 'ask' | 'free'

/** One MCP server the owner lets a person use. */
export interface PersonServer {
  /** The connection's id on the host. */
  id: string
  use: PersonToolUse
  /** Under `free`, still asks when a call's tool or values name a lock, door, garage, alarm or camera. */
  careful: boolean
  /** Tools that differ from `use`, by the server's own names. */
  tools: Record<string, PersonToolUse>
}

/** A server the owner can pick for a person, with the tools that are turned on for Ramu's agents. */
export interface PersonServerChoice {
  id: string
  name: string
  tools: PersonToolChoice[]
  /** Turned off, or with no tool on for the agent that answers people: it does nothing for them until that changes. */
  off?: true
}

export interface PersonToolChoice {
  name: string
  /** Waits for the owner whatever they choose: the server says it can destroy something, or wants a person each time. */
  always?: true
  /** Its name says it is about a lock, door, garage, alarm or camera. */
  guarded?: true
}

/** One change to a person's servers. A null `use` takes the server away; a null tool follows the server again. */
export interface PersonServerChange {
  use?: PersonToolUse | null
  careful?: boolean
  tool?: { name: string; use: PersonToolUse | null }
}

/** Who may do what, as the screens name it: the third level is Can ask with servers of its own. */
export type PersonLevel = 'none' | 'can-ask' | 'use-tools'

export const PERSON_LEVELS: readonly { id: PersonLevel; label: string; help: string }[] = [
  { id: 'none', label: 'No access', help: 'Ramu does not answer them.' },
  { id: 'can-ask', label: 'Can ask', help: 'Their own conversation, their files and web search.' },
  { id: 'use-tools', label: 'Can ask and use tools', help: 'The same, plus the MCP servers you pick.' },
]

export const PERSON_USES: readonly { id: PersonToolUse; label: string }[] = [
  { id: 'ask', label: 'Asks me first' },
  { id: 'free', label: 'Works without asking' },
]

export const CAREFUL_LABEL = 'Still ask for locks, doors, garage, alarm and cameras'
export const CAREFUL_HELP =
  'Ramu goes by the names in each call. It can’t tell when a tool hides them, such as one that runs a scene or a number. Set those tools to ask.'

export const levelOf = (person: { access: 'owner' | 'can-ask' | 'none'; servers?: PersonServer[] }): PersonLevel =>
  person.access === 'can-ask' ? (person.servers ? 'use-tools' : 'can-ask') : 'none'

/** What guards a home, in English and Indonesian. Whole words only, so "block" is no lock and "outdoor" no door. */
const GUARDS = new Set(
  [
    'lock locks locked unlock unlocks unlocked unlocking locking deadbolt doorlock smartlock',
    'door doors doorbell gate gates garage garages',
    'alarm alarms siren disarm disarmed arm armed security',
    'camera cameras cam cctv',
    'kunci gembok pintu gerbang pagar garasi sirene keamanan kamera',
  ].flatMap((line) => line.split(' ')),
)

function names(value: unknown, depth = 0): string[] {
  if (typeof value === 'string') return [value]
  if (!value || typeof value !== 'object') return []
  // Deeper than this is taken as naming one: what can't be read is asked about.
  if (depth > 8) return ['lock']
  return Array.isArray(value)
    ? value.flatMap((item) => names(item, depth + 1))
    : Object.entries(value).flatMap(([key, item]) => [key, ...names(item, depth + 1)])
}

/** Whether a tool's name or a call's values name something that guards a home. */
export const guardsHome = (value: unknown): boolean =>
  names(value).some((text) =>
    text
      .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
      .toLowerCase()
      .split(/[^\p{L}]+/u)
      .some((word) => GUARDS.has(word)),
  )

/**
 * How one call by a person is decided. `every` is a call no lasting yes covers. What always asks comes first, then the
 * owner's own choice for the tool, then the server's.
 */
export function personCall(
  server: PersonServer,
  call: {
    tool: string
    args: unknown
    /** Marked destructive, wanting a person, deploying to production, or no longer the tool the owner turned on. */
    always: boolean
  },
): 'runs' | 'asks' | 'asks-every-time' {
  if (call.always) return 'asks-every-time'
  // A yes to a tool covers what its name says, never the lock or door a broad one is pointed at.
  if (server.careful && guardsHome(call.args)) return 'asks-every-time'
  const own = Object.hasOwn(server.tools, call.tool) ? server.tools[call.tool] : undefined
  if (own) return own === 'free' ? 'runs' : 'asks'
  if (server.use === 'ask' || (server.careful && guardsHome(call.tool))) return 'asks'
  return 'runs'
}

/** What a tool does when called with nothing that names a lock or door, for the list the owner sees. */
export const toolUse = (server: PersonServer, tool: PersonToolChoice): PersonToolUse =>
  personCall(server, { tool: tool.name, args: null, always: !!tool.always }) === 'runs' ? 'free' : 'ask'

/** A call's values in plain lines, such as "area: kitchen". */
export function plainValues(args: Record<string, unknown>): string {
  const line = (key: string, value: unknown): string => {
    if (value && typeof value === 'object' && !Array.isArray(value))
      return Object.entries(value)
        .map(([inner, item]) => line(`${key} ${inner}`, item))
        .join('\n')
    const text = Array.isArray(value)
      ? value.map((item) => (item && typeof item === 'object' ? JSON.stringify(item) : String(item))).join(', ')
      : String(value)
    return `${key}: ${text}`
  }
  return Object.entries(args)
    .map(([key, value]) => line(key, value))
    .filter(Boolean)
    .join('\n')
}
