import { useEffect, useState } from 'react'

export type CustomizeSection = 'plugins' | 'skills' | 'mcp'

/** The Customize page's own event, for a section to open while that page is showing. */
export const CUSTOMIZE_EVENT = 'ramu:customize'
/** Asks the Connectors or Skills section of Settings, when it is showing, to open on a target. */
const IN_SETTINGS_EVENT = 'ramu:customize-in-settings'
/** What a Customize link asks for: a section, and optionally one plugin or MCP server in it opened on its details. */
export interface CustomizeTarget {
  section: CustomizeSection
  /** A plugin's id in Plugins, or an MCP connection's id in MCP servers. */
  item?: string
  /** A listed plugin to open the install review of, in Plugins, chosen for one project when `projectId` is set. */
  install?: { index: string; name: string; projectId?: string }
  /** A skills.sh skill to open the install review of, in Skills, for one project when `projectId` is set. */
  installSkill?: { source: string; skill: string; projectId?: string }
}

// The target asked for before its Settings section was showing; that section takes it when it opens.
let pending: CustomizeTarget | null = null

/**
 * Opens Settings on the section that holds a target: Skills for skills, Connectors for plugins and MCP servers. The
 * section takes the target when it is already showing, or as it opens.
 */
function show(target: CustomizeTarget) {
  pending = target
  window.dispatchEvent(
    new CustomEvent('ramu:settings', { detail: { section: target.section === 'skills' ? 'skills' : 'plugins' } }),
  )
  window.dispatchEvent(new CustomEvent<CustomizeTarget>(IN_SETTINGS_EVENT, { detail: target }))
}

/**
 * The latest target asked for one of `sections` while the calling Settings section shows: the one waiting when it
 * opened, then each one asked for after. A new object each time, so asking for the same one again reopens it.
 */
export function useCustomizeTarget(sections: readonly CustomizeSection[]): CustomizeTarget | null {
  const [target, setTarget] = useState<CustomizeTarget | null>(() =>
    pending && sections.includes(pending.section) ? { ...pending } : null,
  )
  const key = sections.join(' ')
  useEffect(() => {
    // Taken once it is showing, so a later visit opens on the section's own start.
    if (pending && key.split(' ').includes(pending.section)) pending = null
    const take = (event: Event) => {
      const next = (event as CustomEvent<CustomizeTarget | undefined>).detail
      if (!next || !key.split(' ').includes(next.section)) return
      pending = null
      setTarget({ ...next })
    }
    window.addEventListener(IN_SETTINGS_EVENT, take)
    return () => window.removeEventListener(IN_SETTINGS_EVENT, take)
  }, [key])
  return target
}

/**
 * Opens Plugins on the install review of one listed plugin, such as a recommended MCP server's fuller plugin, with one
 * project chosen when `projectId` is given.
 */
export function reviewPluginInstall(index: string, name: string, projectId?: string) {
  show({ section: 'plugins', install: { index, name, ...(projectId ? { projectId } : {}) } })
}
/** Opens Skills on the install review of one skill in the skills.sh directory, for one project or every project. */
export function reviewSkillInstall(source: string, skill: string, projectId?: string) {
  show({ section: 'skills', installSkill: { source, skill, ...(projectId ? { projectId } : {}) } })
}
/** Opens a section from anywhere, such as a thread's "Set up a 3D service" or a link in Memory and learning. */
export function openCustomize(section: CustomizeSection, item?: string) {
  show({ section, ...(item ? { item } : {}) })
}
