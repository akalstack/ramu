import { LoadingLine } from '../components/LoadingLine'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { ArrowUp, ChevronRight, Copy, Folder, MoreHorizontal } from '../icons'
import type { DirEntry } from '@ramu/shared/types'
import { HOST_FILES_REPO, shownFilePath } from '@ramu/shared/workspace/fileLinks'
import { copyText } from '../runtime/feedback'
import { FileIcon } from '../components/FileIcon'
import { FileReadingActions } from '../components/FileReadingActions'
import { ActionError, Header, HeaderButton, PageLegendList, Screen } from '../components/Screen'
import { IconButton, Row, Sheet, T } from '../components/ui'
import { OfflineNote } from '../components/HostUnreachable'
import { useSay, useT } from '../i18n'
import { useStore } from '../runtime/store'
import { font, space, useTheme } from '../theme'
import { useHostChanges } from '../runtime/useHostChanges'

const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')

/**
 * The folder around a file a thread opened outside its folders, such as a report an agent wrote to a temp folder.
 * It walks folders toward `/` and opens files in the file screen. A row's actions only read it, since changes to files
 * outside the thread's folders go through that screen's editor. Paths are relative to `/`, as host-file paths are
 * everywhere.
 */
export default function HostFiles() {
  const params = useLocalSearchParams<{ computer: string; ctx: string; path: string; file?: string }>()
  const store = useStore()
  const router = useRouter()
  const say = useSay()
  const t = useT()
  const { c } = useTheme()
  const [folder, setFolder] = useState(params.path ?? '')
  const [listing, setListing] = useState<{ folder: string; entries: DirEntry[]; truncated: boolean } | null>(null)
  const [error, setError] = useState('')
  // The row whose actions are open.
  const [acting, setActing] = useState<DirEntry | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const closeActions = () => {
    setActing(null)
    setActionError('')
  }
  const online = store.isOnline(params.computer)
  const [changes, setChanges] = useState(0)
  // Nothing announces files outside a project, so the folder is listed again once the host is reached after being away.
  useHostChanges(params.computer, [], () => setChanges((value) => value + 1))
  useEffect(() => {
    if (!online) return
    let current = true
    setError('')
    store
      .invoke(params.computer, 'files.browse', params.ctx, HOST_FILES_REPO, folder)
      .then((page) => current && setListing({ folder, entries: page.entries, truncated: page.truncated }))
      .catch((cause: unknown) => current && setError(cause instanceof Error ? cause.message : String(cause)))
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lists again when the folder, host or thread changes
  }, [folder, params.computer, params.ctx, online, changes])
  const shown = listing?.folder === folder ? listing : null
  const absolute = `/${folder}`

  return (
    <Screen bg="canvas">
      <Header
        title={folder ? folder.slice(folder.lastIndexOf('/') + 1) : '/'}
        subtitle={
          <T size={font.caption} tone="text2" numberOfLines={1}>
            {store.computers.find((host) => host.id === params.computer)?.name} · {say('Outside the repository')}
          </T>
        }
        right={
          <HeaderButton
            icon={Copy}
            label={say('Copy path')}
            systemIcon="doc.on.doc"
            onPress={() => void copyText(absolute)}
          />
        }
      />
      <PageLegendList
        data={shown?.entries ?? []}
        keyExtractor={(entry) => entry.path}
        estimatedItemSize={48}
        ListHeaderComponent={
          <View style={{ gap: space.s, paddingBottom: space.s }}>
            <T size={font.caption} mono tone="text2" numberOfLines={2} style={{ paddingHorizontal: space.l }}>
              {absolute}
            </T>
            {folder ? (
              <Row onPress={() => setFolder(parentOf(folder))} accessibilityLabel={say('Parent folder')}>
                <ArrowUp size={18} color={c.text2} />
                <T style={{ flex: 1 }}>{say('Parent folder')}</T>
              </Row>
            ) : null}
            {!online ? <OfflineNote hostId={params.computer}>{t.explorerOffline}</OfflineNote> : null}
            {error ? <T tone="bad">{error}</T> : null}
            {online && !shown && !error ? <LoadingLine /> : null}
          </View>
        }
        ListFooterComponent={
          shown?.truncated ? (
            <T tone="text2" style={{ padding: space.l }}>
              {say('Showing the first {0} items.', { 0: shown.entries.length.toLocaleString() })}
            </T>
          ) : undefined
        }
        renderItem={({ item }) => (
          <Row
            accessibilityLabel={item.name}
            onPress={() =>
              item.kind === 'dir'
                ? setFolder(item.path)
                : router.push({
                    pathname: '/file',
                    params: { computer: params.computer, ctx: params.ctx, repoId: HOST_FILES_REPO, path: item.path },
                  })
            }
            accessibilityHint={t.explorerCopyHint}
            onLongPress={() => setActing(item)}
            style={item.path === params.file ? { backgroundColor: c.accentSoft } : undefined}
          >
            {item.kind === 'dir' ? <Folder size={18} color={c.text2} /> : <FileIcon path={item.path} size={18} />}
            <T style={{ flex: 1 }} numberOfLines={1}>
              {item.name}
            </T>
            <IconButton icon={MoreHorizontal} label={say('More')} size={32} onPress={() => setActing(item)} />
            {item.kind === 'dir' ? <ChevronRight size={16} color={c.text2} /> : null}
          </Row>
        )}
      />
      <Sheet open={!!acting} onClose={closeActions} title={acting?.name}>
        {acting ? (
          <>
            {actionError ? (
              <ActionError style={{ paddingHorizontal: space.l, paddingBottom: space.s }}>{actionError}</ActionError>
            ) : null}
            <FileReadingActions
              computerId={params.computer}
              contextId={params.ctx}
              repoId={HOST_FILES_REPO}
              entry={acting}
              path={shownFilePath(HOST_FILES_REPO, acting.path)}
              busy={busy}
              setBusy={setBusy}
              onError={setActionError}
              onDone={closeActions}
            />
          </>
        ) : null}
      </Sheet>
    </Screen>
  )
}
