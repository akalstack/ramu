import { useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import {
  quietReasonText,
  quietTargets,
  ruleText,
  type GoneQuietItem,
  type NotUrgentRule,
  type NotUrgentTarget,
  type QuietSnapshot,
} from '@ramu/shared/goneQuiet'
import { BellOff, GitPullRequest, Mail, MessageCircleQuestion } from '@/icons'
import { Button } from '@/components/desktop-button'
import { ipcQueryKeyOn, queryClient } from '../dataQueries'
import { invokeOn, invokeUncachedOn, ramu } from '../ipc'
import { formatLocale, t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
import { useViewOnly } from '../composer/useViewOnly'
import { useComputers } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { showPullRequest } from '../git/PullRequestsPage'
import { FeedSection, NeedsYouList, NeedsYouMark, NeedsYouRow } from './NeedsYouParts'

const quietKey = (host: string) => ipcQueryKeyOn(host, 'threads.quiet')

/**
 * Every reachable host's gone quiet items and Not urgent rules. A host that refuses (a viewer, or one from before Gone
 * quiet) adds nothing.
 */
export function useQuietSnapshots(): { computerId: string; snapshot: QuietSnapshot }[] {
  const hosts = (useComputers()?.computers ?? []).filter((c) => c.status === 'connected').map((c) => c.id)
  const reads = useQueries({
    queries: hosts.map((host) => ({
      queryKey: quietKey(host),
      queryFn: () => invokeUncachedOn(host, 'threads.quiet').catch(() => null),
      refetchInterval: 60_000,
      staleTime: 15_000,
    })),
  })
  return hosts.flatMap((computerId, index) => {
    const snapshot = reads[index]?.data
    return snapshot ? [{ computerId, snapshot }] : []
  })
}

const refresh = (host: string) => queryClient.invalidateQueries({ queryKey: quietKey(host) })

/** “Since 3 Dec”, the day a wait began. */
export const sinceText = (at: number) =>
  t('since {0}', { 0: new Date(at).toLocaleDateString(formatLocale(), { month: 'short', day: 'numeric' }) })

/** A gone quiet item's reason and start, in the person's language. */
export function quietWhy(item: GoneQuietItem, now = Date.now()) {
  const reason = quietReasonText(item, now)
  return `${t(reason.text, reason.values)} · ${sinceText(item.since)}`
}

/**
 * **Not urgent** on a Needs you row: the row goes, everything like it waits longer before it shows, and the rule is in
 * Learned to undo. `label` names the project or repository the rule is about.
 */
export function NotUrgentButton({
  host,
  target,
  disabled,
}: {
  host: string
  target: NotUrgentTarget | null
  disabled?: boolean
}) {
  useLanguage()
  const viewOnly = useViewOnly()
  const [busy, setBusy] = useState(false)
  if (!target || viewOnly) return null
  return (
    <Button
      variant="ghost"
      size="xs"
      disabled={disabled || busy}
      title={t('Hide this and wait longer before showing things like it. Undo in Learned.')}
      onClick={() => {
        setBusy(true)
        void invokeOn(host, 'threads.notUrgent', target)
          .then(() => refresh(host))
          .catch((error) => notifyError(errorText(error)))
          .finally(() => setBusy(false))
      }}
    >
      <BellOff size={12} />
      {t('Not urgent')}
    </Button>
  )
}

const MARKS = { 'pull-request': GitPullRequest, mail: Mail, thread: MessageCircleQuestion } as const

/**
 * Gone quiet: pull requests, sent mail and threads that started and then stalled, each with why and since when,
 * opening where its next step is. Threads Needs you already lists carry the reason on their own row instead.
 */
export function GoneQuietSection({
  items,
  where,
}: {
  items: { computerId: string; item: GoneQuietItem }[]
  where: (computerId: string, item: GoneQuietItem) => string
}) {
  useLanguage()
  const { select, activeHost } = useHostSelection()
  const ws = useWorkspace()
  if (!items.length) return null
  const open = (host: string, item: GoneQuietItem) => {
    if (item.kind === 'pull-request' && item.url && host === activeHost) showPullRequest(ws, item.url, false, false)
    else if (item.kind === 'mail' && item.url) void ramu.invoke('app.openExternal', item.url).catch(() => {})
    else if (item.taskId)
      select(host, {
        kind: 'task',
        taskId: item.taskId,
        section: 'needs-you',
        ...(item.sessionId ? { sessionId: item.sessionId } : {}),
      })
  }
  return (
    <FeedSection title={t('Gone quiet')} count={items.length}>
      <NeedsYouList>
        {items.map(({ computerId, item }) => {
          const Icon = MARKS[item.kind]
          return (
            <NeedsYouRow
              key={`${computerId}:${item.id}`}
              mark={
                <NeedsYouMark tone="neutral">
                  <Icon />
                </NeedsYouMark>
              }
              title={item.title || t('(no subject)')}
              meta={[quietWhy(item), where(computerId, item)].filter(Boolean).join(' · ')}
              at={item.since}
              onOpen={() => open(computerId, item)}
              actions={
                <NotUrgentButton
                  host={computerId}
                  target={{ ...quietTargets(item)[0]!, ...(item.repo ? { label: item.repo } : {}) }}
                />
              }
            />
          )
        })}
      </NeedsYouList>
    </FeedSection>
  )
}

/** Learned's Not urgent rules on every reachable host, each with Undo, so a wrong guess about urgency is one click away. */
export function NotUrgentRules({
  hosts,
  where,
}: {
  hosts: { computerId: string; snapshot: QuietSnapshot }[]
  where: (computerId: string) => string
}) {
  useLanguage()
  const viewOnly = useViewOnly()
  const [busy, setBusy] = useState<string | null>(null)
  const rules = hosts
    .flatMap(({ computerId, snapshot }) => snapshot.rules.map((rule) => ({ computerId, rule })))
    .sort((a, b) => b.rule.updatedAt - a.rule.updatedAt)
  if (!rules.length) return null
  const undo = (computerId: string, rule: NotUrgentRule) => {
    setBusy(rule.id)
    void invokeOn(computerId, 'threads.undoNotUrgent', rule.id)
      .then(() => refresh(computerId))
      .catch((error) => notifyError(errorText(error)))
      .finally(() => setBusy(null))
  }
  return (
    <FeedSection title={t('Not urgent')} count={rules.length}>
      <NeedsYouList>
        {rules.map(({ computerId, rule }) => {
          const line = ruleText(rule)
          return (
            <NeedsYouRow
              key={`${computerId}:${rule.id}`}
              mark={
                <NeedsYouMark tone="neutral">
                  <BellOff />
                </NeedsYouMark>
              }
              title={t(line.text, line.values)}
              meta={[t('You marked this not urgent'), where(computerId)].filter(Boolean).join(' · ')}
              at={rule.updatedAt}
              actions={
                !viewOnly && (
                  <Button variant="secondary" size="xs" disabled={busy !== null} onClick={() => undo(computerId, rule)}>
                    {t('Undo')}
                  </Button>
                )
              }
            />
          )
        })}
      </NeedsYouList>
    </FeedSection>
  )
}
