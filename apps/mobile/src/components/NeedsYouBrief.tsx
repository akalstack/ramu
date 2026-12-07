import { pullRequestNeedsReviewer, pullRequestRowDetail } from '@ramu/shared/pullRequests'
import { shortHostName } from '@ramu/shared/hostLabel'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import {
  ChevronRight,
  CircleAlert,
  GitMerge,
  GitPullRequest,
  KeyRound,
  HardDrive,
  MemoryStick,
  MessageCircleQuestion,
  ShieldCheck,
  Target,
} from '../icons'
import { briefRowHost, briefRowLook, isHostRow, type BriefMark, type BriefRow } from '@ramu/shared/needsYou'
import { retryThread, stopIdleThreads } from '@ramu/shared/chat/threadActions'
import { lowMemoryDetail } from '@ramu/shared/resources'
import { lowDiskDetail } from '@ramu/shared/storage'
import { useSay } from '../i18n'
import { confirmDone } from './confirmDone'
import { needsYouBlockerText } from '../runtime/needsYouBlockerText'
import { approvalSheetText } from '../runtime/needsYouItems'
import { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { font, radius, space, useTheme } from '../theme'
import { InputRequests } from './InputRequests'
import { ActionPlaceButton, actionAnswerLabel } from './ActionPlaceButton'
import { runChatAction } from '../runtime/threadActions'
import { ActionCancelled, type ThreadPatch } from '@ramu/shared/chat/pendingChanges'
import { useOpenThread } from './paneContext'
import { quietWhy } from './GoneQuiet'
import type { GoneQuietItem } from '@ramu/shared/goneQuiet'
import { Button, Divider, ROW_INSET, T, paletteTone, tap } from './ui'
import { showError } from '../runtime/toast'

const MARK: Record<BriefMark, typeof CircleAlert> = {
  failed: CircleAlert,
  conflicts: GitMerge,
  'pull-request': GitPullRequest,
  approval: ShieldCheck,
  question: MessageCircleQuestion,
  connector: KeyRound,
  goal: Target,
  memory: MemoryStick,
  disk: HardDrive,
}

type Invoke = (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>

/**
 * What a thread's Needs you row says and the steps it offers, for the home chat's rows and for Needs you's sheet. `acted`
 * runs once a step starts, so a sheet can close as the row leaves.
 */
export function useBriefRow(row: BriefRow, acted?: () => void) {
  const say = useSay()
  const { c } = useTheme()
  const openThread = useOpenThread()
  const router = useRouter()
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const hostId = briefRowHost(row)
  const taskId = isHostRow(row) ? '' : row.chat.taskId
  const chat = store.chats.find((entry) => entry.computerId === hostId && entry.taskId === taskId)
  const computer = store.computers.find((entry) => entry.id === hostId)
  const viewOnly = computer?.access === 'viewer'
  const online = computer?.status === 'online'
  const run = (work: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    acted?.()
    void work()
      .catch((reason: unknown) => {
        const text = reason instanceof Error ? reason.message : String(reason)
        if (acted) showError(text)
        else setError(text)
      })
      .finally(() => setBusy(false))
  }
  // A step that changes the thread (done, an answer) takes the row out of the list at once; the host confirms after,
  // and a refusal brings it back with Try again.
  const act = (patch: ThreadPatch, work: () => Promise<unknown>, kind: string) => {
    if (!chat) return run(work)
    acted?.()
    void runChatAction(() => store, chat.id, patch, work, `${chat.id}:${kind}`)
  }
  // A pull request whose next step is yours opens in its review, where that step is; everything else opens its thread.
  const go = () => {
    if (!chat) return
    if (row.kind === 'pull-request' && row.chat.pullRequest)
      router.push({
        pathname: '/chat/[id]/pull-request',
        params: {
          id: chat.id,
          repoId: row.chat.pullRequest.repoId,
          url: row.chat.pullRequest.url,
          ...(pullRequestNeedsReviewer(row.chat.pullRequest) ? { ask: 'reviewers' } : {}),
        },
      })
    else openThread(chat.id)
  }
  const invoke = store.invoke as unknown as Invoke
  const request =
    row.kind === 'blocker' && (row.blocker.kind === 'approval' || row.blocker.kind === 'question')
      ? row.chat.inputSummary?.requests[0]
      : undefined
  const off = busy || !online
  const title =
    row.kind === 'low-memory'
      ? say('{0} is low on memory', { 0: shortHostName(computer?.name ?? '') })
      : row.kind === 'low-disk'
        ? say('{0} is almost out of disk space', { 0: shortHostName(computer?.name ?? '') })
        : (chat?.title ?? '')
  const detail =
    row.kind === 'low-memory'
      ? lowMemoryDetail(row.memory.low)
          .map((line) => say(line.text, line.values))
          .join(' · ')
      : row.kind === 'low-disk'
        ? lowDiskDetail(row.disk.low)
            .map((line) => say(line.text, line.values))
            .join(' · ')
        : row.kind === 'failure'
          ? say('Failed')
          : row.kind === 'pull-request'
            ? pullRequestRowDetail(row.chat.pullRequest!, say)
            : (request?.title && say(request.title)) ||
              needsYouBlockerText(row.blocker, store.language === 'id' ? 'id' : 'en')
  const look = briefRowLook(row)
  const Mark = MARK[look.mark]
  const toneColor = look.tone === 'bad' ? c.bad : look.tone === 'warn' ? c.need : c.text2
  const allow = (scope: 'once' | 'thread') =>
    request &&
    act(
      { answered: request.requestId },
      () => invoke(hostId, 'agent.replyPermission', request.sessionId, request.requestId, true, undefined, scope),
      `answer:${request.requestId}`,
    )
  const deny = () =>
    request &&
    act(
      { answered: request.requestId },
      () => invoke(hostId, 'agent.replyPermission', request.sessionId, request.requestId, false, undefined, 'once'),
      `answer:${request.requestId}`,
    )
  const failureActions = (
    <>
      <Button title={say('Retry')} disabled={off} onPress={() => run(() => retryThread(invoke, { hostId, taskId }))} />
      <Button
        kind="secondary"
        title={say('Mark done')}
        disabled={off}
        onPress={() =>
          act(
            { doneAt: Date.now() },
            async () => {
              const finish = await confirmDone(store.invoke, say, [{ computerId: hostId, taskId }])
              if (!finish) throw new ActionCancelled()
              await invoke(hostId, 'tasks.done', ...finish(taskId))
            },
            'done',
          )
        }
      />
    </>
  )
  const actions = viewOnly ? null : row.kind === 'failure' ? (
    failureActions
  ) : row.kind === 'low-memory' ? (
    row.memory.low.idleThreads.length ? (
      <Button
        title={say('Stop idle')}
        disabled={off}
        onPress={() => run(() => stopIdleThreads(invoke, hostId, row.memory.low.idleThreads))}
      />
    ) : null
  ) : row.kind === 'pull-request' && row.chat.pullRequest?.prepared ? (
    // Drafts are checked where they are, never sent from here unseen.
    <Button title={say('Review and send')} disabled={!online} onPress={go} />
  ) : row.kind === 'pull-request' && row.chat.pullRequest && pullRequestNeedsReviewer(row.chat.pullRequest) ? (
    <Button title={say('Request review')} disabled={!online} onPress={go} />
  ) : request?.kind === 'approval' ? (
    <Button title={say('Allow once')} disabled={off} onPress={() => allow('once')} />
  ) : request?.choices ? (
    <>
      {request.open ? <ActionPlaceButton place={request.open} /> : null}
      {request.choices.options.map((option) => (
        <Button
          key={option}
          kind="secondary"
          title={request.open ? actionAnswerLabel(option, say) : option}
          disabled={off}
          onPress={() =>
            act(
              { answered: request.requestId },
              () =>
                invoke(hostId, 'agent.replyQuestion', request.sessionId, request.requestId, {
                  [request.choices!.key]: option,
                }),
              `answer:${request.requestId}`,
            )
          }
        />
      ))}
    </>
  ) : null
  return {
    say,
    c,
    store,
    chat,
    computer,
    viewOnly,
    online,
    off,
    busy,
    error,
    request,
    title,
    detail,
    look,
    Mark,
    toneColor,
    actions,
    go,
    allow,
    deny,
  }
}

/** A thread's Needs you row on the home chat: tapping it opens the thread, and its usual step sits under it. */
export function BriefRowView({
  row,
  divider,
  where,
  compact = false,
  others = 0,
}: {
  row: BriefRow
  divider: boolean
  where: (chat: Chat) => string
  /** One line that opens the thread, for above a message box: the step itself is taken in that thread. */
  compact?: boolean
  /** With `compact`: how many more things need the person besides this one. */
  others?: number
}) {
  const { say, c, chat, request, title, detail, look, Mark, toneColor, actions, go, error, online } = useBriefRow(row)
  const [open, setOpen] = useState(false)
  const answer =
    request && !request.choices && request.kind !== 'approval' ? (
      <Button
        kind="secondary"
        title={open ? say('Hide') : say('Answer')}
        disabled={!online}
        onPress={() => setOpen((value) => !value)}
      />
    ) : null
  if (compact)
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[title, detail, others ? say('+{0} more', { 0: others }) : ''].filter(Boolean).join(', ')}
        accessibilityHint={say('Opens the thread')}
        accessibilityState={{ disabled: !chat }}
        disabled={!chat}
        onPress={() => {
          tap()
          go()
        }}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s,
          minHeight: 36,
          paddingHorizontal: space.m + 2,
          backgroundColor: pressed ? c.pressed : 'transparent',
        })}
      >
        <Mark size={14} color={toneColor} />
        <T size={font.control} numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
          <T size={font.control} weight="500">
            {title}
          </T>
          <T size={font.control} tone={look.tone === 'neutral' ? 'text2' : paletteTone(look.tone)}>
            {detail ? ` · ${detail}` : ''}
          </T>
        </T>
        {others ? (
          <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
            {say('+{0} more', { 0: others })}
          </T>
        ) : null}
        {chat ? <ChevronRight size={14} color={c.text3} /> : null}
      </Pressable>
    )
  const place = chat ? where(chat) : ''
  const steps = actions || answer
  // Tapping the row opens the thread; the buttons under it finish the step from here.
  return (
    <View>
      {divider ? <Divider inset={ROW_INSET} /> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[title, detail, place].filter(Boolean).join(', ')}
        accessibilityState={{ disabled: !chat }}
        disabled={!chat}
        onPress={() => {
          tap()
          go()
        }}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.m,
          paddingHorizontal: space.l,
          paddingTop: space.m,
          paddingBottom: steps || error ? space.s : space.m,
          backgroundColor: pressed ? c.pressed : 'transparent',
        })}
      >
        <Mark size={16} color={toneColor} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T weight="500" numberOfLines={1}>
            {title}
          </T>
          <T size={font.control} tone="text2" numberOfLines={2}>
            <T size={font.control} tone={look.tone === 'neutral' ? 'text2' : paletteTone(look.tone)}>
              {detail}
            </T>
            {row.more ? ` · ${say('+{0} more', { 0: row.more })}` : ''}
            {place ? ` · ${place}` : ''}
          </T>
        </View>
        {chat ? <ChevronRight size={16} color={c.text3} /> : null}
      </Pressable>
      {error || steps || (open && chat) ? (
        <View style={{ paddingLeft: ROW_INSET, paddingRight: space.l, paddingBottom: space.m, gap: space.s }}>
          {error ? (
            <T size={font.caption} tone="bad">
              {error}
            </T>
          ) : null}
          {steps ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
              {actions}
              {answer}
            </View>
          ) : null}
          {open && chat ? <InputRequests chat={chat} /> : null}
        </View>
      ) : null}
    </View>
  )
}

/**
 * Needs you's sheet for a thread's row: what it asks in full and its steps. An approval shows its command and why with
 * **Allow once**, **Always in thread** and **Deny**; a question its answer form; the rest their usual steps and the
 * way into the thread. `acted` closes the sheet once a step starts.
 */
export function BriefRowSheet({ row, quiet, acted }: { row: BriefRow; quiet?: GoneQuietItem; acted: () => void }) {
  const {
    say,
    c,
    store,
    chat,
    request,
    title,
    detail,
    look,
    Mark,
    toneColor,
    actions,
    go,
    off,
    viewOnly,
    allow,
    deny,
  } = useBriefRow(row, acted)
  const permission =
    request?.kind === 'approval'
      ? chat?.items.find(
          (item): item is Extract<typeof item, { kind: 'permission' }> =>
            item.kind === 'permission' && item.id === request.requestId && item.decision === undefined,
        )
      : undefined
  // Outward actions, new projects and host links have their own steps; their full card answers them.
  const plain = !!permission && !permission.outward && !permission.projectLocation && !permission.hostLink
  const shown = permission
    ? approvalSheetText(permission, store.computers.find((entry) => entry.id === briefRowHost(row))?.name ?? '')
    : null
  const gone = quiet ? quietWhy(quiet, say, store.language) : ''
  const open = () => {
    tap()
    acted()
    go()
  }
  return (
    <View style={{ paddingHorizontal: space.l, gap: space.m }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <Mark size={18} color={toneColor} />
        <T size={font.heading} weight="600" style={{ flex: 1 }}>
          {permission ? say(permission.view.question.text, permission.view.question.values) : title}
        </T>
      </View>
      <T size={font.control} tone="text2">
        <T size={font.control} tone={look.tone === 'neutral' ? 'text2' : paletteTone(look.tone)}>
          {permission ? title : detail}
        </T>
        {row.more ? ` · ${say('+{0} more', { 0: row.more })}` : ''}
        {gone ? ` · ${gone}` : ''}
      </T>
      {plain && shown?.input ? (
        <ScrollView
          nestedScrollEnabled
          style={{
            maxHeight: 220,
            borderRadius: radius.m,
            borderWidth: 1,
            borderColor: c.line,
            backgroundColor: c.fill,
          }}
          contentContainerStyle={{ padding: space.m }}
        >
          <T mono={shown.input.code} size={font.control} selectable>
            {shown.input.text}
          </T>
        </ScrollView>
      ) : null}
      {plain && shown?.where ? (
        <T mono size={font.caption} tone="text2" numberOfLines={2}>
          {shown.where}
        </T>
      ) : null}
      {plain && shown?.why ? <T tone="text2">{shown.why}</T> : null}
      {request?.kind === 'approval' && plain && !viewOnly ? (
        <View style={{ gap: space.s }}>
          <Button title={say('Allow once')} disabled={off} onPress={() => allow('once')} style={{ minHeight: 50 }} />
          <View style={{ flexDirection: 'row', gap: space.s }}>
            {permission?.inThread ? (
              <Button
                kind="secondary"
                title={say(
                  permission.productionDeploy ? 'Allow production deploys in this thread' : 'Always in this thread',
                )}
                disabled={off}
                onPress={() => allow('thread')}
                style={{ flex: 1 }}
              />
            ) : null}
            <Button kind="danger" title={say('Deny')} disabled={off} onPress={deny} style={{ flex: 1 }} />
          </View>
        </View>
      ) : request && chat ? (
        <InputRequests chat={chat} />
      ) : actions ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>{actions}</View>
      ) : null}
      {chat ? (
        <Pressable accessibilityRole="button" hitSlop={8} onPress={open} style={{ alignSelf: 'center' }}>
          <T size={font.control} tone="text2">
            {request?.kind === 'approval'
              ? say('Open thread to reply instead')
              : row.kind === 'pull-request'
                ? say('Open the review')
                : say('Open thread')}
          </T>
        </Pressable>
      ) : null}
    </View>
  )
}
