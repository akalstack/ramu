/**
 * One menu for an artifact: which actions it offers, in which groups and order, with which label. The desktop's toolbar
 * menu and list rows and the phone's artifact screen and long-press sheet all draw from it, so an action sits in the
 * same place on every device.
 */
export type ArtifactAction =
  | 'open'
  | 'edit'
  | 'ask'
  | 'edit-text'
  | 'settings'
  | 'versions'
  | 'rename'
  | 'pin'
  | 'pin-earlier'
  | 'pin-later'
  /** Where each platform lists the file formats it can export. */
  | 'export'
  | 'publish'
  | 'live'
  | 'project'
  | 'window'
  | 'app'
  | 'app-icon'
  | 'share'
  | 'duplicate'
  | 'delete'

export interface ArtifactMenuFacts {
  platform: 'desktop' | 'phone'
  /** A list row's menu, or the open artifact's. */
  surface: 'list' | 'artifact'
  /** This device may only read the host. */
  viewOnly: boolean
  pinned: boolean
  /** The published site, and whether it shows an older version than the artifact. */
  live?: 'current' | 'outdated' | null
  /** Opened through a share link: only what the link itself allows. */
  shareLink?: boolean
  /** The phone's screen only: its text can be edited here. The desktop has this in its toolbar. */
  editableText?: boolean
  /** The desktop, not already in the artifact's own window. */
  window?: boolean
  /** It can be installed as an app on a desktop, or has been; only a desktop installs, any device sets its icon. */
  app?: 'installable' | 'installed' | null
}

export interface ArtifactMenuItem {
  action: ArtifactAction
  /** English source text; each platform translates it. */
  label: string
  danger?: boolean
}

function item(action: ArtifactAction, facts: ArtifactMenuFacts): ArtifactMenuItem {
  switch (action) {
    case 'open':
      return { action, label: 'Open' }
    case 'edit':
      return { action, label: 'Edit' }
    case 'ask':
      return { action, label: 'Ask about this' }
    case 'edit-text':
      return { action, label: 'Edit text' }
    case 'settings':
      return { action, label: 'Artifact settings…' }
    case 'versions':
      return { action, label: 'Versions…' }
    case 'rename':
      return { action, label: 'Rename…' }
    case 'pin':
      return { action, label: facts.pinned ? 'Unpin' : 'Pin to top' }
    case 'pin-earlier':
      return { action, label: 'Move earlier in Pinned' }
    case 'pin-later':
      return { action, label: 'Move later in Pinned' }
    case 'export':
      return { action, label: 'Export' }
    case 'publish':
      return { action, label: facts.live === 'outdated' ? 'Update live site' : 'Publish to the web…' }
    case 'live':
      return { action, label: 'Open live site' }
    case 'project':
      return { action, label: 'Make it a repository…' }
    case 'window':
      return { action, label: 'Open in its own window' }
    case 'app':
      return { action, label: facts.app === 'installed' ? 'Uninstall app' : 'Install as app' }
    case 'app-icon':
      return { action, label: 'App icon…' }
    case 'share':
      return { action, label: facts.platform === 'phone' ? 'Add to Home Screen or share' : 'Copy link' }
    case 'duplicate':
      return { action, label: 'Duplicate' }
    case 'delete':
      return { action, label: 'Delete artifact…', danger: true }
  }
}

const when = (shown: unknown, ...actions: ArtifactAction[]): ArtifactAction[] => (shown ? actions : [])

function groups(facts: ArtifactMenuFacts): ArtifactAction[][] {
  const list = facts.surface === 'list'
  const phone = facts.platform === 'phone'
  const own = !facts.shareLink
  const act = own && !facts.viewOnly
  // What the desktop keeps in its toolbar, above the phone's menu.
  const toolbar = phone && !list
  return [
    when(list, 'open'),
    [...when(toolbar && act, 'edit', 'ask'), ...when(toolbar && facts.editableText, 'edit-text')],
    [
      // The phone's settings only change things; the desktop's also show what the artifact may use.
      ...when(own && (act || !phone), 'settings'),
      ...when(own && !list, 'versions'),
      ...when(act, 'rename', 'pin'),
      ...when(act && facts.pinned, 'pin-earlier', 'pin-later'),
    ],
    list ? [] : ['export', ...when(act, 'publish'), ...when(own && facts.live, 'live'), ...when(act, 'project')],
    [
      ...when(!list && !phone && facts.window, 'window'),
      ...when(!list && !phone && facts.app, 'app'),
      ...when(!list && facts.app && act, 'app-icon'),
      'share',
      ...when(act, 'duplicate'),
    ],
    when(act, 'delete'),
  ].filter((group) => group.length) as ArtifactAction[][]
}

/** The menu's groups, each set apart from the next by a divider, in order. */
export function artifactMenu(facts: ArtifactMenuFacts): ArtifactMenuItem[][] {
  return groups(facts).map((group) => group.map((action) => item(action, facts)))
}

/**
 * What deleting an artifact takes with it, as the sentences both apps show before doing it. A published site is a
 * copy on the person's own GitHub account, which deleting does not take down.
 */
export function deleteArtifactFacts(artifact: { published?: unknown }): string[] {
  return [
    'Its versions, records, photos, runs and share links are deleted too. Threads keep their cards. This can’t be undone.',
    ...(artifact.published ? ['Its published site stays online.'] : []),
  ]
}
