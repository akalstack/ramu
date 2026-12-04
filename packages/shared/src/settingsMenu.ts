// The settings menu's sections: the desktop draws them in this order and these groups; the phone shows the same
// sections under the same groups and names, with its own pages first (apps/mobile/src/runtime/settingsModel.ts).
// Labels are English copy keys, translated where they are drawn.

/**
 * Each group is named for what the person is doing there: their own accounts and memory, the work and its tools, the
 * hosts and phones it runs on, and this app.
 */
export const SETTINGS_MENU_GROUPS = ['You', 'Work and tools', 'Hosts and devices', 'App'] as const
export type SettingsMenuGroup = (typeof SETTINGS_MENU_GROUPS)[number]

/**
 * `phone: false` marks a section whose settings only matter at the host's own keyboard and screen (its editor, its
 * shortcuts); the phone leaves it out of its menu and says so once, rather than showing a page it cannot use.
 */
export const SETTINGS_MENU = [
  { id: 'identities', label: 'Identities', group: 'You', phone: true },
  { id: 'providers', label: 'Accounts and providers', group: 'You', phone: true },
  { id: 'memory', label: 'Memory and learning', group: 'You', phone: true },
  { id: 'notifications', label: 'Notifications', group: 'You', phone: true },
  { id: 'workflows', label: 'What Ramu can do', group: 'Work and tools', phone: true },
  { id: 'review', label: 'Review before pull requests', group: 'Work and tools', phone: true },
  { id: 'models', label: 'Models', group: 'Work and tools', phone: true },
  { id: 'connectors', label: 'Connectors', group: 'Work and tools', phone: true },
  { id: 'skills', label: 'Skills', group: 'Work and tools', phone: true },
  { id: 'chats', label: 'Threads', group: 'Work and tools', phone: true },
  { id: 'routines', label: 'Routines', group: 'Work and tools', phone: true },
  { id: 'browser', label: 'Browser', group: 'Work and tools', phone: true },
  { id: 'computer', label: 'Computer', group: 'Work and tools', phone: true },
  { id: 'devices', label: 'Test devices', group: 'Work and tools', phone: true },
  { id: 'git', label: 'Git', group: 'Work and tools', phone: true },
  { id: 'agent-setup', label: 'Rules and environment', group: 'Work and tools', phone: true },
  { id: 'usage', label: 'Usage and limits', group: 'Work and tools', phone: true },
  { id: 'remote', label: 'Hosts and phones', group: 'Hosts and devices', phone: true },
  { id: 'system', label: 'Keep working while away', group: 'Hosts and devices', phone: true },
  { id: 'appearance', label: 'Appearance', group: 'App', phone: true },
  { id: 'editor', label: 'Editor and terminal', group: 'App', phone: false },
  { id: 'shortcuts', label: 'Keyboard shortcuts', group: 'App', phone: false },
  // The phone has its own About page, about the phone, so the host's never shows there.
  { id: 'about', label: 'About', group: 'App', phone: true },
] as const satisfies readonly { id: string; label: string; group: SettingsMenuGroup; phone: boolean }[]

export type SettingsMenuId = (typeof SETTINGS_MENU)[number]['id']
export type PhoneSettingsMenuId = Extract<(typeof SETTINGS_MENU)[number], { phone: true }>['id']

/**
 * Sections folded into another, by their old ids: links, change cards and older devices still name them, so they open
 * the section that holds those settings now.
 */
const FOLDED_SECTIONS: Readonly<Record<string, SettingsMenuId>> = { account: 'providers', access: 'agent-setup' }

/** The section an id opens, following a folded section to the one that holds it; undefined for an unknown id. */
export function settingsSectionOf(id: string): SettingsMenuId | undefined {
  return SETTINGS_MENU.find((entry) => entry.id === id)?.id ?? FOLDED_SECTIONS[id]
}

/** The sections the phone leaves to the host, in menu order, for the one line that says where they are. */
export const HOST_ONLY_SECTIONS = SETTINGS_MENU.filter((entry) => !entry.phone).map((entry) => entry.label)
