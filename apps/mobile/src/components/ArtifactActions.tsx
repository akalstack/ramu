import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, View } from 'react-native'
import { useRouter } from 'expo-router'
import type { ArtifactInfo } from '@ramu/shared/artifacts'
import { artifactMenu, type ArtifactAction } from '@ramu/shared/artifactMenu'
import {
  AppWindow,
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  ExternalLink,
  FolderPlus,
  Globe,
  History,
  MessageSquarePlus,
  MousePointerClick,
  Pencil,
  Pin,
  PinOff,
  Settings,
  Share2,
  SquarePen,
  Trash2,
} from '../icons'
import { useStore } from '../runtime/store'
import { useSay } from '../i18n'
import { openLink } from '../runtime/feedback'
import { afterDismissals } from '../runtime/presentation'
import { showToast } from '../runtime/toast'
import { linkedComputer } from '../runtime/artifacts'
import { space } from '../theme'
import { useArtifactCommands } from './artifactCommands'
import { ArtifactSettings } from './ArtifactSettings'
import { ArtifactIconSheet } from './ArtifactIconSheet'
import { SheetGroup, SheetOption } from './SheetOptions'
import { SheetSlot } from './SheetSlot'
import { Button, Sheet, TextField, type Icon } from './ui'

const ICONS: Record<ArtifactAction, Icon> = {
  open: AppWindow,
  edit: MousePointerClick,
  ask: MessageSquarePlus,
  'edit-text': SquarePen,
  settings: Settings,
  versions: History,
  rename: Pencil,
  pin: Pin,
  'pin-earlier': ArrowUp,
  'pin-later': ArrowDown,
  export: Download,
  publish: Globe,
  live: ExternalLink,
  project: FolderPlus,
  window: AppWindow,
  app: Download,
  'app-icon': AppWindow,
  share: Share2,
  duplicate: Copy,
  delete: Trash2,
}

/** A file format the artifact's screen can hand to the share sheet. */
export interface ArtifactExportChoice {
  key: string
  label: string
  onPress: () => void
}

/**
 * An artifact's menu as a sheet, from its row in a list or from its own screen, with the rename and settings sheets it
 * opens. The actions and their order are the shared `artifactMenu`, as on the desktop.
 */
export function ArtifactMenu({
  computerId,
  page,
  title,
  open,
  onClose,
  surface,
  shared,
  editableText,
  exports = [],
  on = {},
  onChanged,
  onDeleted,
  header,
  children,
}: {
  computerId: string
  /** Null until the artifact's screen has read it, or through a share link. */
  page: ArtifactInfo | null
  /** The shared artifact's name, where there is no page to name it. */
  title: string
  open: boolean
  onClose: () => void
  surface: 'list' | 'artifact'
  shared?: { token: string; artifactId: string }
  editableText?: boolean
  exports?: ArtifactExportChoice[]
  /** What only the artifact's screen can do. */
  on?: Partial<Record<'open' | 'edit' | 'ask' | 'edit-text' | 'versions' | 'publish' | 'project', () => void>>
  onChanged: (page?: ArtifactInfo) => void
  onDeleted: () => void
  header?: ReactNode
  children?: ReactNode
}) {
  const store = useStore()
  const say = useSay()
  const router = useRouter()
  const commands = useArtifactCommands(computerId)
  const [settings, setSettings] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [icon, setIcon] = useState(false)
  const [duplicating, setDuplicating] = useState(false)
  // A row that opens a sheet or the share sheet waits for the menu to leave the screen: on iOS a sheet presented while
  // another is still closing never appears.
  const cancelNext = useRef<() => void>(undefined)
  useEffect(() => () => cancelNext.current?.(), [])
  const later = (run: () => void) => {
    onClose()
    cancelNext.current?.()
    cancelNext.current = afterDismissals(run)
  }
  const viewOnly = store.computers.find((entry) => entry.id === computerId)?.access === 'viewer'
  // Until the artifact is read there is nothing to rename, pin or delete.
  const offered = (action: ArtifactAction) =>
    !!page || ['open', 'edit', 'ask', 'edit-text', 'versions', 'export', 'share'].includes(action)
  const groups = artifactMenu({
    platform: 'phone',
    surface,
    viewOnly,
    pinned: !!page?.pinned,
    live: page?.published ? (page.published.version < page.version ? 'outdated' : 'current') : null,
    shareLink: !!shared,
    editableText,
    // Only a page is installed as an app on a desktop; one given a picture before that rule keeps the entry.
    app: page?.kind === 'page' ? 'installable' : page?.appIcon ? 'installed' : null,
  })
    .map((group) => group.filter((entry) => offered(entry.action)))
    .filter((group) => group.length)
  /** Changes wait for a host that can take them, before a sheet for one opens. */
  const reachable = (run: () => void) => {
    if (commands.refusal()) void commands.change(async () => {})
    else later(run)
  }
  const changed = (work: Promise<unknown>) => {
    onClose()
    void work.then(() => onChanged())
  }
  const duplicate = (current: ArtifactInfo) => {
    onClose()
    setDuplicating(true)
    void commands
      .change(async () => {
        const copy = await store.invoke(computerId, 'artifacts.duplicate', current.id)
        showToast(say('Duplicated as {0}', { 0: copy.title }), undefined, { success: true })
        afterDismissals(() =>
          router.push({ pathname: '/artifact/[computer]/[id]', params: { computer: computerId, id: copy.id } }),
        )
      })
      .finally(() => setDuplicating(false))
  }
  const press = (action: ArtifactAction) => {
    switch (action) {
      case 'open':
      case 'edit':
      case 'ask':
      case 'edit-text':
        return later(() => on[action]?.())
      case 'versions':
        // An unread list would open as an artifact with no versions.
        if (!store.isOnline(computerId))
          return Alert.alert(say('This host is offline. Reconnect before taking this action.'))
        return on.versions?.()
      case 'publish':
      case 'project':
        return reachable(() => on[action]?.())
      case 'settings':
        return later(() => setSettings(true))
      case 'share':
        return later(() => void commands.share({ id: shared?.artifactId ?? page?.id ?? '', title }, shared?.token))
    }
    // The rest act on the artifact itself, which is not known until it is read.
    if (!page) return
    if (action === 'rename') reachable(() => setRenaming(page.title))
    else if (action === 'pin') changed(commands.togglePin(page))
    else if (action === 'pin-earlier') changed(commands.movePinned(page, -1))
    else if (action === 'pin-later') changed(commands.movePinned(page, 1))
    else if (action === 'duplicate') duplicate(page)
    else if (action === 'app-icon') reachable(() => setIcon(true))
    else if (action === 'delete') later(() => void commands.remove(page, onDeleted))
    else if (action === 'live') {
      onClose()
      void openLink(page.published!.url)
    }
  }
  const rename = () => {
    const next = renaming?.trim()
    if (!next || !page) return
    setRenaming(null)
    void commands.change(async () => {
      onChanged(await store.invoke(computerId, 'artifacts.update', page.id, { title: next }))
    })
  }
  return (
    <>
      <Sheet open={open} onClose={onClose} title={title}>
        <View style={{ paddingBottom: space.l }}>
          {header}
          {groups.map((group) => (
            <SheetGroup key={group[0]!.action}>
              {group.flatMap((entry) =>
                entry.action === 'export'
                  ? exports.map((choice) => (
                      <SheetOption
                        key={choice.key}
                        icon={ICONS.export}
                        title={choice.label}
                        onPress={() => later(choice.onPress)}
                      />
                    ))
                  : [
                      <SheetOption
                        key={entry.action}
                        icon={entry.action === 'pin' && page?.pinned ? PinOff : ICONS[entry.action]}
                        title={entry.action === 'duplicate' && duplicating ? say('Duplicating…') : say(entry.label)}
                        danger={entry.danger}
                        disabled={entry.action === 'duplicate' && duplicating}
                        onPress={() => press(entry.action)}
                      />,
                    ],
              )}
            </SheetGroup>
          ))}
          {children}
        </View>
      </Sheet>
      <Sheet open={renaming !== null} onClose={() => setRenaming(null)} title={say('Rename artifact')}>
        <View style={{ padding: space.l, gap: space.m }}>
          <TextField
            autoFocus
            accessibilityLabel={say('Name')}
            value={renaming ?? ''}
            maxLength={160}
            onChangeText={setRenaming}
            onSubmitEditing={rename}
            returnKeyType="done"
          />
          <Button title={say('Save')} disabled={!renaming?.trim()} onPress={rename} />
        </View>
      </Sheet>
      <SheetSlot>
        {page && icon ? (
          <ArtifactIconSheet computerId={computerId} page={page} onClose={() => setIcon(false)} onChanged={onChanged} />
        ) : null}
      </SheetSlot>
      <SheetSlot>
        {page && settings ? (
          <ArtifactSettings
            computerId={computerId}
            page={page}
            open={settings}
            onClose={() => setSettings(false)}
            onChanged={() => onChanged()}
            onDeleted={() => {
              setSettings(false)
              onDeleted()
            }}
          />
        ) : null}
      </SheetSlot>
    </>
  )
}

/** The paired computer's id an artifact address names, or the address as it came. */
export function useLinkedComputer(named: string): string {
  return linkedComputer(useStore().computers, named)?.id ?? named
}
