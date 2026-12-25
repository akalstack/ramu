// The settings menu's sections: the desktop draws them in this order and these groups; the phone shows the same
// sections under the same groups and names, with its own pages first (apps/mobile/src/runtime/settingsModel.ts).
// Labels are English copy keys, translated where they are drawn.

/**
 * Each group is named for what the person is doing there: their own accounts and memory, how agents work, the tools they
 * use, the hosts and phones it runs on, and this app.
 */
export const SETTINGS_MENU_GROUPS = ['You', 'Agents', 'Tools', 'Hosts and devices', 'App'] as const
export type SettingsMenuGroup = (typeof SETTINGS_MENU_GROUPS)[number]

/**
 * `phone: false` marks a section whose settings only matter at the host's own keyboard and screen (its editor, its
 * shortcuts), or that the phone keeps in a place of its own (`PHONE_ELSEWHERE`); the phone leaves it out of its menu and
 * names the host's ones once, rather than showing a page it cannot use.
 */
export const SETTINGS_MENU = [
  // Agent providers, each with its logins (names, order, which one is on) and its CLI (on or off, version, updates).
  { id: 'providers', label: 'Providers', group: 'You', phone: true },
  // The person's own Ramu account: sign-in, this device, backup and copying settings.
  { id: 'account', label: 'Ramu account', group: 'You', phone: true },
  { id: 'identities', label: 'Identities', group: 'You', phone: true },
  { id: 'memory', label: 'Memory and learning', group: 'You', phone: true },
  { id: 'notifications', label: 'Notifications', group: 'You', phone: true },
  { id: 'models', label: 'Models', group: 'Agents', phone: true },
  { id: 'usage', label: 'Usage and limits', group: 'Agents', phone: true },
  // Sending messages, starting threads and the archive of chats and threads, under its old id.
  { id: 'threads', label: 'Projects & threads', group: 'Agents', phone: true },
  // Default access, autonomy, permission rules and the environment agents run with.
  { id: 'agent-setup', label: 'Permissions', group: 'Agents', phone: true },
  { id: 'goals', label: 'Goals and advisor', group: 'Agents', phone: true },
  { id: 'review', label: 'Review before pull requests', group: 'Agents', phone: true },
  { id: 'workflows', label: 'What Ramu can do', group: 'Tools', phone: true },
  { id: 'browser', label: 'Browser', group: 'Tools', phone: true },
  { id: 'computer', label: 'Computer', group: 'Tools', phone: true },
  { id: 'devices', label: 'Test devices', group: 'Tools', phone: true },
  { id: 'git', label: 'Git', group: 'Tools', phone: true },
  // The Customize place (Connectors, MCP servers, Skills) under its old id, which links still name. Both apps leave it
  // and Skills out of their menus: the desktop opens them on the sidebar, the phone on its More tab's Customize.
  { id: 'connectors', label: 'Customize', group: 'Tools', phone: false },
  { id: 'skills', label: 'Skills', group: 'Tools', phone: false },
  // Every host's projects with their menus' actions (`projectSettings.ts`). The phone lists the selected host's projects,
  // each opening its own Project settings page, which its project menu and Explorer open as well.
  { id: 'projects', label: 'Repositories', group: 'Tools', phone: true },
  { id: 'remote', label: 'Hosts and phones', group: 'Hosts and devices', phone: true },
  { id: 'system', label: 'Running in background', group: 'Hosts and devices', phone: true },
  // Chat in Ramu, then the linked chat apps. Linking one pastes a token and copies an app manifest, work for the host's
  // own keyboard, so the phone's page holds only Chat in Ramu. Named Chat apps, apart from the Chats & threads page.
  { id: 'chat-apps', label: 'Chat apps', group: 'Hosts and devices', phone: true },
  { id: 'appearance', label: 'Appearance', group: 'App', phone: true },
  { id: 'editor', label: 'Editor and terminal', group: 'App', phone: false },
  { id: 'shortcuts', label: 'Keyboard shortcuts', group: 'App', phone: false },
  // The phone has its own About page, about the phone, so the host's never shows there.
  { id: 'about', label: 'About', group: 'App', phone: true },
] as const satisfies readonly { id: string; label: string; group: SettingsMenuGroup; phone: boolean }[]

export type SettingsMenuId = (typeof SETTINGS_MENU)[number]['id']
export type PhoneSettingsMenuId = Extract<(typeof SETTINGS_MENU)[number], { phone: true }>['id']

/**
 * Ids of sections folded into another or renamed, which links (`ramu://settings/<id>`), notices and saved commands still
 * name. Accounts once held the Ramu account and the provider logins; a link naming one of its provider rows opens
 * Providers (`settingsLinkSection`), anything else Account. Routines had only a holiday country, which is gone; a link
 * to it opens the page beside it for how agents work.
 */
export const SECTION_ALIASES: Readonly<Record<string, SettingsMenuId>> = { accounts: 'account', routines: 'threads' }

/** The section an id names, or the one it was folded into (`SECTION_ALIASES`); undefined for an unknown id. */
export function settingsSectionOf(id: string): SettingsMenuId | undefined {
  return (
    SETTINGS_MENU.find((entry) => entry.id === id)?.id ??
    (Object.hasOwn(SECTION_ALIASES, id) ? SECTION_ALIASES[id] : undefined)
  )
}

/** Sections the phone keeps in a place of its own outside Settings (its Customize), so they are not left to the host. */
export const PHONE_ELSEWHERE: readonly SettingsMenuId[] = ['connectors', 'skills']

/** The sections the phone leaves to the host, in menu order, for the one line that says where they are. */
export const HOST_ONLY_SECTIONS = SETTINGS_MENU.filter(
  (entry) => !entry.phone && !PHONE_ELSEWHERE.includes(entry.id),
).map((entry) => entry.label)
