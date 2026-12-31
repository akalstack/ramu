import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { Clock3 } from '../icons'
import { ASKER_PROVIDERS, SWITCH_BACK } from '@ramu/shared/providers/askers'
import { threadsHeldWith, type BulkModelItemRequest } from '@ramu/shared/chat/bulkModelChange'
import { autoResumeOverride } from '@ramu/shared/chat/limitPolicy'
import { limitHolder } from '@ramu/shared/chat/providerWait'
import { useAccountLabel } from '../runtime/accountNames'
import { chatMoveLabel, followChoice, type LimitChoice } from '@ramu/shared/chat/startLimit'
import { noFallbackText } from '@ramu/shared/providers/fallbackRows'
import { space, useTheme } from '../theme'
import { fill, useSay, useT } from '../i18n'
import { useStore } from '../runtime/store'
import { autoResumeMenu, limitTrayModel, limitWaitOf } from '../runtime/limitTray'
import { threadChoice } from '../runtime/modelPick'
import type { Chat } from '../runtime/types'
import { Option, OptionGroup } from './ChoiceOption'
import { ModelChip, type ModelChoice } from './Composer'
import { LoginSheet, useOtherLogins } from './LimitLogins'
import { StateNotice, type StateNoticeAction } from './StateNotice'
import { SetUpFallback, useMoveItems, useMoveName } from './LimitMoves'
import { useNextRoute } from './ProviderRouteChip'
import { Button, T } from './ui'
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
 * A thread held at a usage limit: the cause, when a message sent now goes out, and Try again / Try anyway / Resume. The
 * thread is never failed. Null while it is not at one. A model picked in the message box takes the ticked threads along
 * (`follow`) whether or not the rest of it is open.
 */
export function useLimit(chat: Chat | undefined, follow?: LimitFollow) {
  const store = useStore()
  const say = useSay()
  const t = useT()
  const [trying, setTrying] = useState(false)
  const [still, setStill] = useState(false)
  const wait = chat ? limitWaitOf(chat.items, chat.doneAt) : null
  const movable = wait && !wait.network ? chat : undefined
  const route = useNextRoute(movable)
  const move = useLimitMove(movable, route, follow)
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
  const offline = !store.isOnline(chat.computerId)
  const why = route.noFallback && model.title !== 'limitHasReset' ? say(noFallbackText(route.noFallback)) : null
  const sends = model.autoResume.value && time ? say('queued until {0}', { 0: time }) : say('new messages are queued')
  return {
    title,
    detail: sends,
    warn: model.title !== 'limitHasReset',
    /** All of it, for the sheet. */
    whole: `${detail.charAt(0).toUpperCase() + detail.slice(1)} · ${say('new messages are queued')}${why ? `. ${why}` : ''}`,
    move,
    action: {
      label:
        model.action === 'switch-back'
          ? say(SWITCH_BACK)
          : model.action === 'resume'
            ? t.resume
            : model.action === 'try-again'
              ? t.tryAgain
              : t.tryAnyway,
      primary: model.primary,
      disabled: trying || offline,
      onPress: () => {
        if (trying || offline) return
        setTrying(true)
        void store.retryLimitNow(chat.id).then((result) => {
          setTrying(false)
          // Only a try that was answered and did not get through is "Still limited"; a failure is reported by the store.
          if (result && !result.resumed) setStill(true)
        })
      },
    },
  }
}

/** The other logins of a chat at its limit and the model picker behind them, opened by the arrow on its line. */
export function LimitLoginSheet({
  chat,
  move,
}: {
  chat: Chat
  move: NonNullable<NonNullable<ReturnType<typeof useLimit>>['move']>
}) {
  const store = useStore()
  const [picking, setPicking] = useState(false)
  return (
    <>
      <LoginSheet
        computerId={chat.computerId}
        logins={move.logins}
        open={move.choosing}
        onClose={() => move.setChoosing(false)}
        onPick={move.pick}
        onOtherModel={() => setPicking(true)}
      />
      <ModelChip
        value={move.runs}
        computerId={chat.computerId}
        asks={chat.channel?.asks}
        open={picking}
        onClose={() => setPicking(false)}
        onChange={(next) => {
          move.take(next)
          void store.setModel(chat.id, next.provider, next.model, next.effort, next.settings)
        }}
      />
    </>
  )
}

/** What a limit's line opens: the wait in full, where else to continue and this thread's Auto-resume choice. */
export function LimitDetails({
  chat,
  limit,
  onDone,
}: {
  chat: Chat
  limit: NonNullable<ReturnType<typeof useLimit>>
  onDone: () => void
}) {
  const store = useStore()
  return (
    <>
      <T tone="text2" style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
        {limit.whole}
      </T>
      {limit.move ? <LimitMoveRows chat={chat} move={limit.move} retry={limit.action} /> : null}
      {store.appPreferences[chat.computerId] ? <AutoResumeRows chatId={chat.id} onPicked={onDone} /> : null}
    </>
  )
}

/** The limit as the sheet of the activity row shows it, while a try is under way. */
export function LimitTray({ chat, onDone }: { chat: Chat; onDone: () => void }) {
  const { c } = useTheme()
  const limit = useLimit(chat)
  if (!limit) return null
  return (
    <>
      <StateNotice
        mark={<Clock3 size={15} color={c.text2} />}
        title={limit.title}
        detail={limit.detail}
        action={limit.action}
      />
      <LimitDetails chat={chat} limit={limit} onDone={onDone} />
    </>
  )
}

/** Told what takes the ticked threads along when the person picks a model in the message box; null once it is gone. */
export type LimitFollow = (take: ((next: ModelChoice) => void) | null) => void

/** Where a held chat can go on, and which of the threads held with it go along; null without a chat. */
function useLimitMove(
  chat: Chat | undefined,
  { choice, noFallback }: Pick<ReturnType<typeof useNextRoute>, 'choice' | 'noFallback'>,
  follow?: LimitFollow,
) {
  const store = useStore()
  const moveItems = useMoveItems(chat?.computerId ?? '')
  const nameOf = useMoveName(chat?.computerId ?? '')
  const say = useSay()
  const [busy, setBusy] = useState(false)
  const [choosing, setChoosing] = useState(false)
  // Moving a thread that has done nothing hands nothing over, so those go along unless the person says otherwise.
  const [takesUnbegun, setTakesUnbegun] = useState(true)
  const [takesBegun, setTakesBegun] = useState(false)
  const runs = chat && threadChoice(chat)
  // On a provider it may not run on, no login there helps: its one step is back.
  const left = !!chat?.channel?.asks && !!runs && !ASKER_PROVIDERS.has(runs.provider)
  const on: LimitChoice | undefined = runs && {
    provider: runs.provider,
    model: runs.model,
    effort: (runs.effort || null) as LimitChoice['effort'],
    accountId: runs.settings?.accountId ?? 'default',
  }
  const logins = useOtherLogins(chat?.computerId ?? '', left ? undefined : on)
  const held =
    chat && on
      ? threadsHeldWith(
          chat,
          on,
          store.chats,
          (entry) => entry.computerId,
          (entry) => entry.taskId,
        )
      : { unbegun: [], begun: [] }
  const along = (to: LimitChoice): BulkModelItemRequest[] =>
    [...(takesUnbegun ? held.unbegun : []), ...(takesBegun ? held.begun : [])].map((thread) => {
      const { accountId, ...rest } = followChoice(thread.on, to)
      // A provider picked without a login starts on its selected one, which the host fills in.
      return { taskId: thread.taskId, choice: accountId ? { ...rest, accountId } : rest }
    })
  const take = (next: ModelChoice) => {
    if (!on) return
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
  const atLimit = !!chat
  useEffect(() => {
    if (!atLimit) return
    follow?.(take)
    return () => follow?.(null)
  })

  const viewer = store.computers.some((pc) => pc.id === chat?.computerId && pc.access === 'viewer')
  if (!chat || !on || !runs || viewer || !chat.sessionId || !store.isOnline(chat.computerId)) return null
  const go = (to: LimitChoice) => {
    setBusy(true)
    void moveItems([{ taskId: chat.taskId, choice: to }, ...along(to)]).finally(() => setBusy(false))
  }
  const words = choice ? chatMoveLabel(nameOf({ on, to: choice })) : null
  const more = logins ? { label: say('Choose another login'), onPress: () => setChoosing(true) } : undefined
  return {
    words,
    move: () => choice && go(choice),
    /** Goes on now on another login of the same provider, which only the person picks. */
    pick: (accountId: string) => go({ ...on, accountId }),
    logins,
    choosing,
    setChoosing,
    /** The line's own button: `retry` is what it does with no place to go to, or once the limit may be over. */
    lineAction: (retry: StateNoticeAction): StateNoticeAction =>
      retry.primary
        ? { ...retry, more }
        : words
          ? {
              label: say(words.text, words.values),
              primary: true,
              disabled: busy,
              onPress: () => choice && go(choice),
              more,
            }
          : logins
            ? { label: say('Switch login'), primary: true, disabled: busy, onPress: () => setChoosing(true) }
            : retry,
    busy,
    noFallback,
    runs,
    take,
    held,
    takesUnbegun,
    setTakesUnbegun,
    takesBegun,
    setTakesBegun,
  }
}

/**
 * As on the desktop: one button for the best place with room, the model picker for any other, and whether the threads
 * held with the chat go along. It can be another subscription login, so only a press takes it.
 */
function LimitMoveRows({
  chat,
  move,
  retry,
}: {
  chat: Chat
  move: NonNullable<ReturnType<typeof useLimitMove>>
  retry: StateNoticeAction
}) {
  const store = useStore()
  const say = useSay()
  const [picking, setPicking] = useState(false)
  const { words, busy, noFallback, runs, take, held, takesUnbegun, setTakesUnbegun, takesBegun, setTakesBegun } = move
  return (
    <View style={{ gap: space.s, paddingHorizontal: space.m, paddingVertical: space.s }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s }}>
        {words ? (
          <Button kind="primary" size="sm" title={say(words.text, words.values)} disabled={busy} onPress={move.move} />
        ) : null}
        {/* The line's button switches the login, so trying again stands here. */}
        {!retry.primary && (words || move.logins) ? (
          <Button kind="secondary" size="sm" title={retry.label} disabled={retry.disabled} onPress={retry.onPress} />
        ) : null}
        <Button
          kind="secondary"
          size="sm"
          title={say('Switch model…')}
          disabled={busy}
          onPress={() => setPicking(true)}
        />
        {noFallback && noFallback !== 'asks-only' ? (
          <SetUpFallback computerId={chat.computerId} reason={noFallback} />
        ) : null}
      </View>
      {held.unbegun.length || held.begun.length ? (
        <OptionGroup>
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
        </OptionGroup>
      ) : null}
      <ModelChip
        value={runs}
        computerId={chat.computerId}
        asks={chat.channel?.asks}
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
