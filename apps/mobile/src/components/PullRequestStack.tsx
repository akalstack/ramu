import { useEffect, useState } from 'react'
import { Alert, View } from 'react-native'
import {
  activeStackLayer,
  pullRequestStack,
  stackMergeable,
  stackNeedsRebase,
  stackOperationText,
  stackRebaseText,
  stackStepText,
} from '@ramu/shared/pullRequestStacks'
import { pullRequestRef } from '@ramu/shared/pullRequests'
import type {
  AgentSettings,
  ForgeService,
  PullRequestStackLayer,
  PullRequestStackView,
  PullRequestSummary,
} from '@ramu/shared/types'
import { useSay } from '../i18n'
import { CircleCheck, CircleX, GitMerge, Layers, RefreshCw, type LucideProps } from '../icons'
import { useStore } from '../runtime/store'
import { font, radius, space, useTheme } from '../theme'
import { Spinner } from './Spinner'
import { Button, Row, T } from './ui'

/** The spinner drawn where a button's icon was, so the button keeps its size while it works. */
function Working({ size, color }: LucideProps) {
  return <Spinner size={typeof size === 'number' ? size : 16} color={typeof color === 'string' ? color : undefined} />
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * The stack a pull request belongs to, as on the desktop: "Stack · 2 of 4", each layer's number, title, state and
 * checks, top layer first, a tap away. Shown at once from the list already read, completed by the host with the layers
 * a rebase would move and the steps of a rebase or merge running on it, each in its layer's row.
 */
export function PullRequestStackCard({
  computerId,
  taskId,
  repoId,
  url,
  rows,
  service,
  canWrite,
  projectId,
  settings,
  onOpen,
  onThread,
}: {
  computerId: string
  taskId: string
  repoId: string
  url: string
  rows: readonly PullRequestSummary[]
  service: ForgeService
  /** The host can be written to from this phone, and the repository is a project's. */
  canWrite: boolean
  projectId: string | null
  settings: AgentSettings
  onOpen: (layer: PullRequestStackLayer) => void
  /** Opens the thread resolving a rebase's conflicts. */
  onThread: (taskId: string) => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const known = pullRequestStack(rows, url)
  const [view, setView] = useState<PullRequestStackView | null>(null)
  const [busy, setBusy] = useState<'rebase' | 'merge' | null>(null)
  const [notice, setNotice] = useState<{ text: string; bad: boolean } | null>(null)
  const inStack = !!known
  const running = view?.operation?.state === 'running' || busy === 'rebase'

  const read = () =>
    store
      .invoke(computerId, 'forge.pullRequestStack', taskId, repoId, url)
      .then(setView)
      .catch(() => {})
  useEffect(() => {
    if (!inStack || !computerId) return
    void read()
    // While a rebase or merge runs, its steps are read often; otherwise now and then.
    const timer = setInterval(() => void read(), running ? 2_000 : 60_000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows the pull request and whether something runs; `store` changes on every update
  }, [computerId, taskId, repoId, url, inStack, running])

  const stack = view?.stack ?? known
  if (!stack) return null
  const operation = view?.operation ?? null
  const active = activeStackLayer(operation)
  const stale = view?.stale ?? []
  const steps = new Map(operation?.layers.map((layer) => [layer.number, layer.step]))
  const ended = operation ? stackOperationText(operation) : null
  const openCount = stack.layers.filter((layer) => layer.state === 'open').length
  const landing = stack.layers.find((layer) => layer.state === 'open')?.baseBranch ?? ''

  const rebase = async () => {
    if (!projectId) return
    setBusy('rebase')
    setNotice(null)
    try {
      const outcome = await store.invoke(
        computerId,
        'thread.beginStackRebase',
        taskId,
        repoId,
        url,
        projectId,
        settings,
      )
      const [text, values] = stackRebaseText(outcome)
      setNotice({ text: say(text, values), bad: outcome.kind !== 'rebased' })
      if (outcome.kind === 'conflicts' && outcome.taskId) {
        await store.refresh(computerId, new Set([outcome.taskId])).catch(() => {})
        onThread(outcome.taskId)
      }
    } catch (e) {
      setNotice({ text: message(e), bad: true })
    } finally {
      setBusy(null)
      void read()
    }
  }
  const merge = async () => {
    setBusy('merge')
    setNotice(null)
    try {
      await store.invoke(computerId, 'forge.mergeStack', taskId, repoId, url, null)
      await read()
    } catch (e) {
      setNotice({ text: message(e), bad: true })
    } finally {
      setBusy(null)
    }
  }
  const confirmMerge = () =>
    Alert.alert(
      say('Merge {0} pull requests?', { 0: openCount }),
      say(
        'Each layer merges in turn, bottom first. After a merge the next layer is retargeted to {0} and waits for its checks, then merges. It stops at the first one that fails.',
        { 0: landing },
      ),
      [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Merge stack'), onPress: () => void merge() },
      ],
    )

  const stateWord = (layer: PullRequestStackLayer) =>
    layer.state === 'merged'
      ? say('Merged')
      : layer.state === 'closed'
        ? say('Closed')
        : layer.draft
          ? say('Draft')
          : null
  const mergeRunning = operation?.state === 'running' && operation.kind === 'merge'

  return (
    <View
      accessibilityLabel={say('Stack')}
      style={{
        borderWidth: 1,
        borderColor: c.line,
        borderRadius: radius.m,
        paddingVertical: space.s,
        gap: space.xs,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.m }}>
        <Layers size={14} color={c.text3} />
        <T size={font.caption} weight="600" style={{ flex: 1 }}>
          {say('Stack · {0} of {1}', { 0: stack.current + 1, 1: stack.layers.length })}
        </T>
      </View>
      {/* Top layer first, as the services draw a stack: each layer sits on the one under it. */}
      {[...stack.layers].reverse().map((layer) => {
        const index = stack.layers.indexOf(layer)
        const current = index === stack.current
        const step = steps.get(layer.number)
        const stepText = step && operation ? stackStepText(step, operation.kind) : null
        return (
          <Row
            key={layer.url}
            accessibilityState={{ selected: current }}
            onPress={current ? undefined : () => onOpen(layer)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.s,
              paddingHorizontal: space.m,
              paddingVertical: space.xs,
              minHeight: 36,
              backgroundColor: current ? c.pressed : 'transparent',
            }}
          >
            <T
              size={font.caption}
              tone="text3"
              style={{ width: 14, textAlign: 'right', fontVariant: ['tabular-nums'] }}
            >
              {index + 1}
            </T>
            <T size={font.caption} tone="text3" style={{ fontVariant: ['tabular-nums'] }}>
              {pullRequestRef(service, layer.number)}
            </T>
            <T size={font.caption} weight={current ? '600' : undefined} numberOfLines={1} style={{ flex: 1 }}>
              {layer.title}
            </T>
            {active === layer.number ? <Spinner size={12} /> : null}
            {stale.includes(layer.number) && !step ? (
              <T size={font.caption} tone="need">
                {say('Needs rebase')}
              </T>
            ) : null}
            <T size={font.caption} tone={step === 'failed' || step === 'conflicts' ? 'bad' : 'text3'}>
              {stepText ? say(stepText) : stateWord(layer)}
            </T>
            {layer.checks === 'success' ? (
              <CircleCheck size={12} color={c.ok} accessibilityLabel={say('Checks passed')} />
            ) : layer.checks === 'failure' ? (
              <CircleX size={12} color={c.bad} accessibilityLabel={say('Checks failing')} />
            ) : layer.checks === 'pending' ? (
              <View
                accessibilityLabel={say('Checks running')}
                style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.run }}
              />
            ) : null}
          </Row>
        )
      })}
      {stack.missing ? (
        <T size={font.caption} tone="text3" style={{ paddingHorizontal: space.m }}>
          {say('The bottom layer targets {0}, which has no open pull request.', { 0: stack.missing })}
        </T>
      ) : null}
      {stack.branchesAbove > 0 ? (
        <T size={font.caption} tone="text3" style={{ paddingHorizontal: space.m }}>
          {say('{0} pull requests build on the top layer; open one to see its line.', { 0: stack.branchesAbove })}
        </T>
      ) : null}
      {notice || ended ? (
        <T
          size={font.caption}
          tone={notice?.bad || operation?.state === 'failed' ? 'bad' : 'text2'}
          accessibilityLiveRegion="polite"
          style={{ paddingHorizontal: space.m }}
        >
          {notice?.text ?? (ended ? say(ended[0], ended[1]) : '')}
        </T>
      ) : null}
      {!notice && operation?.taskId ? (
        <View style={{ paddingHorizontal: space.m, alignItems: 'flex-start' }}>
          <Button kind="link" size="sm" title={say('Open thread')} onPress={() => onThread(operation.taskId!)} />
        </View>
      ) : null}
      {canWrite && (stackNeedsRebase(stack, stale) || stackMergeable(stack)) ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, paddingHorizontal: space.m }}>
          {stackNeedsRebase(stack, stale) && projectId ? (
            <Button
              kind="secondary"
              size="sm"
              title={busy === 'rebase' ? say('Rebasing…') : say('Rebase stack')}
              icon={busy === 'rebase' ? Working : RefreshCw}
              busy={busy === 'rebase'}
              disabled={!!busy || running}
              onPress={() => void rebase()}
            />
          ) : null}
          {stackMergeable(stack) ? (
            <Button
              kind="secondary"
              size="sm"
              title={mergeRunning ? say('Merging…') : say('Merge stack')}
              icon={mergeRunning || busy === 'merge' ? Working : GitMerge}
              busy={busy === 'merge'}
              disabled={!!busy || running}
              onPress={confirmMerge}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  )
}
