// Auto's 'Choose a repository' list survives a restart with the draft it was asked for. It is stored per host next to the
// draft and only restored for the exact prompt and while its projects still exist; restoring never creates work, the
// person still chooses and the destination is revalidated when they do.
export interface RouteCandidate {
  projectId: string
  reason: string
  /** One of those that may all need changes, which can start as one project. */
  together?: boolean
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const KEY = 'ramu.route-choice.new'
const MAX_AGE_MS = 24 * 60 * 60 * 1000
const MAX_CANDIDATES = 100

export function saveRouteChoice(
  store: Store | null,
  prompt: string,
  candidates: readonly RouteCandidate[] | null,
  now = Date.now(),
  /** The message as it goes to the agent, when more goes along than the box shows. */
  whole?: string,
): void {
  try {
    if (!store) return
    if (!candidates?.length || !prompt.trim()) store.removeItem(KEY)
    else
      store.setItem(
        KEY,
        JSON.stringify({ version: 1, prompt, at: now, candidates: candidates.slice(0, MAX_CANDIDATES), whole }),
      )
  } catch {}
}

/** The message to send for the saved choices, when more goes along than `prompt` shows. */
export function routeWhole(store: Store | null, prompt: string): string | undefined {
  try {
    const data = JSON.parse(store?.getItem(KEY) ?? 'null') as { prompt?: unknown; whole?: unknown } | null
    return data?.prompt === prompt && typeof data.whole === 'string' ? data.whole : undefined
  } catch {
    return undefined
  }
}

export function loadRouteChoice(
  store: Store | null,
  prompt: string,
  eligible: readonly string[],
  now = Date.now(),
): RouteCandidate[] | null {
  try {
    const raw = store?.getItem(KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as { version?: unknown; prompt?: unknown; at?: unknown; candidates?: unknown }
    if (
      data.version !== 1 ||
      data.prompt !== prompt ||
      typeof data.at !== 'number' ||
      now - data.at > MAX_AGE_MS ||
      !Array.isArray(data.candidates)
    ) {
      store?.removeItem(KEY)
      return null
    }
    const candidates = data.candidates.filter(
      (c): c is RouteCandidate =>
        !!c &&
        typeof c.projectId === 'string' &&
        eligible.includes(c.projectId) &&
        typeof c.reason === 'string' &&
        c.reason.length <= 1000,
    )
    return candidates.length ? candidates : null
  } catch {
    return null
  }
}
