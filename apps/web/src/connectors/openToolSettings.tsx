import { useEffect, useState } from 'react'

import type { BuiltInConnector } from '@ramu/shared/builtInConnectors'

export type ToolSettingsSection = 'connectors' | 'skills' | 'mcp'

/** Asks Settings' Connectors and skills, when it is mounted, to open on a target. */
const IN_SETTINGS_EVENT = 'ramu:tool-settings-target'
/**
 * What a link to Connectors, MCP servers or Skills asks for: a section, and optionally one built-in connector, MCP
 * server or skill in it opened on its details.
 */
export interface ToolSettingsTarget {
  section: ToolSettingsSection
  /** A built-in connector's id in Connectors, an MCP connection's in MCP servers or a skill's in Skills. */
  item?: string
  /** A built-in connector to add, in Connectors, opened on its sign-in. */
  addConnector?: BuiltInConnector
  /** A skills.sh skill to open the install review of, in Skills, for one project when `projectId` is set. */
  installSkill?: { source: string; skill: string; projectId?: string }
}

// The target asked for before the section was first shown; it takes it when it mounts.
let pending: ToolSettingsTarget | null = null

/** The Settings section that holds Connectors, MCP servers and Skills, one tab each. */
export const TOOLS_SETTINGS_SECTION = 'connectors'
/** The Settings pages links, saved commands and the phone's shared menu name that are tabs of the one section. */
export const FOLDED_TOOL_PAGES: readonly string[] = ['skills', 'mcp']

/**
 * Opens Settings' Connectors and skills on the tab that holds a target: Connectors, MCP servers or Skills.
 * The tab takes the target when the section is already showing, or as it first opens.
 */
function show(target: ToolSettingsTarget) {
  pending = target
  window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: TOOLS_SETTINGS_SECTION } }))
  window.dispatchEvent(new CustomEvent<ToolSettingsTarget>(IN_SETTINGS_EVENT, { detail: target }))
}

/**
 * The latest target asked for one of `sections` while the section is mounted: the one waiting when it first opened,
 * then each one asked for after. A new object each time, so asking for the same one again reopens it.
 */
export function useToolSettingsTarget(sections: readonly ToolSettingsSection[]): ToolSettingsTarget | null {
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
    window.addEventListener(IN_SETTINGS_EVENT, take)
    return () => window.removeEventListener(IN_SETTINGS_EVENT, take)
  }, [key])
  return target
}

/** Opens Connectors on a built-in connector's sign-in, adding it first when it is not added yet. */
export function addConnector(name: BuiltInConnector) {
  show({ section: 'connectors', addConnector: name })
}
/** Opens Skills on the install review of one skill in the skills.sh directory, for one project or every project. */
export function reviewSkillInstall(source: string, skill: string, projectId?: string) {
  show({ section: 'skills', installSkill: { source, skill, ...(projectId ? { projectId } : {}) } })
}
/** Opens a section from anywhere, such as a thread's "Set up a 3D service" or a link in Memory and learning. */
export function openToolSettings(section: ToolSettingsSection, item?: string) {
  show({ section, ...(item ? { item } : {}) })
}
