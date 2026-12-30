import { useEffect, useState } from 'react'
import { Platform, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import {
  CHAT_CONTEXT_MAX,
  contextKey,
  contextRows,
  editContext,
  knownContext,
  withEdit,
  type ChatContextItem,
  type ContextEdit,
} from '@ramu/shared/chat/chatContext'
import { listHasSearch } from '@ramu/shared/search/listSearch'
import { ListSearch } from '../components/ListSearch'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../components/Screen'
import { SheetGroup, SheetOption } from '../components/SheetOptions'
import { ProjectIcon } from '../components/ProjectIcon'
import { Button, T } from '../components/ui'
import { useSay } from '../i18n'
import { Folder, FolderPlus } from '../icons'
import { pickFolder } from '../runtime/folderPick'
import { newChatContext, setNewChatContext } from '../runtime/newChatContext'
import { hostRepositories } from '../runtime/issueProject'
import { useStoreFields } from '../runtime/store'
import { space } from '../theme'

/**
 * The repositories and folders a chat works with, as on the desktop: a chat's own with `thread`, or without it those of
 * the chat being written on `host`.
 */
export default function ChatContextScreen() {
  const say = useSay()
  const router = useRouter()
  const edge = useScrolledUnderBar()
  const params = useLocalSearchParams<{ host: string; thread?: string }>()
  const { context, projects, computers, invoke, refresh } = useStoreFields((store) => ({
    context: store.chats.find((chat) => chat.computerId === params.host && chat.taskId === params.thread)?.context,
    projects: store.projects,
    computers: store.computers,
    invoke: store.invoke,
    refresh: store.refresh,
  }))
  const online = computers.find((pc) => pc.id === params.host)?.status === 'online'
  const repositories = hostRepositories(projects, params.host)
  // What is known shows at once; the computer's answer may replace it, and what the person changed goes over either.
  const [items, setItems] = useState<readonly ChatContextItem[] | null>(() =>
    params.thread ? knownContext(context) : newChatContext(params.host),
  )
  // What it opened with keeps the order of the rows.
  const [opened] = useState<readonly ChatContextItem[] | null>(items)
  const [edits, setEdits] = useState<readonly ContextEdit[]>([])
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [read, setRead] = useState(!params.thread)

  useEffect(() => {
    if (!params.thread || read) return
    let live = true
    void invoke(params.host, 'chats.context', params.thread).then(
      (entries) => {
        if (!live) return
        setError(null)
        setItems(entries)
        setRead(true)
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
    setEdits((current) => withEdit(current, item, true))
  }
  const save = async () => {
    if (!items) return
    if (!params.thread) {
      setNewChatContext(params.host, editContext(items, edits))
      router.back()
      return
    }
    setBusy(true)
    setError(null)
    try {
      // Read first: the answer may not be here yet, or another device may have changed the list since.
      const held = await invoke(params.host, 'chats.context', params.thread)
      await invoke(params.host, 'chats.setContext', params.thread, editContext(held, edits))
      void refresh(params.host)
      router.back()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      setBusy(false)
    }
  }

  const ticked = new Set(editContext(items ?? [], edits).map(contextKey))
  const full = ticked.size >= CHAT_CONTEXT_MAX
  const list = (search: string) =>
    contextRows({ repositories, opened: opened ?? [], items: items ?? [], edits, search })
  const rows = list(query)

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
          {!opened || listHasSearch(list('').length) ? (
            <ListSearch value={query} onChangeText={setQuery} label={say('Search repositories and folders…')} />
          ) : null}
          <SheetGroup>
            {rows.map(({ item, name, path }) => {
              const on = ticked.has(contextKey(item))
              return (
                <SheetOption
                  key={contextKey(item)}
                  icon={Folder}
                  leading={
                    item.kind === 'repository' ? (
                      <ProjectIcon
                        project={{ computerId: params.host, id: `${params.host}:${item.id}`, name }}
                        size={22}
                      />
                    ) : undefined
                  }
                  title={name}
                  {...(path ? { help: path } : {})}
                  selected={on}
                  multiple
                  disabled={!items || busy || (full && !on)}
                  onPress={() => setEdits((current) => withEdit(current, item, !on))}
                />
              )
            })}
            <SheetOption
              key="add-folder"
              icon={FolderPlus}
              title={say('Add folder…')}
              disabled={!items || busy || full || !online}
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
            disabled={!items || (!!params.thread && !online)}
            busy={busy}
            onPress={() => void save()}
          />
        </View>
      </PageScrollView>
    </Screen>
  )
}
