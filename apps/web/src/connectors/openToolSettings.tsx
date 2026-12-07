import { useEffect, useState } from 'react'

import { BUILT_IN_CONNECTOR_INDEX, type PluginKind } from '@ramu/shared/plugins'

export type ToolSettingsSection = 'plugins' | 'connectors' | 'skills' | 'mcp'

/** Asks Settings' Connectors and skills, when it is mounted, to open on a target. */
const IN_SETTINGS_EVENT = 'ramu:tool-settings-target'
/**
 * What a link to Plugins, Connectors or Skills asks for: a section, and optionally one plugin, built-in connector, MCP
 * server or skill in it opened on its details.
 */
export interface ToolSettingsTarget {
  section: ToolSettingsSection
  /** A plugin's id in Plugins, a built-in connector's in Connectors, an MCP connection's in MCP servers or a skill's in Skills. */
  item?: string
  /**
   * A listed plugin to open the install review of, in Plugins, chosen for one project when `projectId` is set; a built-in
   * connector opens its sign-in in Connectors instead.
   */
  install?: { index: string; name: string; projectId?: string }
  /** A skills.sh skill to open the install review of, in Skills, for one project when `projectId` is set. */
  installSkill?: { source: string; skill: string; projectId?: string }
  /** Plugins narrowed to one kind, such as those that add tools when looking for more connectors. */
  kind?: PluginKind
}

// The target asked for before the section was first shown; it takes it when it mounts.
let pending: ToolSettingsTarget | null = null

/** The Settings section that holds Connectors, MCP servers, Plugins and Skills, one tab each. */
export const TOOLS_SETTINGS_SECTION = 'connectors'
/**
 * The Settings pages Plugins and Skills used to be, which links, saved commands and the phone's shared menu still name;
 * each opens its tab of the one section.
 */
export const FOLDED_TOOL_PAGES: readonly string[] = ['plugins', 'skills', 'mcp']

/**
 * Opens Settings' Connectors and skills on the tab that holds a target: Connectors, MCP servers, Plugins or Skills.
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

/**
 * Opens Plugins on the install review of one listed plugin, such as a recommended MCP server's fuller plugin, with one
 * project chosen when `projectId` is given. A built-in connector (Jira, Linear, Google, Microsoft) opens its sign-in in
 * Connectors instead.
 */
export function reviewPluginInstall(index: string, name: string, projectId?: string) {
  show({
    section: index === BUILT_IN_CONNECTOR_INDEX ? 'connectors' : 'plugins',
    install: { index, name, ...(projectId ? { projectId } : {}) },
  })
}
/** Opens Skills on the install review of one skill in the skills.sh directory, for one project or every project. */
export function reviewSkillInstall(source: string, skill: string, projectId?: string) {
  show({ section: 'skills', installSkill: { source, skill, ...(projectId ? { projectId } : {}) } })
}
/** Opens a section from anywhere, such as a thread's "Set up a 3D service" or a link in Memory and learning. */
export function openToolSettings(section: ToolSettingsSection, item?: string) {
  show({ section, ...(item ? { item } : {}) })
}
/** Opens Plugins narrowed to one kind, such as Connectors' Find more for plugins that add tools. */
export function findPlugins(kind: PluginKind) {
  show({ section: 'plugins', kind })
}
