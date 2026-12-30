import { openPlaces, openSection, type FilledPlace, type OpenPlace } from '@ramu/shared/chat/openPlaces'

/** What a project's or thread's own screen adds to its ⋯ menu, above the actions every list has too. */
export type ScreenMenuAction =
  'find' | 'usage' | 'tool-calls' | 'continue' | 'continue-worktree' | 'continue-host' | 'merge-back' | OpenPlace

/** `open` and `continue` each open from one row, so new places and hosts never lengthen the menu. */
export type ScreenMenuGroup = 'here' | 'open' | 'continue'

export interface ScreenMenuFacts {
  /** This device may only read: its host refuses it files, commands, screens and new threads. */
  viewOnly: boolean
  /** A project, not a thread. */
  project: boolean
  /** What the header has a button for, which the menu does not repeat. */
  header: ReadonlySet<OpenPlace>
  /** The agent has a conversation on its host. */
  started: boolean
  /** The thread is on its host, not only on this phone. */
  onHost: boolean
  /** Its host lets this device use its browser, or has not said. */
  mayBrowse: boolean
  /** The places that hold something. */
  has: ReadonlySet<FilledPlace>
  /** A fork of a thread this phone can name. */
  fork: boolean
  /** It works in the repository's own checkout. */
  ownCheckout: boolean
  /** Another host is online to continue on. */
  otherHosts: boolean
}

/** Used often, so they are rows of the menu itself rather than of Open. */
const DAILY: ReadonlySet<OpenPlace> = new Set(['files', 'terminal'])

const when = <T>(shown: boolean, ...actions: T[]): T[] => (shown ? actions : [])

/**
 * The rows, in order and in sections, for the native menu and the sheet alike. One that cannot be used is left out, and
 * each place is in one spot only: a button of the header, a row of the menu or a row of Open. What the agent runs in
 * the background has its own chip above the message box.
 */
export function screenMenu(facts: ScreenMenuFacts): { group: ScreenMenuGroup; sections: ScreenMenuAction[][] }[] {
  const act = !facts.viewOnly
  const places = openPlaces({
    threads: facts.project,
    files: act,
    // A repository's changes are behind the header's Source Control; a project's are what its agent changed.
    git: true,
    browser: act && facts.onHost && facts.mayBrowse,
    session: facts.started,
    has: facts.has,
  }).filter((place) => !facts.header.has(place))
  const open = places.filter((place) => !DAILY.has(place))
  const groups: { group: ScreenMenuGroup; sections: ScreenMenuAction[][] }[] = [
    { group: 'here', sections: [['find', ...places.filter((place) => DAILY.has(place)), 'usage', 'tool-calls']] },
    {
      group: 'open',
      sections: [
        open.filter((place) => openSection(place) === 'made'),
        open.filter((place) => openSection(place) === 'used'),
      ],
    },
    {
      group: 'continue',
      sections: [
        [
          ...when(act && facts.started && facts.onHost, 'continue' as const),
          ...when(act && facts.started && facts.ownCheckout, 'continue-worktree' as const),
          ...when(act && facts.otherHosts, 'continue-host' as const),
          ...when(act && facts.started && facts.fork, 'merge-back' as const),
        ],
      ],
    },
  ]
  return groups.flatMap(({ group, sections }) => {
    const filled = sections.filter((section) => section.length)
    return filled.length ? [{ group, sections: filled }] : []
  })
}
