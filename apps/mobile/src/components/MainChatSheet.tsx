import { useEffect, useState } from 'react'
import { TextInput, View } from 'react-native'
import { MAIN_CHAT_LINK } from '@ramu/shared/chatLinks'
import { CheckCheck, Link2, MessageSquarePlus, Pencil, RotateCcw } from '../icons'
import { useSay } from '../i18n'
import { copyText, failed } from '../runtime/feedback'
import { useStore } from '../runtime/store'
import { font, radius, space, useTheme } from '../theme'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, Sheet } from './ui'
import { confirmClearChat } from './clearChat'

/**
 * The main chat's long-press actions, as the desktop's row menu has them: rename it (the name every device shows, as
 * chat_update sets it) or give it back "Main chat", mark it read, clear it, and copy a link that opens it.
 */
export function MainChatSheet({
  chat,
  onClose,
  onSaved,
}: {
  /** The host's main chat while the sheet is open; `name` is the one the person gave it, if any. */
  chat: { computerId: string; taskId: string; name?: string } | null
  onClose: () => void
  onSaved: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState('')
  useEffect(() => {
    setRenaming(false)
    setName(chat?.name ?? '')
  }, [chat])
  if (!chat) return null
  const viewOnly = store.computers.find((pc) => pc.id === chat.computerId)?.access === 'viewer'
  const rename = (next: string) =>
    void store.invoke(chat.computerId, 'ramuChat.rename', next).then(() => {
      onSaved()
      onClose()
    }, failed)
  const markRead = async () => {
    const notices = await store.invoke(chat.computerId, 'notices.list')
    await Promise.all(
      notices
        .filter((notice) => notice.taskId === chat.taskId && notice.kind === 'done')
        .map((notice) => store.invoke(chat.computerId, 'notices.dismiss', notice.id)),
    )
    onClose()
  }
  const title = chat.name || say('Main chat')
  return (
    <Sheet open onClose={onClose} title={renaming ? say('Rename main chat') : title}>
      {renaming ? (
        <View style={{ padding: space.l, gap: space.m }}>
          <TextInput
            autoFocus
            value={name}
            onChangeText={setName}
            placeholder={say('Main chat')}
            placeholderTextColor={c.text3}
            maxLength={80}
            returnKeyType="done"
            onSubmitEditing={() => name.trim() && rename(name.trim())}
            style={{
              color: c.text,
              fontSize: font.body,
              padding: space.m,
              borderRadius: radius.m,
              backgroundColor: c.raised2,
            }}
          />
          <View style={{ flexDirection: 'row', gap: space.s, justifyContent: 'flex-end' }}>
            <Button kind="ghost" title={say('Cancel')} onPress={() => setRenaming(false)} />
            <Button
              title={say('Save')}
              disabled={!name.trim() || name.trim() === title}
              onPress={() => rename(name.trim())}
            />
          </View>
        </View>
      ) : (
        <SheetGroup>
          {viewOnly ? null : <SheetOption icon={Pencil} title={say('Rename')} onPress={() => setRenaming(true)} />}
          {viewOnly || !chat.name ? null : (
            <SheetOption
              icon={RotateCcw}
              title={say('Reset name to “{0}”', { 0: say('Main chat') })}
              onPress={() => rename('')}
            />
          )}
          {viewOnly ? null : (
            <SheetOption icon={CheckCheck} title={say('Mark read')} onPress={() => void markRead().catch(failed)} />
          )}
          {viewOnly ? null : (
            <SheetOption
              icon={MessageSquarePlus}
              title={say('Clear…')}
              onPress={() => {
                const status = store.chats.find(
                  (entry) => entry.id === store.resolveChat(chat.computerId, chat.taskId),
                )?.status
                onClose()
                confirmClearChat(store, say, {
                  computerId: chat.computerId,
                  taskId: chat.taskId,
                  working: status === 'running' || status === 'needs-input',
                })
              }}
            />
          )}
          <SheetOption
            icon={Link2}
            title={say('Copy link')}
            onPress={() => {
              void copyText(MAIN_CHAT_LINK)
              onClose()
            }}
          />
        </SheetGroup>
      )}
    </Sheet>
  )
}
