import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { Clock3 } from '../icons'
import { threadsHeldWith, type BulkModelItemRequest } from '@ramu/shared/chat/bulkModelChange'
import { autoResumeOverride } from '@ramu/shared/chat/limitPolicy'
import { limitHolder } from '@ramu/shared/chat/providerWait'
import { useAccountLabel } from '../runtime/accountNames'
import { chatMoveLabel, followChoice, type LimitChoice } from '@ramu/shared/chat/startLimit'
import { noFallbackText } from '@ramu/shared/providers/fallbackRows'
import { space } from '../theme'
import { fill, useSay, useT } from '../i18n'
import { useStore } from '../runtime/store'
import { autoResumeMenu, limitTrayModel, limitWaitOf } from '../runtime/limitTray'
import { threadChoice } from '../runtime/modelPick'
import type { Chat } from '../runtime/types'
import { Option } from './ChoiceOption'
import { ModelChip, type ModelChoice } from './Composer'
import { ComposerNotice } from './ComposerNotice'
import { SetUpFallback, useMoveItems, useMoveName } from './LimitMoves'
import { useNextRoute } from './ProviderRouteChip'
import { Button, Sheet, T } from './ui'
import { SheetGroup, SheetOption } from './SheetOptions'

const timeOf = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** The thread's own Auto-resume choice as three rows: Use default (on/off), On, Off. Used by the tray and the agent settings sheet. */
export function AutoResumeRows({ chatId, onPicked }: { chatId: string; onPicked?: () => void }) {
  const store = useStore()
  const t = useT()
  const chat = store.chats.find((entry) => entry.id === chatId)
  if (!chat) return null
  const items = autoResumeMenu(chat.settings, store.appPreferences[chat.computerId]?.fallback)
  return (
    <SheetGroup title={t.autoResume} footer={t.autoResumeHint}>
      {items.map((item) => (
        <SheetOption
          key={item.choice}
          title={t.autoResumeText[item.label] ?? item.label}
          selected={item.selected}
          disabled={!store.isOnline(chat.computerId)}
          onPress={() => {
            if (!item.selected) store.setAutoResume(chat.id, autoResumeOverride(item.choice))
            onPicked?.()
          }}
        />
      ))}
    </SheetGroup>
  )
}

/**
 * One line above the composer while a thread is held at a usage limit: the cause, when a message sent now goes out, and
 * a Try again / Try anyway / Resume button. Tapping it explains the wait and holds this thread's Auto-resume choice.
 * The thread is never failed. Under it, `LimitMoveRows` offers where else to continue.
 */
export function LimitTray({ chatId, follow }: { chatId: string; follow?: LimitFollow }) {
  const store = useStore()
  const say = useSay()
  const t = useT()
  const [open, setOpen] = useState(false)
  const [trying, setTrying] = useState(false)
  const [still, setStill] = useState(false)
  const chat = store.chats.find((entry) => entry.id === chatId)
  const wait = chat ? limitWaitOf(chat.items, chat.doneAt) : null
  const route = useNextRoute(wait && !wait.network ? chat : undefined)
  const login = useAccountLabel(chat?.computerId, 'mention')
  // A new wait (a new reset time) starts clean; "Still limited" belongs to the try that just failed.
  useEffect(() => setStill(false), [wait?.retryAt])
  if (!chat || !wait) return null
  const model = limitTrayModel(wait, chat.settings, store.appPreferences[chat.computerId]?.fallback, {
    stillLimited: still,
  })
  const time = model.resetAt !== undefined ? timeOf(model.resetAt) : ''
  // Whose reset it waits for, so a thread moved to the person's choice says it waits on that one.
  const holder = limitHolder(wait, wait.provider ? login(wait.provider, wait.accountId) : null)
  const title =
    holder && model.title === 'limitReached'
      ? say('{0} limit reached', { 0: holder })
      : holder && model.title === 'limitStill'
        ? say('{0} still limited', { 0: holder })
        : t[model.title]
  const detail = fill(t[model.detail], time)
  const button = model.action === 'resume' ? t.resume : model.action === 'try-again' ? t.tryAgain : t.tryAnyway
  const tryNow = () => {
    if (trying || !store.isOnline(chat.computerId)) return
    setTrying(true)
    void store.retryLimitNow(chat.id).then((result) => {
      setTrying(false)
      // Only a try that was answered and did not get through is "Still limited"; a failure is reported by the store.
      if (result && !result.resumed) setStill(true)
    })
  }
  const offline = !store.isOnline(chat.computerId)
  const why = route.noFallback && model.title !== 'limitHasReset' ? say(noFallbackText(route.noFallback)) : null
  const sends = model.autoResume.value && time ? say('queued until {0}', { 0: time }) : say('new messages are queued')
  return (
    <>
      <ComposerNotice
        icon={Clock3}
        title={title}
        detail={why ? `${sends}. ${why}` : sends}
        lines={why ? 2 : 1}
        warn={model.title !== 'limitHasReset'}
        action={{ label: button, primary: model.primary, disabled: trying || offline, onPress: tryNow }}
        onOpen={() => setOpen(true)}
      />
      {wait.network ? null : <LimitMoveRows chat={chat} route={route} follow={follow} />}
      <Sheet open={open} onClose={() => setOpen(false)} title={title}>
        <T tone="text2" style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
          {`${detail.charAt(0).toUpperCase() + detail.slice(1)} · ${say('new messages are queued')}`}
          {why ? `. ${why}` : ''}
        </T>
        {store.appPreferences[chat.computerId] ? (
          <AutoResumeRows chatId={chat.id} onPicked={() => setOpen(false)} />
        ) : null}
      </Sheet>
    </>
  )
}

/** Told what takes the ticked threads along when the person picks a model in the message box; null once it is gone. */
type LimitFollow = (take: ((next: ModelChoice) => void) | null) => void

/**
 * As on the desktop: one button for the best place with room, the model picker for any other, and whether the threads
 * held with the chat go along. It can be another subscription login, so only a press takes it.
 */
function LimitMoveRows({
  chat,
  route: { choice, noFallback },
  follow,
}: {
  chat: Chat
  route: Pick<ReturnType<typeof useNextRoute>, 'choice' | 'noFallback'>
  follow?: LimitFollow
}) {
  const store = useStore()
  const say = useSay()
  const moveItems = useMoveItems(chat.computerId)
  const nameOf = useMoveName(chat.computerId)
  const [busy, setBusy] = useState(false)
  const [picking, setPicking] = useState(false)
  // Moving a thread that has done nothing hands nothing over, so those go along unless the person says otherwise.
  const [takesUnbegun, setTakesUnbegun] = useState(true)
  const [takesBegun, setTakesBegun] = useState(false)
  const runs = threadChoice(chat)
  const login = runs.settings?.accountId ?? 'default'
  const on: LimitChoice = {
    provider: runs.provider,
    model: runs.model,
    effort: (runs.effort || null) as LimitChoice['effort'],
    accountId: login,
  }
  const held = threadsHeldWith(
    chat,
    on,
    store.chats,
    (entry) => entry.computerId,
    (entry) => entry.taskId,
  )
  const along = (to: LimitChoice): BulkModelItemRequest[] =>
    [...(takesUnbegun ? held.unbegun : []), ...(takesBegun ? held.begun : [])].map((thread) => {
      const { accountId, ...rest } = followChoice(thread.on, to)
      // A provider picked without a login starts on its selected one, which the host fills in.
      return { taskId: thread.taskId, choice: accountId ? { ...rest, accountId } : rest }
    })
  const take = (next: ModelChoice) => {
    const accountId = next.settings?.accountId ?? (next.provider === on.provider ? on.accountId : '')
    if (next.provider === on.provider && next.model === on.model && accountId === on.accountId) return
    const items = along({
      provider: next.provider,
      model: next.model,
      effort: (next.effort || null) as LimitChoice['effort'],
      serviceTier: next.settings?.serviceTier ?? 'standard',
      accountId,
    })
    if (items.length) void moveItems(items)
  }
  useEffect(() => {
    follow?.(take)
    return () => follow?.(null)
  })

  const viewer = store.computers.some((pc) => pc.id === chat.computerId && pc.access === 'viewer')
  if (viewer || !chat.sessionId || !store.isOnline(chat.computerId)) return null
  const words = choice && chatMoveLabel(nameOf({ on, to: choice }))
  return (
    <View style={{ gap: space.s, paddingHorizontal: space.m, paddingVertical: space.s }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s }}>
        {choice && words ? (
          <Button
            kind="primary"
            size="sm"
            title={say(words.text, words.values)}
            disabled={busy}
            onPress={() => {
              setBusy(true)
              void moveItems([{ taskId: chat.taskId, choice }, ...along(choice)]).finally(() => setBusy(false))
            }}
          />
        ) : null}
        <Button
          kind="secondary"
          size="sm"
          title={say('Choose another…')}
          disabled={busy}
          onPress={() => setPicking(true)}
        />
        {noFallback ? <SetUpFallback computerId={chat.computerId} reason={noFallback} /> : null}
      </View>
      {held.unbegun.length ? (
        <Option
          multi
          selected={takesUnbegun}
          label={
            held.unbegun.length > 1
              ? say('Also move its {0} waiting threads', { 0: held.unbegun.length })
              : say('Also move its waiting thread')
          }
          onPress={busy ? undefined : () => setTakesUnbegun(!takesUnbegun)}
        />
      ) : null}
      {held.begun.length ? (
        <Option
          multi
          selected={takesBegun}
          label={
            held.begun.length > 1
              ? say('Also move {0} threads with work done', { 0: held.begun.length })
              : say('Also move 1 thread with work done')
          }
          onPress={busy ? undefined : () => setTakesBegun(!takesBegun)}
        />
      ) : null}
      <ModelChip
        value={runs}
        computerId={chat.computerId}
        open={picking}
        onClose={() => setPicking(false)}
        onChange={(next) => {
          take(next)
          void store.setModel(chat.id, next.provider, next.model, next.effort, next.settings)
        }}
      />
    </View>
  )
}
