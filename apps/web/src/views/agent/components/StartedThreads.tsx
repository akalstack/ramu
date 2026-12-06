import { useState } from 'react'
import { ChevronRight, Eye, GitFork, MessageCircle, MessageSquareShare, X } from '@/icons'
import { channelOriginTitle } from '@ramu/shared/chat/channelOrigin'
import type { MessageOrigin, StartedThread, TaskStatus, ThreadReportOutcome } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { MarkdownText } from '../../../chat/MarkdownText'
import { t, useLanguage } from '../../../i18n'
import { useWorkspace } from '../../../workspace/workspace'
import { useHost } from '../../../workspace/HostProvider'
import { notifyError } from '../../../chat/Notifications'
import { errorText } from '../../../lib/errors'
import { CARET_CLASS, GHOST_TEXT_BUTTON_CLASS, TOOL_DISCLOSURE_PANEL_CLASS } from '../styles'
import { MessageTime } from './MessageTime'

/** The header chip on a thread an agent started: it opens the starting thread. */
export function ThreadOriginChip({ taskId }: { taskId: string | undefined }) {
  useLanguage()
  const ws = useWorkspace()
  const origin = ws.tasks.find((task) => task.id === taskId)?.startedFrom
  if (!origin) return null
  // A thread another host's agent started cannot be opened from here: it names that host and its thread there.
  if (origin.host)
    return (
      <span
        className="inline-flex max-w-[260px] items-center gap-1 text-caption text-muted-foreground"
        title={t('Started by an agent on {0}', { '0': origin.host })}
      >
        <GitFork size={13} aria-hidden="true" />
        <span className="min-w-0 truncate">
          {t('From {0} on {1}', { '0': origin.title ?? t('another thread'), '1': origin.host })}
        </span>
      </span>
    )
  if (!origin.taskId) return null
  const starter = origin.taskId
  const label = t('From {0}', { '0': origin.title ?? t('another thread') })
  return (
    <Button
      variant="ghost"
      size="sm"
      className={`${GHOST_TEXT_BUTTON_CLASS} max-w-[260px]`}
      title={t('Started by the agent in {0}', { '0': origin.title ?? '' })}
      onClick={() => ws.openTask(starter)}
    >
      <GitFork size={13} aria-hidden="true" />
      <span className="min-w-0 truncate">{label}</span>
    </Button>
  )
}

/**
 * Ramu's chat follows a thread it messaged without starting it, so the thread's reports go to the chat. The person sees
 * that here and can stop it; the chat follows again only if it messages the thread again.
 */
export function ThreadFollowersChip({ taskId }: { taskId: string | undefined }) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const followers = ws.tasks.find((task) => task.id === taskId)?.followedBy
  if (!taskId || !followers?.length) return null
  const label = t('Ramu’s chat is following this thread')
  return (
    <span className="inline-flex max-w-[300px] items-center gap-1 text-caption text-muted-foreground" title={label}>
      <Eye size={13} aria-hidden="true" />
      <span className="min-w-0 truncate">{t('Followed by Ramu’s chat')}</span>
      <Button
        variant="ghost"
        size="icon-xs"
        disabled={busy}
        aria-label={t('Stop following')}
        title={t('Stop following: its reports no longer go to Ramu’s chat')}
        onClick={() => {
          setBusy(true)
          void invoke('threads.unfollow', taskId)
            .catch((error: unknown) => notifyError(errorText(error), t('Stop following')))
            .finally(() => setBusy(false))
        }}
      >
        <X size={12} />
      </Button>
    </span>
  )
}

/**
 * The threads the starting thread's agent started, each one a click away: a quiet heading and one line per thread with
 * how it is doing, like the agents it starts, since this is progress to glance at rather than something to decide.
 */
export function ThreadsStartedCard({ threads }: { threads: StartedThread[] }) {
  useLanguage()
  const ws = useWorkspace()
  const title = threads.length === 1 ? t('Started a thread') : t('Started {0} threads', { '0': threads.length })
  return (
    <div className="my-1 text-control" role="group" aria-label={title}>
      <div className="flex min-h-7 items-center gap-2 px-1.5 text-muted-foreground">
        <GitFork size={14} className="flex-none" aria-hidden="true" />
        <span className="font-medium text-soft">{title}</span>
      </div>
      <ul className="m-0 ml-3 flex list-none flex-col [border-left:1px_solid_var(--line)] py-0 pr-0 pl-1.5">
        {threads.map((thread, index) => {
          const task = thread.taskId && !thread.host ? ws.tasks.find((each) => each.id === thread.taskId) : undefined
          const status = task ? STATUS[task.status] : undefined
          const meta = [
            thread.projectName,
            thread.host ? t('on {0}', { '0': thread.host }) : '',
            thread.pending ? t('Waiting for {0}', { '0': thread.host ?? '' }) : '',
          ]
            .filter(Boolean)
            .join(' · ')
          const body = (
            <>
              <span className="min-w-0 flex-1 text-left">
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="min-w-0 max-w-[60%] flex-none truncate font-medium text-foreground">
                    {task?.title || thread.title}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-caption font-normal text-muted-foreground">
                    {status && (
                      <span className={status.tone}>
                        {t(status.label)}
                        {meta ? ' · ' : ''}
                      </span>
                    )}
                    {meta}
                  </span>
                </span>
                {thread.error && (
                  <span className="block text-caption font-normal whitespace-normal text-bad">{thread.error}</span>
                )}
              </span>
              {task && <ChevronRight size={13} className="flex-none text-muted-foreground" aria-hidden="true" />}
            </>
          )
          return (
            <li key={thread.taskId || index}>
              {task ? (
                <Button
                  variant="ghost"
                  className="h-auto min-h-7 w-full min-w-0 justify-start gap-2 px-1.5 py-1 text-control font-normal"
                  title={t('Open thread')}
                  onClick={() => ws.openTask(task.id)}
                >
                  {body}
                </Button>
              ) : (
                <div className="flex min-h-7 min-w-0 items-center gap-2 px-1.5 py-1">{body}</div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** How a started thread is doing now, so the starting thread shows progress without opening each one. */
const STATUS: Partial<Record<TaskStatus, { label: string; tone: string }>> = {
  running: { label: 'Working', tone: 'text-foreground' },
  'needs-input': { label: 'Needs input', tone: 'text-warn' },
  'ready-for-review': { label: 'Ready for review', tone: 'text-good' },
  failed: { label: 'Failed', tone: 'text-bad' },
  archived: { label: 'Archived', tone: '' },
}

const REPORT_TITLES: Record<ThreadReportOutcome, string> = {
  completed: '{0} finished',
  'needs-input': '{0} is waiting for you',
  failed: '{0} failed',
  interrupted: '{0} was interrupted',
  cancelled: '{0} was stopped',
}

/**
 * A message another thread sent this one: its report when it finished, failed or needs you, or a note its agent wrote.
 * The agent here received the full message; the person reads who sent it and what it said, one click from that thread.
 */
export function ThreadMessageCard({ from, at }: { from: Exclude<MessageOrigin, { kind: 'ramu' }>; at?: number }) {
  useLanguage()
  const ws = useWorkspace()
  const report = from.kind === 'thread-report'
  const thread = from.kind === 'channel-message' ? null : from
  const taskId = thread?.taskId
  const openable = !thread?.host && !!taskId && ws.tasks.some((task) => task.id === taskId)
  const title =
    from.kind === 'channel-message'
      ? channelOriginTitle(from, t)
      : report
        ? t(REPORT_TITLES[from.outcome], { '0': from.title })
        : from.kind === 'thread-message' && from.ramuChat
          ? t('Message from Ramu’s chat')
          : t('Message from {0}', { '0': from.title })
  const Icon = from.kind === 'channel-message' ? MessageCircle : report ? GitFork : MessageSquareShare
  return (
    <div
      className={`m-[12px_0] flex items-start gap-3 rounded-(--radius-m) bg-fill p-[12px_15px] ${report && from.outcome === 'failed' ? 'shadow-[inset_2px_0_0_var(--bad)]' : ''}`}
      role="note"
      aria-label={title}
    >
      <Icon size={16} className="mt-0.5 flex-none text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1 text-left">
        <div className="flex min-w-0 items-center gap-2">
          <strong className="min-w-0 flex-1 truncate font-medium">{title}</strong>
          {thread?.host && (
            <span className="flex-none text-caption text-muted-foreground">{t('on {0}', { '0': thread.host })}</span>
          )}
          <span className="flex-none text-caption text-muted-foreground">
            <MessageTime at={at} />
          </span>
          {openable && (
            <Button variant="ghost" size="sm" className={GHOST_TEXT_BUTTON_CLASS} onClick={() => ws.openTask(taskId!)}>
              {t('Open thread')}
            </Button>
          )}
        </div>
        {from.detail && (
          <Collapsible defaultOpen={!report}>
            <CollapsibleTrigger
              render={<Button variant="ghost" size="sm" />}
              className="group -ml-2 mt-0.5 h-6 gap-1 px-2 text-caption font-normal text-muted-foreground"
            >
              {report ? t('Report') : t('Message')}
              <ChevronRight size={12} className={`${CARET_CLASS} group-data-[panel-open]:rotate-90`} />
            </CollapsibleTrigger>
            <CollapsibleContent className={TOOL_DISCLOSURE_PANEL_CLASS}>
              <MarkdownText density="compact" className="msg assistant mt-1 max-h-[360px] overflow-y-auto">
                {from.detail}
              </MarkdownText>
            </CollapsibleContent>
          </Collapsible>
        )}
      </div>
    </div>
  )
}
