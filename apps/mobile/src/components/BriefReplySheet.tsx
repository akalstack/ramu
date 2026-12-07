import { useRef, useState } from 'react'
import { TextInput, View } from 'react-native'
import { BRIEF_DRAFT_MAX, type BriefReply } from '@ramu/shared/briefAccounts'
import { useSay } from '../i18n'
import { senderName } from '@ramu/shared/briefAccountText'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, radius, space, useTheme } from '../theme'
import { Button, Sheet, T } from './ui'

/**
 * The reply the brief drafted, to edit before it goes, as the desktop's Review reply opens it. The edit is kept on the
 * host when the sheet closes; Send… hands it to Main chat, whose send tool asks on its approval card, and opens that chat.
 */
export function BriefReplySheet({
  host,
  reply,
  writable,
  onClose,
  onChanged,
  openChat,
}: {
  host: string
  reply: BriefReply
  writable: boolean
  onClose: () => void
  onChanged: () => void
  openChat: (taskId: string) => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const [draft, setDraft] = useState(reply.draft)
  const [busy, setBusy] = useState(false)
  const kept = useRef(reply.draft)
  const keep = () => {
    if (!writable || draft === kept.current) return
    kept.current = draft
    void store.invoke(host, 'threads.briefDraft', reply.id, draft).then(onChanged, showError)
  }
  const close = () => {
    if (busy) return
    keep()
    onClose()
  }
  const send = () => {
    setBusy(true)
    void store.invoke(host, 'threads.briefSend', reply.id, draft.trim()).then(
      ({ taskId }) => {
        kept.current = draft
        setBusy(false)
        onClose()
        onChanged()
        openChat(taskId)
      },
      (error: unknown) => {
        setBusy(false)
        showError(error instanceof Error ? error.message : String(error))
      },
    )
  }
  return (
    <Sheet open onClose={close} title={reply.subject || say('(no subject)')} presentation="screen">
      <View style={{ paddingHorizontal: space.l, gap: space.m }}>
        <T size={font.caption} tone="muted" numberOfLines={1}>
          {[senderName(reply.from), reply.account].filter(Boolean).join(' · ')}
        </T>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onBlur={keep}
          maxLength={BRIEF_DRAFT_MAX}
          editable={writable && !busy}
          multiline
          autoFocus={writable}
          accessibilityLabel={say('Reply to {0}', { 0: senderName(reply.from) })}
          placeholderTextColor={c.placeholder}
          textAlignVertical="top"
          style={{
            color: c.text,
            backgroundColor: c.raised2,
            borderRadius: radius.m,
            paddingHorizontal: space.l,
            paddingVertical: space.m,
            fontSize: font.body,
            minHeight: 180,
            maxHeight: 360,
          }}
        />
        {writable ? (
          <>
            <T size={font.caption} tone="muted">
              {say('Main chat sends it once you approve. Nothing was sent yet.')}
            </T>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
              <Button title={say('Send…')} disabled={busy || !draft.trim()} onPress={send} />
            </View>
          </>
        ) : null}
      </View>
    </Sheet>
  )
}
