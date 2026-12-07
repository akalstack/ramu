import { useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import {
  quietReasonText,
  ruleText,
  type GoneQuietItem,
  type NotUrgentRule,
  type QuietSnapshot,
} from '@ramu/shared/goneQuiet'
import { laterUntilText, type LaterEntry, type LaterRequest } from '@ramu/shared/needsYouLater'
import { BellOff, Clock, Sparkles } from '@/icons'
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
import { notify } from '@/components/app-toaster'
import { TOAST_MS } from '../chat/notificationCenter'

const quietKey = (host: string) => ipcQueryKeyOn(host, 'threads.quiet')

/**
 * Every reachable host's gone quiet items, learned rules and Later list. A host that refuses (a viewer, or one from before Gone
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

/** Where a gone quiet item's next step is: the pull request's review, the mail in its mailbox, or the thread. */
export function useOpenQuiet() {
  const { select, activeHost } = useHostSelection()
  const ws = useWorkspace()
  return (host: string, item: GoneQuietItem) => {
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
}

/** A gone quiet item's step for Needs you's detail pane: why it waits and Open, where its next step is. */
export function QuietDetail({ host, item }: { host: string; item: GoneQuietItem }) {
  useLanguage()
  const open = useOpenQuiet()
  return (
    <NeedsYouRow
      title={item.title || t('(no subject)')}
      meta={quietWhy(item)}
      at={item.since}
      onOpen={() => open(host, item)}
      actions={
        <Button size="xs" onClick={() => open(host, item)}>
          {t('Open')}
        </Button>
      }
    />
  )
}

/** The line a learned rule's toast and row say, in the person's language. */
const ruleLine = (rule: NotUrgentRule) => {
  const line = ruleText(rule)
  return t(line.text, line.values)
}

/**
 * **Later** on an item: it leaves Waiting on every device until its time or until it changes. When the host learns a
 * rule from a repeat, a toast says what it learned, with Undo.
 */
export function putLater(host: string, request: LaterRequest) {
  return invokeOn(host, 'threads.later', request)
    .then(({ rule }) => {
      void refresh(host)
      if (rule)
        notify.add({
          timeout: TOAST_MS.info,
          title: t('Learned: {0}', { 0: ruleLine(rule) }),
          actionProps: { children: t('Undo'), onClick: () => void forgetRule(host, rule.id) },
        })
    })
    .catch((error) => notifyError(errorText(error)))
}

const forgetRule = (host: string, ruleId: string) =>
  invokeOn(host, 'threads.forgetRule', ruleId)
    .then(() => refresh(host))
    .catch((error) => notifyError(errorText(error)))

/** When a Later entry comes back, in the person's language. */
export function laterWhen(entry: Pick<LaterEntry, 'until'>, now = Date.now()) {
  const when = laterUntilText(entry, now)
  return t(when.text, {
    0: when.date ? new Date(when.date).toLocaleDateString(formatLocale(), { month: 'short', day: 'numeric' }) : '',
  })
}

/** Later's tab: every reachable host's items put away, soonest back first, each with **Bring back**. */
export function LaterList({
  hosts,
  where,
}: {
  hosts: { computerId: string; snapshot: QuietSnapshot }[]
  where: (computerId: string) => string
}) {
  useLanguage()
  const viewOnly = useViewOnly()
  const [busy, setBusy] = useState<string | null>(null)
  const entries = hosts
    .flatMap(({ computerId, snapshot }) => (snapshot.later ?? []).map((entry) => ({ computerId, entry })))
    .sort((a, b) => (a.entry.until ?? Infinity) - (b.entry.until ?? Infinity) || b.entry.createdAt - a.entry.createdAt)
  if (!entries.length) return null
  const back = (computerId: string, entry: LaterEntry) => {
    setBusy(entry.id)
    void invokeOn(computerId, 'threads.bringBack', entry.id)
      .then(() => refresh(computerId))
      .catch((error) => notifyError(errorText(error)))
      .finally(() => setBusy(null))
  }
  return (
    <FeedSection title={t('Later')} count={entries.length}>
      <NeedsYouList>
        {entries.map(({ computerId, entry }) => (
          <NeedsYouRow
            key={`${computerId}:${entry.id}`}
            mark={
              <NeedsYouMark tone="neutral">
                <Clock />
              </NeedsYouMark>
            }
            title={entry.title || t('(no subject)')}
            meta={[laterWhen(entry), where(computerId)].filter(Boolean).join(' · ')}
            at={entry.createdAt}
            actions={
              !viewOnly && (
                <Button variant="secondary" size="xs" disabled={busy !== null} onClick={() => back(computerId, entry)}>
                  {t('Bring back')}
                </Button>
              )
            }
          />
        ))}
      </NeedsYouList>
    </FeedSection>
  )
}

/**
 * Learned's rules on every reachable host, each with Undo, so a wrong guess about what can wait is one click away. Rules
 * the older Not urgent made are listed the same way.
 */
export function LearnedRules({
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
    void forgetRule(computerId, rule.id).finally(() => setBusy(null))
  }
  return (
    <FeedSection title={t('Rules')} count={rules.length}>
      <NeedsYouList>
        {rules.map(({ computerId, rule }) => (
          <NeedsYouRow
            key={`${computerId}:${rule.id}`}
            mark={<NeedsYouMark tone="neutral">{rule.laterCount ? <Sparkles /> : <BellOff />}</NeedsYouMark>}
            title={ruleLine(rule)}
            meta={[
              rule.laterCount
                ? t('You put this in Later {0} times', { 0: rule.laterCount })
                : t('You marked this not urgent before'),
              where(computerId),
            ]
              .filter(Boolean)
              .join(' · ')}
            at={rule.updatedAt}
            actions={
              !viewOnly && (
                <Button variant="secondary" size="xs" disabled={busy !== null} onClick={() => undo(computerId, rule)}>
                  {t('Undo')}
                </Button>
              )
            }
          />
        ))}
      </NeedsYouList>
    </FeedSection>
  )
}
