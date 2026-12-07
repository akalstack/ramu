import { pullRequestNeedsReviewer, pullRequestRowDetail } from '@ramu/shared/pullRequests'
import { shortHostName } from '@ramu/shared/hostLabel'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import {
  ChevronRight,
  CircleAlert,
  GitMerge,
  GitPullRequest,
  KeyRound,
  MemoryStick,
  MessageCircleQuestion,
  ShieldCheck,
  Target,
} from '../icons'
import {
  chatTarget,
  repoOfUrl,
  blockerTally,
  blockerTallyLine,
  BRIEF_ROWS,
  briefRowHost,
  briefRowLook,
  briefRows,
  finishedSince,
  TALLY_MIN_THREADS,
  type BriefMark,
  type BriefRow,
  type NeedsYouModel,
} from '@ramu/shared/needsYou'
import { retryThread, stopIdleThreads } from '@ramu/shared/chat/threadActions'
import { lowMemoryDetail } from '@ramu/shared/resources'
import { placeOfRow, type NeedsYouPlace } from '@ramu/shared/needsYouOrder'
import { useSay } from '../i18n'
import { confirmDone } from './confirmDone'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { needsYouBlockerText } from '../runtime/needsYouBlockerText'
import { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { font, space, useTheme } from '../theme'
import { InputRequests } from './InputRequests'
import { ActionPlaceButton, actionAnswerLabel } from './ActionPlaceButton'
import { runChatAction } from '../runtime/threadActions'
import { ActionCancelled, type ThreadPatch } from '@ramu/shared/chat/pendingChanges'
import { useOpenThread } from './paneContext'
import { NotUrgentButton, quietWhy } from './GoneQuiet'
import type { GoneQuietItem } from '@ramu/shared/goneQuiet'
import { Button, Divider, ROW_INSET, T, paletteTone, tap } from './ui'

const MARK: Record<BriefMark, typeof CircleAlert> = {
  failed: CircleAlert,
  conflicts: GitMerge,
  'pull-request': GitPullRequest,
  approval: ShieldCheck,
  question: MessageCircleQuestion,
  connector: KeyRound,
  goal: Target,
  memory: MemoryStick,
}

type Invoke = (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>

export function BriefRowView({
  row,
  divider,
  where,
  compact = false,
  others = 0,
  quiet,
}: {
  row: BriefRow
  divider: boolean
  /** Why the row's thread has gone quiet, when it has. */
  quiet?: GoneQuietItem
  where: (chat: Chat) => string
  /** One line that opens the thread, for above a message box: the step itself is taken in that thread. */
  compact?: boolean
  /** With `compact`: how many more things need the person besides this one. */
  others?: number
}) {
  const say = useSay()
  const { c } = useTheme()
  const openThread = useOpenThread()
  const router = useRouter()
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const hostId = briefRowHost(row)
  const taskId = row.kind === 'low-memory' ? '' : row.chat.taskId
  const chat = store.chats.find((entry) => entry.computerId === hostId && entry.taskId === taskId)
  const computer = store.computers.find((entry) => entry.id === hostId)
  const viewOnly = computer?.access === 'viewer'
  const online = computer?.status === 'online'
  const run = (work: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    void work()
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setBusy(false))
  }
  // A step that changes the thread (done, an answer) takes the row out of the list at once; the host confirms after,
  // and a refusal brings it back with Try again.
  const act = (patch: ThreadPatch, work: () => Promise<unknown>, kind: string) => {
    if (!chat) return run(work)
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
      : (chat?.title ?? '')
  const detail =
    row.kind === 'low-memory'
      ? lowMemoryDetail(row.memory.low)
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
  const actions = viewOnly ? null : row.kind === 'failure' ? (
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
    <Button
      title={say('Allow once')}
      disabled={off}
      onPress={() =>
        act(
          { answered: request.requestId },
          () => invoke(hostId, 'agent.replyPermission', request.sessionId, request.requestId, true, undefined, 'once'),
          `answer:${request.requestId}`,
        )
      }
    />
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
  ) : request ? (
    <Button
      kind="secondary"
      title={open ? say('Hide') : say('Answer')}
      disabled={!online}
      onPress={() => setOpen((value) => !value)}
    />
  ) : null
  const place = chat ? where(chat) : ''
  const target =
    row.kind === 'low-memory' || viewOnly
      ? null
      : chatTarget(
          row.chat,
          row.kind === 'failure' ? 'failure' : row.kind === 'pull-request' ? 'pull-request' : 'blocker',
        )
  const label =
    row.kind === 'pull-request' && row.chat.pullRequest
      ? repoOfUrl(row.chat.pullRequest.url)
      : store.projects.find((project) => project.computerId === hostId && project.id === chat?.projectId)?.name
  const notUrgent = target ? (
    <NotUrgentButton host={hostId} target={{ ...target, ...(label ? { label } : {}) }} disabled={!online} />
  ) : null
  const gone = quiet ? quietWhy(quiet, say, store.language) : ''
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
          paddingBottom: actions || notUrgent || error ? space.s : space.m,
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
            {gone ? ` · ${gone}` : ''}
            {place ? ` · ${place}` : ''}
          </T>
        </View>
        {chat ? <ChevronRight size={16} color={c.text3} /> : null}
      </Pressable>
      {error || actions || notUrgent || (open && chat) ? (
        <View style={{ paddingLeft: ROW_INSET, paddingRight: space.l, paddingBottom: space.m, gap: space.s }}>
          {error ? (
            <T size={font.caption} tone="bad">
              {error}
            </T>
          ) : null}
          {actions || notUrgent ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
              {actions}
              {notUrgent}
            </View>
          ) : null}
          {open && chat ? <InputRequests chat={chat} /> : null}
        </View>
      ) : null}
    </View>
  )
}

/**
 * Thread rows of Needs you in the groups given, most urgent first, with the usual step one tap away: the screen draws
 * questions and approvals first, then stranded threads and live apps down, then this again for failures, pull requests
 * and the rest. `lead` adds the line of facts the tab's count leaves out (what waits by kind, what finished since the
 * last visit).
 */
export function NeedsYouBrief({
  model,
  where,
  places,
  lead = false,
}: {
  model: NeedsYouModel
  where: (chat: Chat) => string
  places: readonly NeedsYouPlace[]
  lead?: boolean
}) {
  const say = useSay()
  const auto = useBackgroundWork()
  const [all, setAll] = useState(false)
  const rows = briefRows(model).filter((row) => places.includes(placeOfRow(row)))
  const shown = all ? rows : rows.slice(0, BRIEF_ROWS)
  const finished = finishedSince(model, auto.visit)
  const facts = lead
    ? [
        model.waiting.length >= TALLY_MIN_THREADS ? blockerTallyLine(blockerTally(model.waiting), say) : '',
        finished ? say('{0} finished since your last visit.', { 0: finished }) : '',
      ].filter(Boolean)
    : []
  if (!rows.length && !facts.length) return null
  return (
    <View style={{ gap: space.s }}>
      {facts.length ? (
        <T tone="text2" size={font.caption} style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
          {facts.join(' · ')}
        </T>
      ) : null}
      <View>
        {shown.map((row, index) => (
          <BriefRowView
            key={rowKey(row)}
            row={row}
            divider={index > 0}
            where={where}
            quiet={
              row.kind === 'low-memory' ? undefined : model.quietOnRows.get(`${row.chat.computerId}:${row.chat.taskId}`)
            }
          />
        ))}
      </View>
      {rows.length > shown.length ? (
        <Button
          kind="ghost"
          title={`${say('See all')} · ${rows.length}`}
          onPress={() => setAll(true)}
          style={{ alignSelf: 'flex-start', marginHorizontal: space.l }}
        />
      ) : null}
    </View>
  )
}

/** What this phone last saw waiting on hosts it cannot reach; not counted, since the host may have dealt with it since. */
export function NeedsYouLastSeen({ model, where }: { model: NeedsYouModel; where: (chat: Chat) => string }) {
  const say = useSay()
  const lastSeen = briefRows(model.offline)
  if (!lastSeen.length) return null
  return (
    <View>
      <T tone="text2" size={font.caption} style={{ paddingHorizontal: space.l, paddingTop: space.m }}>
        {`${say('Last seen on offline hosts')} · ${lastSeen.length}`}
      </T>
      {lastSeen.map((row, index) => (
        <BriefRowView key={rowKey(row)} row={row} divider={index > 0} where={where} />
      ))}
    </View>
  )
}

const rowKey = (row: BriefRow) =>
  JSON.stringify([row.kind, briefRowHost(row), row.kind === 'low-memory' ? '' : row.chat.taskId])
