// `ramu://new?prompt=…&project=…` opens New thread with the prompt in the box and the project chosen when one matches.
// Anyone can write such a link (a doc, a README, a chat), so it only fills the box: it never sends, and what it fills
// is bounded and cleaned before any screen sees it.

/** The longest prompt a link fills in. */
export const PROMPT_LINK_MAX = 20_000
/** The longest project name or id a link may give. */
const PROJECT_MAX = 200
/** A full prompt percent-encoded character by character (up to nine characters each), with room for the project. */
const LINK_MAX = PROMPT_LINK_MAX * 9 + 2_000

/** What a prompt link asks for. `project` is a project's id or name, matched by the screen that opens. */
export interface PromptLink {
  prompt: string
  project: string | null
}

// C0 and C1 controls other than tab and line feed, and the bidirectional overrides that can make text read in the box
// differently from what is sent.
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const UNSAFE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F‪-‮⁦-⁩]/g

function clean(text: string, max: number): string {
  let cleaned = text.replace(/\r\n?/g, '\n').replace(UNSAFE, '').trim().slice(0, max)
  // A cut through a surrogate pair would leave half a character.
  if (/[\uD800-\uDBFF]$/.test(cleaned)) cleaned = cleaned.slice(0, -1)
  return cleaned.trimEnd()
}

type Param = string | readonly string[] | null | undefined
// A router hands a repeated parameter over as a list; the first counts.
const first = (param: Param): string => (typeof param === 'string' ? param : (param?.[0] ?? ''))

/** A prompt link's parameters as a router hands them over, bounded and cleaned. */
export function promptLinkFrom(params: { prompt?: Param; project?: Param }): PromptLink {
  const project = clean(first(params.project), PROJECT_MAX).replace(/\s+/g, ' ')
  return { prompt: clean(first(params.prompt), PROMPT_LINK_MAX), project: project || null }
}

const decode = (part: string): string | null => {
  try {
    return decodeURIComponent(part.replace(/\+/g, ' '))
  } catch {
    // A malformed percent escape is not a link.
    return null
  }
}

/** A `ramu://new` link, or null for any other text or a malformed one. */
export function parsePromptLink(link: string): PromptLink | null {
  if (link.length > LINK_MAX) return null
  const match = /^ramu:\/\/new\/?(?:\?([^#]*))?(?:#.*)?$/i.exec(link.trim())
  if (!match) return null
  const params = new Map<string, string>()
  for (const pair of (match[1] ?? '').split('&')) {
    if (!pair) continue
    const split = pair.indexOf('=')
    const key = decode(split === -1 ? pair : pair.slice(0, split))
    const value = decode(split === -1 ? '' : pair.slice(split + 1))
    if (key === null || value === null) return null
    if (!params.has(key)) params.set(key, value)
  }
  return promptLinkFrom({ prompt: params.get('prompt'), project: params.get('project') })
}

/**
 * The project a link names among one host's projects: by id, else by name, else by one of its other names, ignoring
 * case. `idOf` reads the id the host knows a project by, where an app keys projects differently.
 */
export function promptLinkProject<T extends { id: string; name: string; aliases?: string[] }>(
  projects: readonly T[],
  named: string | null,
  idOf: (project: T) => string = (project) => project.id,
): T | undefined {
  if (!named) return undefined
  const folded = named.toLocaleLowerCase()
  return (
    projects.find((project) => idOf(project) === named) ??
    projects.find((project) => project.name.toLocaleLowerCase() === folded) ??
    projects.find((project) => project.aliases?.some((alias) => alias.toLocaleLowerCase() === folded))
  )
}

/** The box once a link fills it: the link's prompt above whatever was being written, so no draft is lost. */
export function prefillPrompt(draft: string, prompt: string): string {
  if (!prompt || draft.includes(prompt)) return draft
  return draft.trim() ? `${prompt}\n\n${draft}` : prompt
}
