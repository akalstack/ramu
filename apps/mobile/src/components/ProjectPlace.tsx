import { useCallback, useEffect, useState } from 'react'
import { AppState, Pressable, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { isConversation } from '@ramu/shared/chat/conversations'
import { SUMMARY_SHOWN } from '@ramu/shared/chat/threadSummary'
import { ownFolderNotice, type OwnFolder } from '@ramu/shared/workspace/projectPlace'
import { Copy, Folder, Layers, SquareTerminal } from '../icons'
import { useSay } from '../i18n'
import { copyText } from '../runtime/feedback'
import { useLatestStore, useStoreValue } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { useProjectContext } from '../runtime/useProjectContext'
import { font, space } from '../theme'
import { ContextEntryRow, contextEntryCtx } from './ContextEntryRow'
import { SheetGroup, SheetOption } from './SheetOptions'
import { ViewAll } from './ViewAll'
import { T } from './ui'

/** How often a folder on a disconnected drive is looked for again, since plugging one in tells Ramu nothing. */
const AWAY_CHECK_MS = 10_000

/** A project's own folder, read again as the project works and the person comes back; undefined on an older host. */
function useOwnFolder(chat: Chat, enabled = true) {
  const latest = useLatestStore()
  const online = useStoreValue((store) => store.isOnline(chat.computerId))
  const [read, setRead] = useState<{ chat: string; folder: OwnFolder }>()
  const { id, computerId, taskId, lastActiveAt, status } = chat
  const wanted = enabled && online && !!taskId && status !== 'archived' && isConversation(chat)
  const check = useCallback(() => {
    if (!wanted) return
    void latest()
      .invoke(computerId, 'tasks.folder', taskId)
      .then(
        (folder) => setRead({ chat: id, folder }),
        // An older host cannot say, so nothing is claimed about the folder.
        () => {},
      )
  }, [wanted, latest, computerId, taskId, id])
  useFocusEffect(
    useCallback(() => {
      check()
      const app = AppState.addEventListener('change', (state) => state === 'active' && check())
      return () => app.remove()
    }, [check]),
  )
  useEffect(() => check(), [check, lastActiveAt])
  const folder = wanted && read?.chat === id ? read.folder : undefined
  const away = folder?.state === 'away'
  useEffect(() => {
    if (!away) return
    const timer = setInterval(check, AWAY_CHECK_MS)
    return () => clearInterval(timer)
  }, [away, check])
  return { folder, check }
}

/** Says above the message box that a project's folder is gone or its drive is not connected; nothing otherwise. */
export function ProjectFolderNote({ chat }: { chat: Chat }) {
  const say = useSay()
  const { folder, check } = useOwnFolder(chat)
  const notice = ownFolderNotice(folder)
  if (!notice) return null
  return (
    <View style={{ paddingHorizontal: space.l, paddingVertical: space.xs }}>
      <T size={font.caption} tone="need" accessibilityRole="alert">
        {say(notice.text, notice.values)}
      </T>
      <Pressable accessibilityRole="button" hitSlop={10} onPress={check} style={{ alignSelf: 'flex-start' }}>
        <T size={font.caption} weight="600">
          {say('Check again')}
        </T>
      </Pressable>
    </View>
  )
}

/**
 * Where a project works, in its details: its own folder, which opens in Files, and its Context, each entry
 * opening in Files. Its conversation names neither.
 */
export function ProjectPlaceGroups({
  chat,
  open,
  viewOnly,
  onContext,
  leave,
  leaveToList,
}: {
  chat: Chat
  /** The sheet is on screen, so its folder is read. */
  open: boolean
  viewOnly?: boolean
  /** Opens the Context to change it. */
  onContext?: (() => void) | undefined
  /** Closes the sheet, then goes on. */
  leave: (go: () => void) => void
  /** The same for a page that lists more of what the sheet shows, whose Back comes here again. */
  leaveToList: (go: () => void) => void
}) {
  const say = useSay()
  const router = useRouter()
  const { folder } = useOwnFolder(chat, open)
  const { entries, add, adding } = useProjectContext(chat, viewOnly)
  const browse = (ctx: string) =>
    leave(() => router.push({ pathname: '/explorer', params: { computer: chat.computerId, ctx } }))
  const path = folder?.path
  const gone = folder?.state === 'missing' ? say('Not there') : folder?.state === 'away' ? say('Not connected') : null
  return (
    <>
      <SheetGroup>
        <SheetOption
          key="folder"
          icon={Folder}
          title={say('Project folder')}
          help={[gone, path].filter(Boolean).join(' · ') || undefined}
          onPress={viewOnly ? undefined : () => browse(chat.taskId)}
        />
        {path ? (
          <SheetOption key="copy-path" icon={Copy} title={say('Copy path')} onPress={() => void copyText(path)} />
        ) : null}
        {viewOnly ? null : (
          <SheetOption
            key="terminal"
            icon={SquareTerminal}
            title={say('Open terminal here')}
            onPress={() => leave(() => router.push({ pathname: '/chat/[id]/terminal', params: { id: chat.id } }))}
          />
        )}
      </SheetGroup>
      {entries.length || onContext ? (
        <SheetGroup title={say('Context')}>
          {entries.slice(0, SUMMARY_SHOWN).map((entry) => (
            <ContextEntryRow
              key={contextEntryCtx(entry)}
              entry={entry}
              add={add}
              adding={adding}
              onPress={viewOnly ? undefined : () => browse(contextEntryCtx(entry))}
            />
          ))}
          {entries.length > SUMMARY_SHOWN ? (
            <ViewAll
              key="all"
              total={String(entries.length)}
              onPress={() =>
                leaveToList(() =>
                  router.push({ pathname: '/chat/[id]/work', params: { id: chat.id, kind: 'repositories' } }),
                )
              }
            />
          ) : null}
          {onContext ? (
            <SheetOption
              key="edit"
              icon={Layers}
              title={chat.contextItems ? say('Edit context') : say('Add context')}
              onPress={onContext}
            />
          ) : null}
        </SheetGroup>
      ) : null}
    </>
  )
}
