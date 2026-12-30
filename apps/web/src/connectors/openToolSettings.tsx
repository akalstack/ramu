import { useCallback, useEffect, useState } from 'react'
import { closeOverlays } from '../workspace/navigateEvent'

export type ToolSettingsSection = 'browse' | 'connectors' | 'skills' | 'mcp' | 'memory'

/** Asks the Customize place, when it is mounted, to open on a target. */
const IN_CUSTOMIZE_EVENT = 'ramu:tool-settings-target'
/**
 * What a link to Connectors, MCP servers, Skills or Memory asks for: a section, and optionally one built-in connector,
 * MCP server, skill or memory in it opened on its details.
 */
export interface ToolSettingsTarget {
  section: ToolSettingsSection
  /** A built-in connector's id in Connectors, an MCP connection's in MCP servers, a skill's in Skills or a note's in Memory. */
  item?: string
  /** The host the link is about; without one, Customize stays on the host it shows, or opens on the one last chosen. */
  host?: string
  /** A connector to add, in Connectors, opened on its sign-in: one built into Ramu or one a plugin added. */
  addConnector?: string
  /** A recommended MCP server to add, in MCP servers, opened on its add screen. */
  addServer?: string
  /** A plugin to open, in Browse: its details when installed, else its permission screen. */
  plugin?: string
  /** A skills.sh skill to open the install review of, in Skills, for one project when `projectId` is set. */
  installSkill?: { source: string; skill: string; projectId?: string }
}

/** What links and settings search call the memory list, which was a part of Settings → Memory and learning. */
const SAVED_MEMORIES = 'Saved memories'

// The target asked for before the place was first shown; it takes it when it mounts.
let pending: ToolSettingsTarget | null = null

/**
 * The Customize section a Settings link names, or null for any other Settings section. Connectors, MCP servers and
 * Skills were Settings sections, and links, saved commands, search results and the phone's shared menu still name
 * them so: `connectors` with the target "MCP servers" is the MCP servers search result. Memory is still a Settings
 * section, for its switches; only a link to its "Saved memories" is the list here.
 */
export function toolPageOf(section: string | undefined, target?: string): ToolSettingsSection | null {
  if (section === 'connectors') return target === 'MCP servers' ? 'mcp' : 'connectors'
  if (section === 'memory') return target === SAVED_MEMORIES ? 'memory' : null
  return section === 'skills' || section === 'mcp' || section === 'browse' ? section : null
}

/**
 * Opens the Customize place on the section that holds a target: Connectors, MCP servers, Skills or Memory, closing
 * what is drawn over it. The section takes the target when the place is already mounted, or as it first opens.
 */
function show(target: ToolSettingsTarget) {
  pending = target
  closeOverlays()
  window.dispatchEvent(new CustomEvent('ramu:section', { detail: 'customize' }))
  window.dispatchEvent(new CustomEvent<ToolSettingsTarget>(IN_CUSTOMIZE_EVENT, { detail: target }))
}

/**
 * The target asked for one of `sections` that has not been answered yet: the one waiting when the place first opened,
 * or the latest asked for after. A new object each time, so asking for the same one again reopens it. Call `taken`
 * once it is showing: the place stays mounted while the person is elsewhere, so a target kept here would open again
 * what they closed.
 */
export function useToolSettingsTarget(
  sections: readonly ToolSettingsSection[],
): [target: ToolSettingsTarget | null, taken: () => void] {
  const [target, setTarget] = useState<ToolSettingsTarget | null>(() =>
    pending && sections.includes(pending.section) ? { ...pending } : null,
  )
  const key = sections.join(' ')
  useEffect(() => {
    // Taken once it is showing, so a later visit opens on the section's own start.
    if (pending && key.split(' ').includes(pending.section)) pending = null
    const take = (event: Event) => {
      const next = (event as CustomEvent<ToolSettingsTarget | undefined>).detail
      if (!next || !key.split(' ').includes(next.section)) return
      pending = null
      setTarget({ ...next })
    }
    window.addEventListener(IN_CUSTOMIZE_EVENT, take)
    return () => window.removeEventListener(IN_CUSTOMIZE_EVENT, take)
  }, [key])
  const taken = useCallback(() => setTarget(null), [])
  return [target, taken]
}

/** Opens Connectors on a built-in connector's sign-in, adding it first when it is not added yet. */
export function addConnector(name: string, host?: string) {
  show({ section: 'connectors', addConnector: name, ...(host ? { host } : {}) })
}
/** Opens Skills on the install review of one skill in the skills.sh directory, for one project or every project. */
export function reviewSkillInstall(source: string, skill: string, projectId?: string, host?: string) {
  show({
    section: 'skills',
    installSkill: { source, skill, ...(projectId ? { projectId } : {}) },
    ...(host ? { host } : {}),
  })
}
/** Opens MCP servers on adding one of the recommended servers. */
export function addRecommendedServer(name: string) {
  show({ section: 'mcp', addServer: name })
}
/** Opens Browse on one plugin, such as one a thread or a project's files suggested. */
export function openPlugin(name: string, host?: string) {
  show({ section: 'browse', plugin: name, ...(host ? { host } : {}) })
}
/** Opens Memory on one note of one host, such as one a turn saved or used. */
export function openMemoryNote(host: string, id: string) {
  show({ section: 'memory', item: id, host })
}
/** Opens a section from anywhere, such as a thread's "Set up a 3D service" or a link in Memory and learning. */
export function openToolSettings(section: ToolSettingsSection, item?: string, host?: string) {
  show({ section, ...(item ? { item } : {}), ...(host ? { host } : {}) })
}
