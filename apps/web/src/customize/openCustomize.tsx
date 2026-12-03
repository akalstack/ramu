import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'

export type CustomizeSection = 'plugins' | 'skills' | 'mcp'

/** Opens Customize on a section from anywhere, such as a thread's "Set up a 3D service" or a Settings link. */
export const CUSTOMIZE_EVENT = 'ramu:customize'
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
/**
 * Opens Plugins on the install review of one listed plugin, such as a recommended MCP server's fuller plugin, with one
 * project chosen when `projectId` is given.
 */
export function reviewPluginInstall(index: string, name: string, projectId?: string) {
  window.dispatchEvent(
    new CustomEvent<CustomizeTarget>(CUSTOMIZE_EVENT, {
      detail: { section: 'plugins', install: { index, name, ...(projectId ? { projectId } : {}) } },
    }),
  )
}
/** Opens Skills on the install review of one skill in the skills.sh directory, for one project or every project. */
export function reviewSkillInstall(source: string, skill: string, projectId?: string) {
  window.dispatchEvent(
    new CustomEvent<CustomizeTarget>(CUSTOMIZE_EVENT, {
      detail: { section: 'skills', installSkill: { source, skill, ...(projectId ? { projectId } : {}) } },
    }),
  )
}
export function openCustomize(section: CustomizeSection, item?: string) {
  window.dispatchEvent(
    new CustomEvent<CustomizeTarget>(CUSTOMIZE_EVENT, { detail: { section, ...(item ? { item } : {}) } }),
  )
}

/** A pointer from Settings to the Customize section that holds these: one line and the way there. */
export function MovedToCustomize({ section, text }: { section: CustomizeSection; text: string }) {
  useLanguage()
  return (
    <div className="mt-5 flex items-center justify-between gap-3 rounded-(--radius-m) bg-fill px-3 py-2.5">
      <span className="text-control text-soft">{text}</span>
      <Button size="sm" variant="secondary" onClick={() => openCustomize(section)}>
        {t('Open Customize')}
      </Button>
    </div>
  )
}
