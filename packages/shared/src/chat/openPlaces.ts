/**
 * What a project or thread can open beside its conversation, in the one order both apps show it: the desktop's start
 * list and `+` menu, and Open in the phone's ⋯ menu. First what the work made, then what it works with.
 */
export const OPEN_SECTIONS = {
  made: ['threads', 'pulls', 'changes', 'outputs', 'agents', 'routines', 'sources'],
  used: ['files', 'terminal', 'browser', 'computer', 'device', 'aside'],
} as const
export type OpenSection = keyof typeof OPEN_SECTIONS
export type OpenPlace = (typeof OPEN_SECTIONS)[OpenSection][number]

export const OPEN_PLACES: readonly OpenPlace[] = [...OPEN_SECTIONS.made, ...OPEN_SECTIONS.used]

/** The section a place is listed in. */
export const openSection = (place: OpenPlace): OpenSection =>
  (OPEN_SECTIONS.made as readonly OpenPlace[]).includes(place) ? 'made' : 'used'

/** Each place's name, for `t()`. */
export const OPEN_PLACE_LABELS: Record<OpenPlace, string> = {
  threads: 'Threads',
  pulls: 'Pull requests',
  changes: 'Changes',
  outputs: 'Artifacts',
  agents: 'Agents',
  routines: 'Routines',
  sources: 'Sources',
  files: 'Files',
  terminal: 'Terminal',
  browser: 'Browser',
  computer: 'Computer',
  device: 'Test device',
  aside: 'Side questions',
}

/** The places listed only once they hold something. */
export type FilledPlace = Extract<OpenPlace, 'pulls' | 'outputs' | 'agents' | 'routines'>

export interface OpenPlaceFacts {
  /** A project with threads to list. */
  threads: boolean
  /** This device may read files and run commands here; a view-only one is refused both, and every screen. */
  files: boolean
  /** Its folder is under Git, or it is a project, whose Changes picks a repository. */
  git: boolean
  /** This device may use the browser of the thread's host. */
  browser: boolean
  /** The conversation has begun, which its screens, sources and side questions belong to. */
  session: boolean
  has: ReadonlySet<FilledPlace>
}

/** The places that can open in this conversation, in order; one that cannot is left out. */
export function openPlaces(can: OpenPlaceFacts): OpenPlace[] {
  const open: Record<OpenPlace, boolean> = {
    threads: can.threads,
    pulls: can.has.has('pulls'),
    changes: can.files && can.git,
    outputs: can.has.has('outputs'),
    agents: can.has.has('agents'),
    routines: can.has.has('routines'),
    sources: can.session,
    files: can.files,
    terminal: can.files,
    browser: can.browser,
    computer: can.session && can.files,
    device: can.session && can.files,
    aside: can.session,
  }
  return OPEN_PLACES.filter((place) => open[place])
}
