import { useEffect, useRef, useCallback, useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { isConversation } from '@ramu/shared/chat/conversations'
import { approvalCommand, pendingApproval } from '../runtime/approvals'
import { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { useSay } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
import { RequestLoading, useRequestLoad } from './InputRequests'
import { StatusGlyph } from './StatusGlyph'
import { ApprovalsAboveComposer, InlineRequests, StepAside, TranscriptItemView } from './Transcript'
import { Button, Sheet, T } from './ui'
import { afterDismissals } from '../runtime/presentation'

/**
 * One approval as a bottom sheet, the same from the thread, Needs you and a notification: where it runs, the question,
 * the exact command, why it is needed, then a thumb-sized Allow once with Always in this thread and Deny under it. An
 * approval with more to check first (sensitive data going out, a new project's folder, a host to link) shows its full
 * card instead, so nothing is allowed blind. `onOpenThread` offers to reply in the thread instead.
 */
export function ApprovalSheet({
  chat,
  open,
  onClose,
  onOpenThread,
}: {
  chat: Chat
  open: boolean
  onClose: () => void
  onOpenThread?: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const router = useRouter()
  const item = pendingApproval(chat)
  const online = store.isOnline(chat.computerId)
  const host = store.computers.find((pc) => pc.id === chat.computerId)?.name ?? ''
  const load = useRequestLoad(chat, open && !item)
  // Picking a folder is a screen of its own, which would open unseen under this sheet.
  const [away, setAway] = useState(false)
  const stepAside = useCallback((step: () => Promise<void>) => {
    setAway(true)
    afterDismissals(() => void step().finally(() => setAway(false)))
  }, [])
  // Answered here or elsewhere (the desktop, another phone): the sheet has nothing left to ask.
  const seen = useRef(false)
  if (item) seen.current = true
  useEffect(() => {
    if (open && !item && seen.current) onClose()
  }, [open, item, onClose])
  const openThread =
    onOpenThread ??
    (() => {
      onClose()
      afterDismissals(() => router.push({ pathname: '/chat/[id]', params: { id: chat.id } }))
    })
  const decide = (decision: 'allow' | 'deny', scope?: 'thread') => {
    if (!item) return
    store.decide(chat.id, item.id, decision, scope)
    onClose()
  }
  const full = !!item && (!!item.outward || !!item.projectLocation || !!item.hostLink)
  const command = item ? approvalCommand(item) : null
  const told = item ? (item.view.reason ?? (item.view.summary?.kind === 'text' ? item.view.summary.text : null)) : null
  // A summary that only repeats the command adds nothing under it.
  const why = told && told.trim() !== command?.trim() ? told : null
  return (
    <Sheet open={open && !away} onClose={onClose}>
      <View style={{ paddingHorizontal: space.l, paddingBottom: space.l, gap: space.m }}>
        <T size={font.control} tone="text2" numberOfLines={1}>
          {[chat.title, host].filter(Boolean).join(' · ')}
        </T>
        {!item ? (
          <RequestLoading load={load} />
        ) : full ? (
          // The thread screen leaves waiting approvals out of its transcript, as this sheet answers them; its card
          // here must not be left out with them.
          <ApprovalsAboveComposer.Provider value={false}>
            <InlineRequests.Provider value>
              <StepAside.Provider value={stepAside}>
                <TranscriptItemView item={item} chat={chat} />
              </StepAside.Provider>
            </InlineRequests.Provider>
          </ApprovalsAboveComposer.Provider>
        ) : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
              <StatusGlyph status="needs-you" size={16} label={null} />
              <T size={font.title} weight="600" style={{ flex: 1 }} accessibilityRole="header">
                {say(item.view.question.text, item.view.question.values)}
              </T>
            </View>
            {command ? (
              <View
                style={{
                  backgroundColor: c.code,
                  borderRadius: radius.m,
                  borderWidth: 1,
                  borderColor: c.line,
                  paddingHorizontal: space.m,
                  paddingVertical: space.m,
                }}
              >
                <T size={font.body} mono selectable numberOfLines={6}>
                  {command}
                </T>
              </View>
            ) : null}
            {why ? (
              <T tone="text2" numberOfLines={4} style={{ lineHeight: 21 }}>
                {why}
              </T>
            ) : null}
            {item.fullAccess ? (
              <T size={font.caption} tone="text2">
                {item.fullAccess.reason ?? say('Full access still asks for this.')}
              </T>
            ) : null}
            {online ? (
              <View style={{ gap: space.s, marginTop: space.xs }}>
                <Button
                  title={say('Allow once')}
                  accessibilityLabel={`${say('Allow once')}. ${say('Applies to this request only.')}`}
                  decision="allow"
                  onPress={() => decide('allow')}
                  size="lg"
                />
                {/* Buttons size to their words, so the longer Indonesian labels wrap inside rather than clip. */}
                <View style={{ flexDirection: 'row', gap: space.s }}>
                  {item.inThread ? (
                    <Button
                      kind="secondary"
                      title={say('Always in this thread')}
                      decision="allow"
                      onPress={() => decide('allow', 'thread')}
                      size="lg"
                      style={{ flex: 1 }}
                    />
                  ) : null}
                  <Button
                    kind="destructive"
                    title={say('Deny')}
                    decision="deny"
                    onPress={() => decide('deny')}
                    size="lg"
                    style={{ flex: 1 }}
                  />
                </View>
              </View>
            ) : (
              <T tone="text2">{say('Reconnect to answer this request.')}</T>
            )}
          </>
        )}
        <Button
          kind="ghost"
          title={
            item
              ? say(isConversation(chat) ? 'Open project to reply instead' : 'Open thread to reply instead')
              : say(isConversation(chat) ? 'Open project' : 'Open thread')
          }
          onPress={openThread}
        />
      </View>
    </Sheet>
  )
}
