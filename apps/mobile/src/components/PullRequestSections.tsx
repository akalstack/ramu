import { useCallback, useEffect, useState } from 'react'
import { AppState, Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Eye, ChevronDown, ChevronRight, GitPullRequest, MessageSquare, PanelRight, Wrench } from '../icons'
import type {
  ForgeStatus,
  PullRequestAutomation,
  PullRequestFeedbackKind,
  PullRequestInfo,
  PullRequestSummary,
  PullRequestWatchStatus,
} from '@ramu/shared/types'
import { repeat } from '@ramu/shared/repeat'
import { forgeProblemText, problemOf } from '@ramu/shared/forgeScopes'
import { pullRequestStage } from '@ramu/shared/pullRequests'
import { reviewTurn } from '@ramu/shared/pullRequestAnswers'
import { pullRequestStageBadge, pullRequestStatusOf } from '@ramu/shared/pullRequestState'
import { control, font, radius, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { Button, Card, T } from './ui'
import { SheetGroup, SheetOption } from './SheetOptions'
import { CreatePullRequest } from './CreatePullRequest'
import { creationFor } from '@ramu/shared/pullRequestCreation'
import { usePullRequestCreations } from '../runtime/pullRequestCreations'
import { PullRequestCreationCard } from './PullRequestCreationCard'
import { WatchSwitches } from './WatchSwitches'
import { ChecksLine, PullRequestGlyph, StateBadge } from './PullRequestParts'
import { pullRequestCopy } from '../runtime/pullRequestCopy'
import { PickSheet } from './PickSheet'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** The hosting service's own sign-in problems, said as the next step on the host. */
export function unavailableText(availability: ForgeStatus['availability']) {
  return availability === 'no-cli' || availability === 'signed-out' || availability === 'choose-account'
    ? 'Sign in to the hosting service on the host to see pull requests.'
    : null
}

/** The branch's checks rolled up into the list's one state. */
function rolledChecks(checks: PullRequestInfo['checks']): PullRequestSummary['checks'] {
  if (checks.some((check) => check.state === 'failure')) return 'failure'
  if (checks.some((check) => check.state === 'pending')) return 'pending'
  return checks.some((check) => check.state === 'success') ? 'success' : null
}

function openPullRequest(router: ReturnType<typeof useRouter>, chatId: string, repoId: string, url: string) {
  router.push({ pathname: '/chat/[id]/pull-request', params: { id: chatId, repoId, url } })
}

/**
 * The checked-out branch's pull request: where it stands, and handing failing checks or review comments to the agent,
 * as the desktop's Source Control does. Nothing shows when the branch has none or the repository has no hosting service.
 */
export function CurrentPullRequest({
  chat,
  repoId,
  branch,
  readOnly,
  onError,
}: {
  chat: Chat
  repoId: string
  branch: string
  readOnly: boolean
  onError: (text: string) => void
}) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  const { c } = useTheme()
  // This branch's pull request as this phone last read it, so the card shows at once and then reads again.
  const [kept] = useState(() => {
    const saved = pullRequestCopy.read(chat.computerId, 'forge.pullRequest', chat.taskId, repoId)
    const pr = saved?.pullRequest
    if (!saved || !pr || pr.headBranch !== branch) return null
    const list = pullRequestCopy.read(chat.computerId, 'forge.pullRequests', chat.taskId, repoId, false, false)
    return { status: saved, summary: list?.pullRequests.find((entry) => entry.url === pr.url) ?? null }
  })
  const [status, setStatus] = useState<ForgeStatus | null>(kept?.status ?? null)
  const [draftsReady, setDraftsReady] = useState(false)
  const [starting, setStarting] = useState<PullRequestFeedbackKind | null>(null)
  const [summary, setSummary] = useState<PullRequestSummary | null>(kept?.summary ?? null)
  const [watch, setWatch] = useState<PullRequestWatchStatus | null>(null)
  const [picking, setPicking] = useState(false)
  const [watching, setWatching] = useState(false)
  const [creating, setCreating] = useState(false)
  const { computerId, taskId } = chat
  const read = useCallback(async () => {
    const next = await store.invoke(computerId, 'forge.pullRequest', taskId, repoId)
    pullRequestCopy.keep(computerId, 'forge.pullRequest', next, taskId, repoId)
    setStatus(next)
    const pr = next.pullRequest
    if (pr?.state === 'open') {
      // The branch's own read has no mergeability; the repository's list does, so conflicts show here too.
      const [batch, list, watched] = await Promise.all([
        store.invoke(computerId, 'forge.drafts', pr.url).catch(() => null),
        store.invoke(computerId, 'forge.pullRequests', taskId, repoId, false, false).catch(() => null),
        store.invoke(computerId, 'forge.watchStatus', taskId, repoId, pr.url).catch(() => null),
      ])
      setDraftsReady(!!batch)
      if (list) pullRequestCopy.keep(computerId, 'forge.pullRequests', list, taskId, repoId, false, false)
      setSummary(list?.pullRequests.find((entry) => entry.url === pr.url) ?? null)
      setWatch(watched)
    } else {
      setDraftsReady(false)
      setSummary(null)
      setWatch(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the store's invoke is stable for a host
  }, [computerId, taskId, repoId])
  const openUrl = status?.pullRequest?.state === 'open' ? status.pullRequest.url : null
  const [creations, reloadCreations] = usePullRequestCreations(computerId)
  const creation = creationFor(creations, taskId, repoId)
  // Opened while this is shown: the branch has a pull request now.
  const created = creation?.state === 'done' ? creation.id : null
  useEffect(() => {
    if (created) void read().catch(() => {})
  }, [created, read])
  useEffect(() => {
    // Read again when the branch changes, since that changes which pull request it has.
    // A failed read (an offline host) keeps this branch's last known pull request; another branch's is cleared.
    void read().catch(() => setStatus((current) => (current?.pullRequest?.headBranch === branch ? current : null)))
  }, [read, branch])
  useEffect(() => {
    // Drafts and the watch change while the agent works, and an agent may open the pull request; the host announces
    // them with the thread lists. An open pull request reads only its drafts and watch again: every workspace change
    // re-reading it would spend the service's rate limit.
    let timer: ReturnType<typeof setTimeout> | undefined
    // The host announces a push or a `gh pr` command the agent ran: the card reads its pull request at once.
    const unwatch = store.watch(computerId, ['forge:changed'])
    const off = store.subscribe(computerId, (...[channel]) => {
      if (channel === 'forge:changed') {
        clearTimeout(timer)
        timer = setTimeout(() => void read().catch(() => {}), 200)
        return
      }
      if (channel !== 'workspace:changed') return
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (!openUrl) return void read().catch(() => {})
        void store.invoke(computerId, 'forge.drafts', openUrl).then(
          (batch) => setDraftsReady(!!batch),
          () => {},
        )
        void store.invoke(computerId, 'forge.watchStatus', taskId, repoId, openUrl).then(setWatch, () => {})
      }, 400)
    })
    return () => {
      clearTimeout(timer)
      off()
      unwatch()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the store's invoke is stable for a host
  }, [read, computerId, taskId, repoId, openUrl])

  useEffect(() => {
    // Coming back to the app reads it again; an open one is also read every 30 seconds while the app is in front. The
    // host shares one read between every view, so this costs the service nothing extra.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read().catch(() => {})
    })
    const stop = openUrl ? repeat(() => (AppState.currentState === 'active' ? read() : undefined), 30_000) : undefined
    return () => {
      sub.remove()
      stop?.()
    }
  }, [read, openUrl])

  const pr = status?.pullRequest ?? null
  const note = status ? unavailableText(status.availability) : null
  if (note)
    return (
      <T size={font.caption} tone="text2">
        {say(note)}
      </T>
    )
  // As on the desktop: a branch without a pull request can open one, drafted from its commits.
  if (!pr)
    return !status || (readOnly && !creation) ? null : (
      <>
        {creation && creation.state !== 'done' ? (
          <PullRequestCreationCard
            computerId={computerId}
            creation={creation}
            readOnly={readOnly}
            onRetry={() => setCreating(true)}
            onChanged={reloadCreations}
          />
        ) : readOnly ? null : (
          <Button
            kind="secondary"
            icon={GitPullRequest}
            title={say('Create pull request')}
            onPress={() => setCreating(true)}
          />
        )}
        <CreatePullRequest
          computerId={computerId}
          taskId={taskId}
          repoId={repoId}
          open={creating}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false)
            reloadCreations()
          }}
        />
      </>
    )
  // The host's newest word on the review comes with the watch, which every change there reads again.
  const listed = summary?.url === pr.url ? { ...summary, ...watch?.review } : null
  const turn = reviewTurn({
    openThreads: null,
    ...(listed ?? watch?.review),
    reviewDecision: pr.reviewDecision ?? watch?.review?.reviewDecision ?? null,
  })
  const stage = pullRequestStage(
    listed
      ? listed
      : {
          state: pr.state,
          draft: pr.draft,
          checks: rolledChecks(pr.checks),
          reviewDecision: pr.reviewDecision,
          mergeable: 'unknown',
          openThreads: null,
          ...watch?.review,
        },
    { draftsReady },
  )
  // The same status its list row and detail show where the service's own list read it; the thread's own read of the
  // pull request is all there is before that.
  const badge = listed ? pullRequestStatusOf({ pr: listed, stage }).badge : pullRequestStageBadge(stage)
  const watchedThread = watch?.sessionId ? watch.threads.find((thread) => thread.id === watch.sessionId) : null
  const canPick = !readOnly && !watching && !!watch && (!!watch.threads.length || !!watch.sessionId)
  const chooseWatch = async (sessionId: string | null) => {
    setPicking(false)
    setWatching(true)
    try {
      await store.invoke(computerId, 'forge.watch', taskId, repoId, pr.url, sessionId)
      setWatch(await store.invoke(computerId, 'forge.watchStatus', taskId, repoId, pr.url))
    } catch (error) {
      onError(message(error))
    } finally {
      setWatching(false)
    }
  }
  const setAutomation = async (kind: PullRequestAutomation, on: boolean) => {
    setWatching(true)
    try {
      await store.invoke(computerId, 'forge.setWatchAutomation', taskId, repoId, pr.url, kind, on)
      setWatch(await store.invoke(computerId, 'forge.watchStatus', taskId, repoId, pr.url))
      return true
    } catch (error) {
      onError(message(error))
      return false
    } finally {
      setWatching(false)
    }
  }
  const failing = pr.checks.some((check) => check.state === 'failure')
  // Checks the service refused or failed to send are said as such, never as "No checks".
  const checksProblem = problemOf(pr.problems, 'checks')
  const count = (state: string) => pr.checks.filter((check) => check.state === state).length
  const checks = [
    count('failure') && say('{0} failing', { 0: count('failure') }),
    count('pending') && say('{0} pending', { 0: count('pending') }),
    count('success') && say('{0} passed', { 0: count('success') }),
  ]
    .filter(Boolean)
    .join(' · ')

  const handOff = async (kind: PullRequestFeedbackKind) => {
    setStarting(kind)
    try {
      const sessionId = await store.invoke(computerId, 'forge.sendFeedback', taskId, repoId, kind)
      if (sessionId) {
        const session = await store.invoke(computerId, 'agent.get', sessionId)
        await store.refresh(computerId, new Set([session.taskId])).catch(() => {})
        router.dismissTo({ pathname: '/chat/[id]', params: { id: store.resolveChat(computerId, session.taskId) } })
        return
      }
      // No thread watches this pull request: this thread takes the round.
      const prompt = await store.invoke(computerId, 'forge.pullRequestFeedback', taskId, repoId, kind)
      await store.send(chat.id, prompt, 'queue')
      router.dismissTo({ pathname: '/chat/[id]', params: { id: chat.id } })
    } catch (error) {
      onError(message(error))
    } finally {
      setStarting(null)
    }
  }

  return (
    <Card style={{ padding: space.l, gap: space.m }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${say('Pull request #{0}: {1}', { 0: pr.number, 1: pr.title })}, ${say('Open pull request')}`}
        onPress={() => openPullRequest(router, chat.id, repoId, pr.url)}
        style={({ pressed }) => ({ gap: 4, opacity: pressed ? 0.7 : 1 })}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <PullRequestGlyph pr={pr} state={badge} size={15} />
          <T weight="600" numberOfLines={2} style={{ flex: 1 }}>
            {pr.title} <T tone="text2" weight="400">{`#${pr.number}`}</T>
          </T>
          <ChevronRight size={16} color={c.text2} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.m, rowGap: 2 }}>
          <StateBadge state={badge} />
          {pr.checks.length ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <ChecksLine checks={rolledChecks(pr.checks)} compact />
              <T size={font.caption} tone="text2">
                {checks}
              </T>
            </View>
          ) : checksProblem ? (
            <T size={font.caption} tone="need">
              {checksProblem.kind === 'unavailable'
                ? say('Couldn’t load checks')
                : say(forgeProblemText(checksProblem).title, forgeProblemText(checksProblem).values)}
            </T>
          ) : (
            <T size={font.caption} tone="text2">
              {say('No checks')}
            </T>
          )}
          {pr.reviewDecision === 'approved' ? (
            <T size={font.caption} tone="ok">
              {say('Approved')}
            </T>
          ) : pr.reviewDecision === 'changes-requested' ? (
            <T size={font.caption} tone={turn.waitingOn ? 'text2' : 'need'}>
              {say('Changes requested')}
            </T>
          ) : null}
        </View>
      </Pressable>
      {/* The card's title opens the pull request; a button only calls out replies waiting there. */}
      {draftsReady ? (
        <Button
          size="sm"
          kind="secondary"
          icon={PanelRight}
          title={say('Replies ready · open pull request')}
          onPress={() => openPullRequest(router, chat.id, repoId, pr.url)}
        />
      ) : null}
      {pr.state === 'open' && !readOnly && (failing || turn.canAddress) ? (
        <View style={{ flexDirection: 'row', gap: space.s }}>
          {failing ? (
            <Button
              size="sm"
              kind="secondary"
              icon={Wrench}
              title={starting === 'checks' ? say('Starting…') : say('Fix failing checks')}
              disabled={!!starting && starting !== 'checks'}
              busy={starting === 'checks'}
              onPress={() => void handOff('checks')}
              style={{ flex: 1 }}
            />
          ) : null}
          {turn.canAddress ? (
            <Button
              size="sm"
              kind="secondary"
              icon={MessageSquare}
              title={starting === 'reviews' ? say('Starting…') : say('Address review comments')}
              disabled={!!starting && starting !== 'reviews'}
              busy={starting === 'reviews'}
              onPress={() => void handOff('reviews')}
              style={{ flex: 1 }}
            />
          ) : null}
        </View>
      ) : null}
      {pr.state === 'open' && watch ? (
        <View style={{ gap: space.xs }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${say('Watch in thread')}: ${watchedThread?.title ?? say('Watch off')}`}
            accessibilityState={{ disabled: !canPick }}
            disabled={!canPick}
            onPress={() => {
              setPicking(true)
            }}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.s,
              minHeight: control.field,
              paddingHorizontal: space.m,
              borderRadius: radius.s,
              backgroundColor: pressed ? c.pressed : c.fill,
              opacity: canPick ? 1 : control.disabledOpacity,
            })}
          >
            <Eye size={15} color={watchedThread ? c.accent : c.text2} />
            <T size={font.control} weight="500" style={{ flexShrink: 0 }}>
              {say('Watch in thread')}
            </T>
            <T size={font.control} tone="text2" numberOfLines={1} style={{ flex: 1, minWidth: 0, textAlign: 'right' }}>
              {watchedThread?.title ?? say('Watch off')}
            </T>
            <ChevronDown size={15} color={c.text2} />
          </Pressable>
          <T size={font.caption} tone="text2">
            {watch.sessionId
              ? say(
                  'This thread watches the pull request, even with the window closed. The switches choose what it acts on; replies to reviewers wait for you to send.',
                )
              : say('Choose a thread to handle new failing checks and review comments automatically.')}
          </T>
          {watch.sessionId ? (
            <WatchSwitches status={watch} disabled={readOnly || watching} onChange={setAutomation} />
          ) : null}
        </View>
      ) : null}
      <PickSheet open={picking} onClose={() => setPicking(false)} title={say('Watch in thread')}>
        <SheetGroup title={say('Watch PR #{0}', { 0: String(pr.number) })}>
          <SheetOption
            title={say('Watch off')}
            help={say('Do not watch this pull request automatically')}
            selected={!watch?.sessionId}
            onPress={() => void chooseWatch(null)}
          />
        </SheetGroup>
        {(watch?.threads ?? []).length ? (
          <SheetGroup
            title={say('Watch PR #{0} in thread', { 0: String(pr.number) })}
            footer={say('Choose a thread to handle new failing checks and review comments automatically.')}
          >
            {(watch?.threads ?? []).map((thread) => (
              <SheetOption
                key={thread.id}
                title={thread.title}
                selected={thread.id === watch?.sessionId}
                onPress={() => void chooseWatch(thread.id)}
              />
            ))}
          </SheetGroup>
        ) : null}
      </PickSheet>
    </Card>
  )
}
