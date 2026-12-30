import { useCallback, useState } from 'react'
import { Alert, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { formatSize } from '@ramu/shared/formatSize'
import type { RepositoryBinding } from '@ramu/shared/types'
import { SCRATCHPAD_REPO, type ScratchpadFile, type ScratchpadListing } from '@ramu/shared/workspace/scratchpad'
import { Copy, FileText, FolderInput, MoreHorizontal, Trash2 } from '../icons'
import { FileIcon } from '../components/FileIcon'
import { LoadingLine } from '../components/LoadingLine'
import { ActionError, Header, HeaderButton, PageLegendList, Screen } from '../components/Screen'
import { SheetGroup, SheetOption } from '../components/SheetOptions'
import { Button, IconButton, Row, Segmented, Sheet, T, TextField } from '../components/ui'
import { OfflineNote } from '../components/HostUnreachable'
import { ago, useSay, useT } from '../i18n'
import { copyText } from '../runtime/feedback'
import { useStore } from '../runtime/store'
import { showToast } from '../runtime/toast'
import { font, space } from '../theme'

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/**
 * A thread's scratchpad on the phone: the scripts, logs and drafts its agent keeps outside the project, newest first.
 * A file opens in the file screen; its actions copy its path, move it into the project or delete it, and the header
 * clears the whole scratchpad.
 */
export default function Scratchpad() {
  const params = useLocalSearchParams<{ computer: string; ctx: string }>()
  const store = useStore()
  const router = useRouter()
  const say = useSay()
  const t = useT()
  const [listing, setListing] = useState<ScratchpadListing | null>(null)
  const [bindings, setBindings] = useState<RepositoryBinding[]>([])
  const [error, setError] = useState('')
  const [acting, setActing] = useState<ScratchpadFile | null>(null)
  const [moving, setMoving] = useState<{ repoId: string; target: string } | null>(null)
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState(false)
  const online = store.isOnline(params.computer)
  const viewOnly = store.computers.find((computer) => computer.id === params.computer)?.access === 'viewer'
  const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause))

  const load = useCallback(() => {
    setError('')
    return store
      .invoke(params.computer, 'scratchpad.list', params.ctx)
      .then(setListing)
      .catch((cause: unknown) => setError(message(cause)))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads the thread this screen was opened for
  }, [params.computer, params.ctx])
  useFocusEffect(
    useCallback(() => {
      if (!online) return
      void load()
      void store
        .invoke(params.computer, 'files.explorerBindings', params.ctx)
        .then((next) => setBindings(next.filter((binding) => binding.setupState === 'ready')))
        .catch(() => setBindings([]))
      // eslint-disable-next-line react-hooks/exhaustive-deps -- read again each time the screen is back in view
    }, [load, online]),
  )

  const close = () => {
    setActing(null)
    setMoving(null)
    setActionError('')
  }
  const act = async (work: () => Promise<unknown>, done?: string) => {
    setBusy(true)
    setActionError('')
    try {
      await work()
      close()
      if (done) showToast(done, undefined, { success: true })
      await load()
    } catch (cause) {
      setActionError(message(cause))
    } finally {
      setBusy(false)
    }
  }
  const clear = () =>
    Alert.alert(
      say('Clear scratchpad?'),
      say('All {0} files in the scratchpad will be deleted permanently. Its folder stays for the agent.', {
        0: listing?.count ?? 0,
      }),
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: say('Clear'),
          style: 'destructive',
          onPress: () =>
            void store.invoke(params.computer, 'scratchpad.clear', params.ctx).then(load, (cause: unknown) => {
              setError(message(cause))
            }),
        },
      ],
    )
  const used = listing
    ? listing.capBytes
      ? say('{0} of {1}', { 0: formatSize(listing.bytes), 1: formatSize(listing.capBytes) })
      : formatSize(listing.bytes)
    : ''

  return (
    <Screen bg="canvas">
      <Header
        title={say('Scratchpad')}
        subtitle={
          <T size={font.caption} tone="text2" numberOfLines={1}>
            {[store.computers.find((host) => host.id === params.computer)?.name, listing ? used : '']
              .filter(Boolean)
              .join(' · ')}
          </T>
        }
        right={
          <>
            {listing ? (
              <HeaderButton
                icon={Copy}
                label={say('Copy path')}
                systemIcon="doc.on.doc"
                onPress={() => void copyText(listing.path)}
              />
            ) : null}
            {listing?.count && !viewOnly ? (
              <HeaderButton icon={Trash2} label={say('Clear scratchpad')} systemIcon="trash" onPress={clear} />
            ) : null}
          </>
        }
      />
      <PageLegendList
        data={listing?.files ?? []}
        keyExtractor={(file) => file.path}
        estimatedItemSize={56}
        ListHeaderComponent={
          <View style={{ gap: space.s, paddingBottom: space.s, paddingHorizontal: space.l }}>
            {listing ? (
              <T size={font.caption} mono tone="text2" numberOfLines={2}>
                {listing.path}
              </T>
            ) : null}
            {!online ? <OfflineNote hostId={params.computer}>{t.explorerOffline}</OfflineNote> : null}
            {error ? <ActionError>{error}</ActionError> : null}
            {online && !listing && !error ? <LoadingLine /> : null}
            {listing?.full ? (
              <T tone="need" size={font.caption}>
                {say('The scratchpad is full ({0}). Its agent is told to clear room; delete files here to make some.', {
                  0: used,
                })}
              </T>
            ) : null}
            {listing && !listing.count ? (
              <T tone="text2">
                {say(
                  'Empty. The agent puts helper scripts, logs, downloads and drafts here instead of the repository.',
                )}
              </T>
            ) : null}
          </View>
        }
        ListFooterComponent={
          listing && listing.count > listing.files.length ? (
            <T tone="text2" style={{ padding: space.l }}>
              {say('Showing the newest {0} of {1} files.', {
                0: listing.files.length.toLocaleString(),
                1: listing.count.toLocaleString(),
              })}
            </T>
          ) : undefined
        }
        renderItem={({ item }) => (
          <Row
            accessibilityLabel={item.path}
            onPress={() =>
              router.push({
                pathname: '/file',
                params: { computer: params.computer, ctx: params.ctx, repoId: SCRATCHPAD_REPO, path: item.path },
              })
            }
            onLongPress={() => setActing(item)}
          >
            <FileIcon path={item.path} size={18} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T numberOfLines={1}>{baseName(item.path)}</T>
              <T size={font.caption} tone="text2" numberOfLines={1}>
                {[
                  item.path.includes('/') ? item.path.slice(0, item.path.lastIndexOf('/')) : '',
                  formatSize(item.bytes),
                  say(ago(item.modifiedAt)),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </T>
            </View>
            <IconButton icon={MoreHorizontal} label={say('More')} size={32} onPress={() => setActing(item)} />
          </Row>
        )}
      />
      <Sheet open={!!acting} onClose={close} title={acting ? baseName(acting.path) : undefined}>
        {acting && listing ? (
          <>
            {actionError ? (
              <ActionError style={{ paddingHorizontal: space.l, paddingBottom: space.s }}>{actionError}</ActionError>
            ) : null}
            {moving ? (
              <View style={{ paddingHorizontal: space.l, gap: space.m }}>
                <T tone="text2" size={font.caption}>
                  {say('Moves it out of the scratchpad into the thread’s working folder.')}
                </T>
                {bindings.length > 1 ? (
                  <Segmented
                    value={moving.repoId}
                    options={bindings.map((binding) => ({ key: binding.repoId, label: binding.repoName }))}
                    onChange={(repoId) => setMoving({ ...moving, repoId })}
                  />
                ) : null}
                <TextField
                  autoFocus
                  value={moving.target}
                  onChangeText={(target) => setMoving({ ...moving, target })}
                  accessibilityLabel={say('Path in the working folder')}
                  help={say('Path in the working folder')}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="done"
                />
                <Button
                  title={say('Move')}
                  busy={busy}
                  disabled={busy || !moving.target.trim()}
                  onPress={() =>
                    void act(
                      () =>
                        store.invoke(
                          params.computer,
                          'scratchpad.moveToProject',
                          params.ctx,
                          acting.path,
                          moving.repoId,
                          moving.target.trim(),
                        ),
                      say('Moved to the repository'),
                    )
                  }
                />
              </View>
            ) : (
              <SheetGroup>
                <SheetOption
                  icon={FileText}
                  title={say('Open')}
                  onPress={() => {
                    close()
                    router.push({
                      pathname: '/file',
                      params: {
                        computer: params.computer,
                        ctx: params.ctx,
                        repoId: SCRATCHPAD_REPO,
                        path: acting.path,
                      },
                    })
                  }}
                />
                <SheetOption
                  icon={Copy}
                  title={say('Copy path')}
                  onPress={() => {
                    void copyText(`${listing.path}/${acting.path}`)
                    close()
                  }}
                />
                <SheetOption
                  icon={FolderInput}
                  title={say('Move to repository…')}
                  disabled={viewOnly || !bindings.length}
                  onPress={() => bindings[0] && setMoving({ repoId: bindings[0].repoId, target: acting.path })}
                />
                <SheetOption
                  icon={Trash2}
                  title={say('Delete file')}
                  danger
                  disabled={viewOnly || busy}
                  onPress={() =>
                    Alert.alert(say('Delete permanently?'), acting.path, [
                      { text: say('Cancel'), style: 'cancel' },
                      {
                        text: say('Delete'),
                        style: 'destructive',
                        onPress: () =>
                          void act(() => store.invoke(params.computer, 'scratchpad.delete', params.ctx, acting.path)),
                      },
                    ])
                  }
                />
              </SheetGroup>
            )}
          </>
        ) : null}
      </Sheet>
    </Screen>
  )
}
