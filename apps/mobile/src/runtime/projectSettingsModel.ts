import {
  PROJECT_SETTINGS,
  PROJECT_SETTING_GROUPS,
  type PhoneProjectSettingId,
  type ProjectSettingGroup,
} from '@ramu/shared/projectSettings'

// The phone's Project settings page: which settings it draws (the shared list, `@ramu/shared/projectSettings`), how
// each is edited, and when a host or this device cannot change them.

/** How a setting is edited on the page: a radio choice in place, a sheet or form it opens, or a confirmed action. */
type Editor = 'choice' | 'sheet' | 'list' | 'action'

/**
 * Typed by the shared list: a setting the desktop gives a phone row (`phone: true`) must be given an editor here, or the
 * phone does not typecheck, so the two cannot drift apart.
 */
export const PROJECT_SETTING_EDITORS: Record<PhoneProjectSettingId, Editor> = {
  'finished-work': 'choice',
  name: 'sheet',
  icon: 'sheet',
  routing: 'sheet',
  identity: 'sheet',
  order: 'action',
  commands: 'sheet',
  repositories: 'list',
  archive: 'action',
  remove: 'action',
}

/** The phone's groups, in the shared order, with the settings each draws; an empty group is left out. */
export function phoneProjectSettingGroups(
  has: (id: PhoneProjectSettingId) => boolean = () => true,
): { group: ProjectSettingGroup; ids: PhoneProjectSettingId[] }[] {
  return PROJECT_SETTING_GROUPS.map((group) => ({
    group,
    ids: PROJECT_SETTINGS.filter(
      (entry): entry is Extract<(typeof PROJECT_SETTINGS)[number], { phone: true }> =>
        entry.phone && entry.group === group && has(entry.id),
    ).map((entry) => entry.id),
  })).filter((entry) => entry.ids.length)
}

/** Why this phone cannot change a project on its host right now; null when it can. */
export type ProjectWriteBlock = 'offline' | 'viewer' | null

export function projectWriteBlock(
  host: { status?: string; access?: 'owner' | 'viewer' } | undefined,
): ProjectWriteBlock {
  if (!host || host.status !== 'online') return 'offline'
  return host.access === 'viewer' ? 'viewer' : null
}

/** The screen a project's settings open on, named by the phone's id for the project (`<host>:<project>`). */
export const projectSettingsHref = (project: { id: string }) => ({
  pathname: '/project-settings' as const,
  params: { project: project.id },
})
