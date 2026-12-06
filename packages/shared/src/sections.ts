import type { WorkspaceUiState } from './types/ui'

/**
 * The app's sections, each a list beside its content: the rail's top group is work, in this order. Customize (what
 * agents can use) and Usage sit at its foot with the account controls, since they set up and watch the work rather
 * than hold it.
 */
export const RAIL_SECTIONS = ['ramu', 'threads', 'needs-you', 'pulls', 'issues', 'routines', 'artifacts'] as const
export const SECTIONS = [...RAIL_SECTIONS, 'customize', 'usage'] as const
export type Section = (typeof SECTIONS)[number]

type Sidebar = WorkspaceUiState['sidebar']

/** The section a saved sidebar value belongs to: threads also own the workspace tools and the threads overview. */
export function sectionOf(sidebar: Sidebar): Section {
  switch (sidebar) {
    case 'projects':
    case 'explorer':
    case 'search':
    case 'scm':
    case 'work':
      return 'threads'
    default:
      return sidebar
  }
}

/** The sidebar value that opens a section. Threads opens on its thread list; its overview (`work`) is a row in it. */
export function sectionSidebar(section: Section): Sidebar {
  return section === 'threads' ? 'projects' : section
}

/**
 * Whether the center shows a thread: Threads' open thread or New thread (not its overview), the thread Needs you
 * opened for a request, or a thread opened from Ramu's list or chat (Ramu's chat itself shows when none is). Every
 * other section draws its own center.
 */
export function showsThread(ui: Pick<WorkspaceUiState, 'sidebar' | 'activeTaskId'>, composing: boolean): boolean {
  const section = sectionOf(ui.sidebar)
  if (section === 'needs-you' || section === 'ramu') return !!ui.activeTaskId
  return section === 'threads' && ui.sidebar !== 'work' && (!!ui.activeTaskId || composing)
}

/** ⌘1…⌘9 follow the rail from the top: the seven work sections, then Customize and Usage. */
export function sectionForDigit(digit: number): Section | null {
  return SECTIONS[digit - 1] ?? null
}

/** What ⌘N starts in a section: a topic in Ramu, a routine in Routines, a thread everywhere else. */
export function newActionOf(section: Section): 'topic' | 'routine' | 'thread' {
  return section === 'ramu' ? 'topic' : section === 'routines' ? 'routine' : 'thread'
}

/**
 * The rail's red counts. Only what waits on the person counts, and each thing once (see countBadges): Needs you counts
 * its threads and hosts, and Pull requests the ones waiting on the person that no thread on Needs you holds. Every other
 * section has no badge; its list's group headers carry plain numbers instead.
 */
export function railBadges(counts: { needsYou: number; pullRequestsWaiting: number }): Record<Section, number> {
  const badges = Object.fromEntries(SECTIONS.map((section) => [section, 0])) as Record<Section, number>
  badges['needs-you'] = Math.max(0, counts.needsYou)
  badges.pulls = Math.max(0, counts.pullRequestsWaiting)
  return badges
}
