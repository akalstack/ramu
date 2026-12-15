import { useCallback, useEffect, useRef, useState } from 'react'
import { Platform, View } from 'react-native'
import { useRouter } from 'expo-router'
import { ARCHIVED_PAGE } from '@ramu/shared/archivedThreads'
import type { Task } from '@ramu/shared/types'
import { ago, useSay } from '../i18n'
import { space } from '../theme'
import { scoped, useLatestStore, useStoreFields } from '../runtime/store'
import { STANDALONE } from '../runtime/types'
import { useLoadState } from '../runtime/useLoadState'
import { showError, showToast, TOAST_MS } from '../runtime/toast'
import {
  archivedByText,
  archivedRows,
  moreArchived,
  nextArchivedCursor,
  withArchivedPage,
  type ArchivedHostPages,
  type ArchivedRow,
} from '../runtime/archivedThreads'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../components/Screen'
import { LoadingLine } from '../components/LoadingLine'
import { GroupRow } from '../components/ListRow'
import { Button, IconButton, InsetGroup, T } from '../components/ui'
import { Archive, ArchiveRestore, Trash2 } from '../icons'
import { PullRefresh } from '../components/PullRefresh'
import { useHostChanges } from '../runtime/useHostChanges'

/**
 * Settings › Threads › Archived: every archived chat and thread on the hosts that answer now, newest archived first, read
 * a page at a time. They are listed nowhere else. A row opens one read-only; Unarchive and Delete each offer Undo, and a
 * deletion is only sent once its Undo has gone.
 */
export default function ArchivedThreadsScreen() {
  const say = useSay()
  const router = useRouter()
  const edge = useScrolledUnderBar()
  const latest = useLatestStore()
  const { computers, projects } = useStoreFields((store) => ({
    computers: store.computers,
    projects: store.projects,
  }))
  const online = computers.filter((host) => host.status === 'online')
  const onlineKey = online.map((host) => host.id).join(',')
  const [pages, setPages] = useState<Record<string, ArchivedHostPages>>({})
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(false)
  // Rows unarchived or deleted here a moment ago, which their Undo may bring back.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const reads = useRef(0)

  const read = useCallback(() => {
    const hosts = onlineKey ? onlineKey.split(',') : []
    const run = ++reads.current
    if (!hosts.length) {
      setLoading(false)
      return
    }
    setLoading(true)
    void Promise.allSettled(
      hosts.map((hostId) =>
        latest()
          .invoke(hostId, 'tasks.archived', null, ARCHIVED_PAGE)
          .then((page) => ({ hostId, page })),
      ),
    ).then((results) => {
      if (run !== reads.current) return
      let next: Record<string, ArchivedHostPages> = {}
      for (const result of results)
        if (result.status === 'fulfilled') next = withArchivedPage(next, result.value.hostId, result.value.page, true)
      setPages(next)
      setError(results.every((result) => result.status === 'rejected'))
      setLoaded(true)
      setLoading(false)
    })
  }, [latest, onlineKey])
  useEffect(read, [read])
  // Archived or unarchived elsewhere: the host's threads are read again, as many as are shown, so none drop off.
  const shownPages = useRef(pages)
  shownPages.current = pages
  const reread = async (hostId: string) => {
    const wanted = Math.max(ARCHIVED_PAGE, shownPages.current[hostId]?.tasks.length ?? 0)
    let next: Record<string, ArchivedHostPages> = {}
    let cursor: ReturnType<typeof nextArchivedCursor> = null
    do {
      const page = await latest().invoke(hostId, 'tasks.archived', cursor, ARCHIVED_PAGE)
      next = withArchivedPage(next, hostId, page, !cursor)
      cursor = nextArchivedCursor(next[hostId])
    } while (cursor && (next[hostId]?.tasks.length ?? wanted) < wanted)
    setPages((held) => ({ ...held, ...next }))
  }
  useHostChanges(
    online.map((host) => host.id),
    ['workspace:changed'],
    (hostId) => void reread(hostId).catch(() => {}),
  )

  const readMore = () => {
    if (loadingMore) return
    const due = Object.entries(pages).flatMap(([hostId, held]) => {
      const cursor = nextArchivedCursor(held)
      return cursor ? [{ hostId, cursor }] : []
    })
    if (!due.length) return
    setLoadingMore(true)
    void Promise.allSettled(
      due.map(({ hostId, cursor }) =>
        latest()
          .invoke(hostId, 'tasks.archived', cursor, ARCHIVED_PAGE)
          .then((page) => setPages((held) => withArchivedPage(held, hostId, page, false))),
      ),
    ).then((results) => {
      setLoadingMore(false)
      const failed = results.find((result) => result.status === 'rejected')
      if (failed) showError(String((failed as PromiseRejectedResult).reason))
    })
  }

  const { state, slow, refreshing } = useLoadState({
    hasData: loaded,
    loading,
    offline: !online.length,
    error,
  })
  const rows = archivedRows(pages, hidden)
  const hide = (key: string, gone: boolean) =>
    setHidden((current) => {
      const next = new Set(current)
      if (gone) next.add(key)
      else next.delete(key)
      return next
    })

  const unarchive = (row: ArchivedRow) => {
    hide(row.key, true)
    void latest()
      .invoke(row.hostId, 'tasks.archive', row.task.id, false)
      .then(
        () =>
          showToast(say('Unarchived'), {
            label: 'undo',
            run: () => {
              const by = row.task.archivedBy
              void latest()
                .invoke(row.hostId, 'tasks.archive', row.task.id, true, ...(by ? ([by] as const) : []))
                .then(
                  () => hide(row.key, false),
                  (reason: unknown) => showError(String(reason)),
                )
            },
          }),
        (reason: unknown) => {
          hide(row.key, false)
          showError(String(reason))
        },
      )
  }

  const remove = (row: ArchivedRow) => {
    hide(row.key, true)
    let undone = false
    showToast(say('Deleted'), {
      label: 'undo',
      run: () => {
        undone = true
        hide(row.key, false)
      },
    })
    // Deleting cannot be taken back on the host, so it is only sent once Undo has had its time.
    setTimeout(() => {
      if (undone) return
      void latest()
        .invoke(row.hostId, 'tasks.delete', row.task.id, true)
        .then(
          () => setPages((held) => dropTask(held, row)),
          (reason: unknown) => {
            hide(row.key, false)
            showError(String(reason))
          },
        )
    }, TOAST_MS)
  }

  const projectName = (hostId: string, task: Task) =>
    task.projectId === STANDALONE
      ? undefined
      : projects.find((project) => project.id === scoped(hostId, task.projectId))?.name
  const hostName = (hostId: string) =>
    computers.length > 1 ? computers.find((host) => host.id === hostId)?.name : undefined
  const viewer = (hostId: string) => computers.find((host) => host.id === hostId)?.access === 'viewer'

  return (
    <Screen>
      <Header large scrollEdge collapsed={edge.scrolled} title={say('Archived')} />
      <PageScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: Platform.OS === 'android' ? 96 : space.xl * 2, gap: space.m }}
        refreshControl={<PullRefresh refreshing={refreshing} onRefresh={read} />}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{say('Archived')}</LargeTitle>
        <T tone="text2" style={{ paddingHorizontal: space.l }}>
          {say('Chats and threads you archived')}
        </T>
        {state === 'first-load' ? (
          slow ? (
            <LoadingLine label={say('Loading archived chats and threads…')} />
          ) : null
        ) : state === 'offline' ? (
          <T tone="text2" style={{ paddingHorizontal: space.l }}>
            {say('Connect to a host to see what is archived on it.')}
          </T>
        ) : state === 'error' ? (
          <View style={{ paddingHorizontal: space.l, gap: space.m, alignItems: 'flex-start' }}>
            <T tone="text2">{say('Couldn’t read archived chats and threads. This host may need an update.')}</T>
            <Button kind="secondary" size="sm" title={say('Retry')} onPress={read} />
          </View>
        ) : !rows.length && !moreArchived(pages) ? (
          <T tone="text2" style={{ paddingHorizontal: space.l }}>
            {say('Nothing archived')}
          </T>
        ) : (
          <>
            <InsetGroup>
              {rows.map((row) => (
                <GroupRow
                  key={row.key}
                  icon={Archive}
                  title={row.task.title}
                  detail={[
                    projectName(row.hostId, row.task),
                    hostName(row.hostId),
                    archivedByText(row.task.archivedBy, say),
                    row.task.archivedAt ? ago(row.task.archivedAt) : undefined,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  onPress={() =>
                    router.push({ pathname: '/chat/[id]', params: { id: scoped(row.hostId, row.task.id) } })
                  }
                  action={
                    viewer(row.hostId) ? undefined : (
                      <View style={{ flexDirection: 'row' }}>
                        <IconButton icon={ArchiveRestore} label={say('Unarchive')} onPress={() => unarchive(row)} />
                        <IconButton icon={Trash2} tone="bad" label={say('Delete')} onPress={() => remove(row)} />
                      </View>
                    )
                  }
                />
              ))}
            </InsetGroup>
            {moreArchived(pages) ? (
              <View style={{ paddingHorizontal: space.l, alignItems: 'flex-start' }}>
                <Button kind="secondary" size="sm" title={say('Show more')} busy={loadingMore} onPress={readMore} />
              </View>
            ) : null}
          </>
        )}
      </PageScrollView>
    </Screen>
  )
}

/** A deleted thread leaves what was read, so a refresh or Show more does not count it again. */
function dropTask(pages: Record<string, ArchivedHostPages>, row: ArchivedRow): Record<string, ArchivedHostPages> {
  const held = pages[row.hostId]
  if (!held) return pages
  return { ...pages, [row.hostId]: { ...held, tasks: held.tasks.filter((task) => task.id !== row.task.id) } }
}
