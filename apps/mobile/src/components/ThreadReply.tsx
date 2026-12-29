import { useState } from 'react'
import { View } from 'react-native'
import { useSay } from '../i18n'
import { useLatestStore, useStore } from '../runtime/store'
import { font, space } from '../theme'
import { CommentField } from './PullRequestComments'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, Sheet, T } from './ui'
import { SheetSlot } from './SheetSlot'

/**
 * Answering a review thread on the phone where it is read: Reply opens a box under it, with Reply and resolve beside
 * Reply, and Resolve or Reopen closes or brings back the thread, as on the desktop. A comment on the pull request
 * itself is answered with the same box, named for what it answers and saying where the reply goes.
 */
export function ThreadReply({
  draftKey,
  resolved,
  resolvable,
  disabled,
  onReply,
  onStatus,
  label,
  note,
  closeAs = [],
}: {
  /** Where the typed reply is kept until it is posted. */
  draftKey: string
  resolved: boolean
  resolvable: boolean
  disabled: boolean
  onReply: (body: string) => Promise<boolean>
  onStatus?: (resolve: boolean) => Promise<boolean>
  /** Closing statuses past Resolve the service has, such as Azure DevOps's Won't fix, already translated. */
  closeAs?: { key: string; label: string; onPress: () => void }[]
  /** The field's accessible name; a review thread's by default. */
  label?: string
  /** A line under the field, for a reply that does not land where it is written. */
  note?: string
}) {
  const say = useSay()
  const store = useStore()
  const latestStore = useLatestStore()
  const body = store.drafts[draftKey] ?? ''
  const setBody = (text: string) => store.setDraft(draftKey, text)
  const [open, setOpen] = useState(!!body.trim())
  const [choosing, setChoosing] = useState(false)
  const send = async (andResolve: boolean) => {
    // The reply shows under the thread at once; the words come back, before anything typed since, if it is refused.
    const text = body.trim()
    setBody('')
    setOpen(false)
    if (await onReply(text)) {
      if (andResolve) await onStatus?.(true)
      return
    }
    const now = latestStore().drafts[draftKey] ?? ''
    latestStore().setDraft(draftKey, now.trim() ? `${text}\n\n${now}` : text)
    setOpen(true)
  }
  if (!open)
    return (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
        <Button size="sm" kind="secondary" title={say('Reply')} disabled={disabled} onPress={() => setOpen(true)} />
        {resolvable && onStatus ? (
          <Button
            size="sm"
            kind="ghost"
            title={resolved ? say('Reopen') : say('Resolve')}
            disabled={disabled}
            onPress={() => void onStatus(!resolved)}
          />
        ) : null}
        {resolvable && !resolved && closeAs.length ? (
          <Button
            size="sm"
            kind="ghost"
            title={say('Close thread as…')}
            disabled={disabled}
            onPress={() => setChoosing(true)}
          />
        ) : null}
        <SheetSlot>
          {choosing ? (
            <Sheet open onClose={() => setChoosing(false)} title={say('Close thread as…')}>
              <SheetGroup>
                {closeAs.map((choice) => (
                  <SheetOption
                    key={choice.key}
                    title={choice.label}
                    onPress={() => {
                      setChoosing(false)
                      choice.onPress()
                    }}
                  />
                ))}
              </SheetGroup>
            </Sheet>
          ) : null}
        </SheetSlot>
      </View>
    )
  return (
    <View style={{ gap: space.s }}>
      <CommentField
        value={body}
        onChangeText={setBody}
        label={label ?? say('Reply to this thread')}
        placeholder={say('Reply. Markdown works.')}
      />
      {note ? (
        <T size={font.caption} tone="text2">
          {note}
        </T>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.s }}>
        <Button kind="ghost" title={say('Cancel')} disabled={disabled} onPress={() => setOpen(false)} />
        {resolvable && onStatus && !resolved ? (
          <Button
            kind="secondary"
            title={say('Reply and resolve')}
            disabled={disabled || !body.trim()}
            onPress={() => void send(true)}
          />
        ) : null}
        <Button title={say('Reply')} disabled={disabled || !body.trim()} onPress={() => void send(false)} />
      </View>
    </View>
  )
}
