// What a person can set on one project, in the order the desktop's project menu and Settings → Projects and the phone's
// Project settings page list it. Both apps draw their rows from here, so a setting added on one is decided for the other:
// `phone: true` needs a row on the phone's page (apps/mobile/src/runtime/projectSettingsModel.ts is typed by it), and
// `phone: false` says why the phone leaves it to the host. Labels are English copy keys, translated where they are drawn.
import type { FinishedWork } from './types/workspace'

/** Where a project setting is saved: on the host that owns the project, or in the project's own `ramu.json`. */
export type ProjectSettingStore = 'host' | 'ramu.json'

export const PROJECT_SETTING_GROUPS = ['Finished work', 'Identity', 'Setup', 'Repositories', 'Danger zone'] as const
export type ProjectSettingGroup = (typeof PROJECT_SETTING_GROUPS)[number]

export const PROJECT_SETTINGS = [
  // What a thread does with a finished code change; the choice is the project's, kept on its host.
  { id: 'finished-work', label: 'Finished work', group: 'Finished work', store: 'host', phone: true },
  { id: 'name', label: 'Rename', group: 'Identity', store: 'host', phone: true },
  { id: 'icon', label: 'Change icon…', group: 'Identity', store: 'host', phone: true },
  // The project's other names and description, which "Choose for me" reads when it picks where a message goes.
  { id: 'routing', label: 'Names for Choose for me…', group: 'Identity', store: 'host', phone: true },
  { id: 'identity', label: 'Identity', group: 'Identity', store: 'host', phone: true },
  { id: 'order', label: 'Move up', group: 'Identity', store: 'host', phone: true },
  // Commands in the project menu; each lives in the repository's ramu.json (shared) or is the person's own on the host.
  { id: 'commands', label: 'Saved commands…', group: 'Setup', store: 'ramu.json', phone: true },
  { id: 'repositories', label: 'Repositories', group: 'Repositories', store: 'host', phone: true },
  {
    id: 'reveal',
    label: 'Reveal in Finder',
    group: 'Repositories',
    store: 'host',
    phone: false,
    why: 'It opens the host’s own file manager, which a phone cannot see; Browse files shows the same folder.',
  },
  { id: 'archive', label: 'Archive threads', group: 'Danger zone', store: 'host', phone: true },
  { id: 'remove', label: 'Remove repository…', group: 'Danger zone', store: 'host', phone: true },
] as const satisfies readonly (
  | { id: string; label: string; group: ProjectSettingGroup; store: ProjectSettingStore; phone: true }
  | { id: string; label: string; group: ProjectSettingGroup; store: ProjectSettingStore; phone: false; why: string }
)[]

export type ProjectSettingId = (typeof PROJECT_SETTINGS)[number]['id']
export type PhoneProjectSettingId = Extract<(typeof PROJECT_SETTINGS)[number], { phone: true }>['id']

/** The project settings left to the host's own screen, each with the reason, for the line that names them. */
export const HOST_ONLY_PROJECT_SETTINGS = PROJECT_SETTINGS.filter((entry) => !entry.phone)

/** The host calls that read and change a project's finished-work choice; a host without them is older than the setting. */
export const FINISHED_WORK_CALLS = ['projects.finishedWork', 'projects.setFinishedWork'] as const

/** What each finished-work choice is called and does, on the desktop's chip and the phone's page. */
export const FINISHED_WORK_CHOICES: readonly { value: FinishedWork; label: string; help: string }[] = [
  {
    value: 'pull-request',
    label: 'Open a pull request',
    help: 'Threads push their branch and open a pull request. Merging stays with you.',
  },
  {
    value: 'branch',
    label: 'Keep on its branch',
    help: 'Threads commit and leave the branch for you to push.',
  },
]

/**
 * What the choice in effect is and where it comes from: the project's own, or the default a host picks by whether the
 * person is signed in to a forge. Shown so the row says "Default" rather than presenting a default as a decision.
 */
export function finishedWorkSource(setting: { choice: FinishedWork | null; fallback: FinishedWork }): {
  value: FinishedWork
  own: boolean
} {
  return setting.choice ? { value: setting.choice, own: true } : { value: setting.fallback, own: false }
}
