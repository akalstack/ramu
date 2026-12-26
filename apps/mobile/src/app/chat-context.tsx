import { useEffect, useState } from 'react'
import { Platform, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { CHAT_CONTEXT_MAX, contextKey, toggleContext, type ChatContextItem } from '@ramu/shared/chat/chatContext'
import { folderName } from '@ramu/shared/workspace/hostFolders'
import { ListSearch } from '../components/ListSearch'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../components/Screen'
import { SheetGroup, SheetOption } from '../components/SheetOptions'
import { Button, T } from '../components/ui'
import { useSay } from '../i18n'
import { Folder, FolderGit2, FolderPlus } from '../icons'
import { pickFolder } from '../runtime/folderPick'
import { newChatContext, setNewChatContext } from '../runtime/newChatContext'
import { useStoreFields } from '../runtime/store'
import { space } from '../theme'

/** Rows from which finding one by name is quicker than looking. */
const SEARCH_FROM = 8

/**
 * The repositories and folders a chat works with, as on the desktop: a chat's own with `thread`, or without it those of
 * the chat being written on `host`.
 */
export default function ChatContextScreen() {
  const say = useSay()
  const router = useRouter()
  const edge = useScrolledUnderBar()
  const params = useLocalSearchParams<{ host: string; thread?: string }>()
  const { projects, computers, invoke, refresh } = useStoreFields((store) => ({
    projects: store.projects,
    computers: store.computers,
    invoke: store.invoke,
    refresh: store.refresh,
  }))
  const online = computers.find((pc) => pc.id === params.host)?.status === 'online'
  const repositories = projects.filter((project) => project.computerId === params.host)
  const [chosen, setChosen] = useState<readonly ChatContextItem[] | null>(
    params.thread ? null : newChatContext(params.host),
  )
  // Folders stay listed after they are turned off, so a slip is one tap to undo.
  const [folders, setFolders] = useState<string[]>(() => foldersOf(params.thread ? [] : newChatContext(params.host)))
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const read = chosen !== null

  useEffect(() => {
    if (!params.thread || read) return
    let live = true
    void invoke(params.host, 'chats.context', params.thread).then(
      (entries) => {
        if (!live) return
        setError(null)
        setChosen(entries)
        setFolders(foldersOf(entries))
      },
      (reason: unknown) => live && setError(reason instanceof Error ? reason.message : String(reason)),
    )
    return () => {
      live = false
    }
  }, [invoke, params.host, params.thread, online, read])

  const addFolder = async () => {
    const path = await pickFolder(() =>
      router.push({ pathname: '/folders', params: { purpose: 'context', computer: params.host } }),
    )
    if (!path) return
    const known = repositories.find((project) => project.root === path)
    const item: ChatContextItem = known ? { kind: 'repository', id: known.id } : { kind: 'folder', path }
    if (!known) setFolders((current) => (current.includes(path) ? current : [...current, path]))
    setChosen((current) =>
      current?.some((other) => contextKey(other) === contextKey(item)) ? current : [...(current ?? []), item],
    )
  }
  const save = async () => {
    if (!chosen) return
    if (!params.thread) {
      setNewChatContext(params.host, chosen)
      router.back()
      return
    }
    setBusy(true)
    setError(null)
    try {
      await invoke(params.host, 'chats.setContext', params.thread, [...chosen])
      void refresh(params.host)
      router.back()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      setBusy(false)
    }
  }

  const ticked = new Set(chosen?.map(contextKey))
  const full = ticked.size >= CHAT_CONTEXT_MAX
  const wanted = query.trim().toLowerCase()
  const rows = [
    ...folders.map((path) => ({
      item: { kind: 'folder', path } satisfies ChatContextItem,
      name: folderName(path),
      path,
      icon: Folder,
    })),
    ...repositories.map((project) => ({
      item: { kind: 'repository', id: project.id } satisfies ChatContextItem,
      name: project.name,
      path: project.root,
      icon: FolderGit2,
    })),
  ].filter((row) => !wanted || row.name.toLowerCase().includes(wanted))

  return (
    <Screen>
      <Header large scrollEdge collapsed={edge.scrolled} title={say('Project context')} />
      <PageScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: Platform.OS === 'android' ? 96 : space.xl * 2, gap: space.m }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{say('Project context')}</LargeTitle>
        <T tone="text2" style={{ paddingHorizontal: space.l }}>
          {say('Ramu looks here first. Optional, and you can change it any time.')}
        </T>
        <View style={{ paddingHorizontal: space.l, gap: space.m }}>
          {folders.length + repositories.length >= SEARCH_FROM ? (
            <ListSearch value={query} onChangeText={setQuery} label={say('Search repositories and folders…')} />
          ) : null}
          <SheetGroup>
            {rows.map(({ item, name, path, icon }) => {
              const on = ticked.has(contextKey(item))
              return (
                <SheetOption
                  key={contextKey(item)}
                  icon={icon}
                  title={name}
                  {...(path ? { help: path } : {})}
                  selected={on}
                  multiple
                  disabled={!read || busy || (full && !on)}
                  onPress={() => setChosen((current) => current && toggleContext(current, item))}
                />
              )
            })}
            <SheetOption
              key="add-folder"
              icon={FolderPlus}
              title={say('Add folder…')}
              disabled={!read || busy || full || !online}
              onPress={() => void addFolder()}
            />
          </SheetGroup>
          {error ? (
            <T tone="bad" accessibilityRole="alert">
              {error}
            </T>
          ) : null}
          <Button
            title={say('Save')}
            disabled={!read || (!!params.thread && !online)}
            busy={busy}
            onPress={() => void save()}
          />
        </View>
      </PageScrollView>
    </Screen>
  )
}

const foldersOf = (items: readonly ChatContextItem[]) =>
  items.flatMap((item) => (item.kind === 'folder' ? [item.path] : []))
