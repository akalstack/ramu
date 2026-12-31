import { failureStep, REASON_STEP_LABELS, reasonText, rowReasons } from '@ramu/shared/needsYouReasons'
import { pullRequestNeedsReviewer } from '@ramu/shared/pullRequests'
import { shortHostName } from '@ramu/shared/hostLabel'
import { isConversation } from '@ramu/shared/chat/conversations'
import { useRouter, type Href } from 'expo-router'
import { pairAskText, signInText, type HostSignIn } from '@ramu/shared/hostAsks'
import { useState } from 'react'
import { Alert, ScrollView, View } from 'react-native'
import {
  CircleAlert,
  GitMerge,
  GitPullRequest,
  KeyRound,
  HardDrive,
  Cpu,
  MemoryStick,
  MessageCircleQuestion,
  ShieldCheck,
  Target,
  UserRound,
  Smartphone,
} from '../icons'
import { briefRowHost, briefRowLook, isHostRow, type BriefMark, type BriefRow } from '@ramu/shared/needsYou'
import { retryThread, stopIdleThreads } from '@ramu/shared/chat/threadActions'
import { cpuCauseDetail, lowMemoryDetail, stopThreadResources, type CpuCause } from '@ramu/shared/resources'
import { lowDiskDetail } from '@ramu/shared/storage'
import { HOST_SIGN_IN_ENDED, SIGN_IN_COPIED } from '@ramu/shared/account'
import { openLink } from '../runtime/feedback'
import { useSay } from '../i18n'
import { confirmDone } from './confirmDone'
import { approvalSheetText } from '../runtime/needsYouItems'
import { pullRequestRoute } from '../runtime/splitLayout'
import { useStore } from '../runtime/store'
import { font, radius, space, useTheme } from '../theme'
import { InputRequests } from './InputRequests'
import { ApprovalAnswers, AskActions } from './RequestCard'
import { LeaveSheet, OpenThreadViewer } from './ActionPlaceButton'
import { runChatAction } from '../runtime/threadActions'
import { ActionCancelled, type ThreadPatch } from '@ramu/shared/chat/pendingChanges'
import { useOpenThread } from './paneContext'
import { Button, T } from './ui'
import { showError } from '../runtime/toast'
import { afterDismissals } from '../runtime/presentation'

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
  account: UserRound,
  device: Smartphone,
  processor: Cpu,
}

type Invoke = (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>

/** Signs a host in from here: the phone opens the page, and the person checks it shows the host's code. */
async function signHostIn(store: ReturnType<typeof useStore>, say: ReturnType<typeof useSay>, hostId: string) {
  const started = await store.invoke(hostId, 'account.signIn')
  Alert.alert(say('Code: {code}', { code: started.userCode }), say('Check the code matches, then choose Approve.'), [
    {
      text: say('Cancel'),
      style: 'cancel',
      onPress: () => void store.invoke(hostId, 'account.cancelSignIn').catch(() => {}),
    },
    { text: say('Open'), onPress: () => void openLink(started.verificationUri) },
  ])
}

/** Stopping the thread that keeps the host busy may end a turn in progress, so it asks first. */
function confirmStop(say: ReturnType<typeof useSay>, title: string, stop: () => void) {
  Alert.alert(say('Stop everything {0} left running', { 0: title || say('A thread') }), undefined, [
    { text: say('Cancel'), style: 'cancel' },
    { text: say('Stop'), style: 'destructive', onPress: stop },
  ])
}

/**
 * What a thread's Needs you row says and the steps it offers, for Needs you's rows and the sheet a row opens. `acted`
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
    // A sheet holding the button closes first: a screen opened under it would look like nothing happened.
    acted?.()
    afterDismissals(leave)
  }
  const leave = () => {
    if (!chat) return
    if (row.kind === 'pull-request' && row.chat.pullRequest)
      router.push(pullRequestRoute(chat.id, row.chat.pullRequest))
    else openThread(chat.id)
  }
  const invoke = store.invoke as unknown as Invoke
  const request =
    row.kind === 'blocker' && (row.blocker.kind === 'approval' || row.blocker.kind === 'question')
      ? row.chat.inputSummary?.requests[0]
      : undefined
  const off = busy || !online
  // Set only when one thread keeps the host busy: other apps are not Ramu's to stop.
  const busyThread = row.kind === 'overloaded' ? row.busy.overload.thread : undefined
  const busyTitle = busyThread
    ? (store.chats.find((c) => c.computerId === hostId && c.taskId === busyThread.taskId)?.title ?? '')
    : ''
  const busyDetail = (cause: CpuCause) => {
    const line = cpuCauseDetail(cause, busyTitle || say('A thread'))
    return say(line.text, line.values)
  }
  const hostName = shortHostName(computer?.name ?? '')
  const asks =
    row.kind === 'sign-in'
      ? signInText(row.at.signIn, hostName, say)
      : row.kind === 'pair-ask'
        ? pairAskText(row.at.ask, hostName, say)
        : null
  const mayManage = store.mayUse(hostId, 'settings')
  // Both open the screen that already does it: the app's or login's own sign-in, or the request with its number.
  const visit = (place: Href) => {
    acted?.()
    if (row.kind === 'pair-ask') store.select(hostId)
    afterDismissals(() => router.push(place))
  }
  const signIn = (what: HostSignIn) =>
    visit(
      what.kind === 'chat-app'
        ? { pathname: '/chat-app', params: { host: hostId, kind: what.app, id: what.id } }
        : { pathname: '/settings/[section]', params: { section: 'providers', host: hostId } },
    )
  const title =
    row.kind === 'low-memory'
      ? say('{0} is low on memory', { 0: shortHostName(computer?.name ?? '') })
      : row.kind === 'low-disk'
        ? say('{0} is almost out of disk space', { 0: shortHostName(computer?.name ?? '') })
        : row.kind === 'account-ended'
          ? say('The Ramu account signed {0} out', { 0: shortHostName(computer?.name ?? '') })
          : asks
            ? asks.title
            : row.kind === 'overloaded'
              ? say('{0} is overloaded', { 0: shortHostName(computer?.name ?? '') })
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
        : row.kind === 'account-ended'
          ? `${new Date(row.account.at).toLocaleDateString()} · ${row.account.byCopy ? `${say(SIGN_IN_COPIED)} ` : ''}${say(HOST_SIGN_IN_ENDED)}`
          : asks
            ? asks.detail
            : row.kind === 'overloaded'
              ? busyDetail(row.busy.overload)
              : isHostRow(row)
                ? ''
                : reasonText(rowReasons(row)[0]!, say)
  const look = briefRowLook(row)
  const Mark = MARK[look.mark]
  // What waits on the person is marked in the primary accent, as the desktop and the tab badge do.
  const toneColor = look.tone === 'bad' ? c.bad : look.tone === 'warn' ? c.accent : c.text2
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
  const markDone = (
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
  )
  const failureActions = (
    <>
      <Button
        title={say(REASON_STEP_LABELS[failureStep(chat?.failure)])}
        disabled={off}
        onPress={() => run(() => retryThread(invoke, { hostId, taskId }))}
      />
      {markDone}
    </>
  )
  // A goal at its turn limit continues with a fresh count or finishes with the thread.
  const goalKind = row.kind === 'blocker' ? row.blocker.kind : null
  const turnLimitActions = (
    <>
      <Button
        title={say('Continue')}
        disabled={off || !chat}
        onPress={() => chat && run(async () => store.toggleGoal(chat.id))}
      />
      {markDone}
    </>
  )
  const actions = viewOnly ? null : row.kind === 'failure' ? (
    failureActions
  ) : row.kind === 'account-ended' ? (
    <Button title={say('Sign in')} disabled={off} onPress={() => run(() => signHostIn(store, say, hostId))} />
  ) : row.kind === 'sign-in' ? (
    <Button title={say('Sign in')} disabled={off} onPress={() => signIn(row.at.signIn)} />
  ) : row.kind === 'pair-ask' ? (
    mayManage ? (
      <>
        <Button title={say('Review')} disabled={off} onPress={() => visit('/devices')} />
        <Button
          kind="secondary"
          title={say('Deny')}
          disabled={off}
          onPress={() => run(() => store.invoke(hostId, 'network.denyRequest', row.at.ask.id))}
        />
      </>
    ) : null
  ) : goalKind === 'turn-limit' ? (
    turnLimitActions
  ) : row.kind === 'overloaded' ? (
    busyThread ? (
      <Button
        title={say('Stop')}
        kind="secondary"
        disabled={off}
        onPress={() => confirmStop(say, busyTitle, () => run(() => stopThreadResources(invoke, hostId, busyThread)))}
      />
    ) : null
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
      {request.choices.options.map((option) => (
        <Button
          key={option}
          kind="secondary"
          title={option}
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
    goalKind,
    run,
  }
}

/**
 * Needs you's sheet for a thread's row: what it asks in full and its steps. An approval shows its command and why with
 * **Allow once**, **Always in thread** and **Deny**; a question its answer form; the rest their usual steps and the
 * way into the thread. `acted` closes the sheet once a step starts.
 */
export function BriefRowSheet({ row, acted }: { row: BriefRow; acted: () => void }) {
  const { say, c, store, chat, request, title, detail, Mark, toneColor, actions, go, off, viewOnly, allow, deny } =
    useBriefRow(row, acted)
  const openThread = useOpenThread()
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
  const asking = !!request && !!chat && !(request.kind === 'approval' && plain && !viewOnly)
  const conversation = !!chat && isConversation(chat)
  const context = [permission ? title : asking ? '' : detail, row.more ? say('+{0} more', { 0: row.more }) : '']
    .filter(Boolean)
    .join(' · ')
  return (
    <View style={{ paddingHorizontal: space.l, gap: space.m }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <Mark size={18} color={toneColor} />
        <T size={font.heading} weight="600" style={{ flex: 1 }}>
          {permission ? say(permission.view.question.text, permission.view.question.values) : title}
        </T>
      </View>
      {/* A question's own form below says what it asks, so the line above it does not repeat it. */}
      {context ? (
        <T size={font.control} tone="text2">
          {context}
        </T>
      ) : null}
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
        <ApprovalAnswers
          item={permission!}
          disabled={off}
          onAllow={() => allow('once')}
          onAlways={() => allow('thread')}
          onDeny={deny}
        />
      ) : request && chat ? (
        // A place it asks the person to go opens in the thread, once this sheet has gone.
        <LeaveSheet.Provider value={acted}>
          <OpenThreadViewer.Provider value={(viewer, tabId) => openThread(chat.id, { viewer, tabId })}>
            <InputRequests chat={chat} />
          </OpenThreadViewer.Provider>
        </LeaveSheet.Provider>
      ) : actions ? (
        <AskActions start>{actions}</AskActions>
      ) : null}
      {chat ? (
        <Button
          kind="ghost"
          size="sm"
          title={
            request?.kind === 'approval'
              ? say(conversation ? 'Open project to reply instead' : 'Open thread to reply instead')
              : row.kind === 'pull-request'
                ? say('Open the review')
                : say(conversation ? 'Open project' : 'Open thread')
          }
          onPress={go}
          style={{ alignSelf: 'center' }}
        />
      ) : null}
    </View>
  )
}
