import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import {
  showsSummaryBranch,
  SUMMARY_GROUPS,
  SUMMARY_SHOWN,
  threadSummary,
  type SummaryRowName,
} from '@ramu/shared/chat/threadSummary'
import { statusKind, threadStatus } from '@ramu/shared/chat/threadStatus'
import { pullRequestGlance, taskPullRequestState, pullRequestChecksChip } from '@ramu/shared/pullRequestState'
import type { TaskPullRequest } from '@ramu/shared/types'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { StatusGlyph } from '@/components/status-glyph'
import { GitBranch, GitPullRequest, Layers, ListChecks, Plug, Workflow } from '@/icons'
import { openChatContext, openInstructions } from '../chat/openInstructions'
import { useHost, useHostId } from './HostProvider'
import type { Task } from '@ramu/shared/types'
import { isConversation } from '@ramu/shared/chat/conversations'
import { useViewOnly } from '../composer/useViewOnly'
import { CommitPushButton } from '../git/CommitPushButton'
import { PullRequestTotals } from '../git/PullRequestGlance'
import { ChecksChip, PullRequestStateMark, StateBadge } from '../git/PullRequestIcon'
import { ThreadPullRequestsDialog } from '../git/ThreadPullRequestsDialog'
import { openThreadPullRequest } from '../git/openThreadPullRequest'
import { useGitChangeCount, useGitChanges } from '../git/useGitChangeCount'
import { useFailedChecks } from '../git/usePullRequestSupport'
import { formatCount, formatShortCount, t, useLanguage } from '../i18n'
import { openSourceControl, openSources } from './panelOpen'
import { Row, ShortList, SummaryGroup, SummarySlot } from './summaryParts'
import { useSummarySlotRefs } from './summarySlot'
import { useSourceGroups } from './useSourceCalls'
import { ProjectFolderRow, ProjectHostRow, ProjectRepositoryRows } from './ProjectPlace'
import { listCss } from './paneSizes'
import { summaryButton, useChatCovered, useSummaryActions, useSummaryKey, useSummaryOpen } from './summaryPane'
import { useWorkspace } from './workspace'

/**
 * Whether a key went to something else that floats above the page, such as a dialog a row opened. The chat draws some
 * rows through portals, so the popover can't tell by itself that what they open belongs to it.
 */
function inAnotherLayer({ target }: Event, popup: HTMLElement | null) {
  const layer = target instanceof Element ? target.closest('[data-base-ui-portal]') : null
  return !!layer && !layer.contains(popup)
}

/**
 * The summary's button in the title bar. The summary is a card over the conversation (see SummaryPane); while the panel
 * covers that, the button opens it as a popover. Either stays until this button or Escape closes it.
 */
export function ThreadSummary({ taskId }: { taskId: string }) {
  useLanguage()
  const ws = useWorkspace()
  const { card, popover } = useSummaryOpen(taskId)
  const covered = useChatCovered(taskId)
  const { key, setOpen, closePopover } = useSummaryActions(taskId)
  const open = covered ? popover : card
  const button = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const task = ws.task(taskId)
  const isChat = !!task && isConversation(task)
  const needsYou = useMemo(
    // A chat's panel button says it for its threads.
    () => !isChat && threadSummary(taskId, ws.tasks, (entry) => entry.goalState).needsYou,
    [isChat, taskId, ws.tasks],
  )
  // Quiet marks for what the closed card holds: a running goal, changes not yet committed.
  const bindings = (ws.bindings[taskId] ?? []).filter((binding) => !binding.folderOnly)
  const uncommitted = useGitChangeCount(taskId, bindings) > 0
  const goalRunning = task?.goalState?.status === 'active'
  // A popover belongs to the thread it was opened on, and goes with its button.
  useEffect(() => closePopover, [closePopover])
  return (
    <>
      <Button
        ref={button}
        variant="ghost"
        size="icon-sm"
        className="ghost relative bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground popup-open:bg-hover icon p-0 size-(--action-size) flex-none justify-center"
        data-summary-button={key}
        aria-label={t('Thread summary')}
        title={t('Thread summary')}
        aria-haspopup="dialog"
        aria-expanded={open}
        // Opened or closed while the person types in the find bar, it leaves the keyboard there.
        onMouseDown={(event) => {
          if (document.activeElement?.closest('.chat-find-bar')) event.preventDefault()
        }}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !open || covered) return
          event.stopPropagation()
          setOpen(false)
        }}
      >
        <ListChecks data-icon="inline-start" />
        {needsYou ? (
          <span
            role="status"
            aria-label={t('A started thread needs you')}
            className="absolute right-[3px] bottom-[3px] size-1.5 rounded-full bg-need pointer-events-none"
          />
        ) : goalRunning || uncommitted ? (
          <span
            role="status"
            aria-label={goalRunning ? t('The goal is running') : t('Changes not committed')}
            className={cn(
              'absolute right-[3px] bottom-[3px] size-1.5 rounded-full pointer-events-none',
              goalRunning ? '[background:var(--run)]' : 'bg-muted-foreground',
            )}
          />
        ) : null}
      </Button>
      <Popover
        open={popover}
        onOpenChange={(next, details) => {
          if (next) return
          // The person keeps it open while they work, so a press or the focus elsewhere leaves it, and a press on the
          // button is the button's to answer. Escape closes a dialog or list opened from a row first.
          if (details.reason !== 'escape-key' || inAnotherLayer(details.event, popup.current)) return details.cancel()
          closePopover()
        }}
      >
        <PopoverContent
          ref={popup}
          anchor={button}
          align="end"
          finalFocus={button}
          className="w-80 gap-0 p-0 text-control"
          aria-label={t('Thread summary')}
          // It is drawn from the title bar, whose own menu a right-click here would open.
          onContextMenu={(event) => event.stopPropagation()}
        >
          <SummaryRows taskId={taskId} />
        </PopoverContent>
      </Popover>
    </>
  )
}

/**
 * What the thread is doing, what came of it and where it belongs, in the order every device uses (`SUMMARY_GROUPS`). A
 * row that has nothing to say is left out, so a new thread shows little but its agent.
 */
function SummaryRows({ taskId }: { taskId: string }) {
  useLanguage()
  const viewOnly = useViewOnly()
  const key = useSummaryKey(taskId)
  const slotRefs: Partial<Record<SummaryRowName, (element: HTMLElement | null) => void>> = useSummarySlotRefs(taskId)
  const task = useWorkspace().task(taskId)
  // The chat holds the state of the rows with a slot and draws them itself (see summarySlot).
  const rows: Partial<Record<SummaryRowName, ReactNode>> = {
    changes: <ChangesRow taskId={taskId} />,
    'pull-request':
      task?.pullRequest &&
      (task.pullRequest.otherCount ? (
        <PullRequestRows taskId={taskId} title={task.title} pullRequest={task.pullRequest} />
      ) : (
        <PullRequestRow taskId={taskId} pullRequest={task.pullRequest} />
      )),
    commit: !task || isConversation(task) || viewOnly ? null : <CommitPushButton taskId={taskId} summary />,
    instructions: task?.instructions && !viewOnly && (
      <>
        <InstructionsRow taskId={taskId} kind={task.instructions} />
        {task.contextItems !== undefined && <ContextRow taskId={taskId} count={task.contextItems} />}
      </>
    ),
    // A chat's threads have their own tab in the panel.
    threads: !task || isConversation(task) ? null : <StartedThreadRows taskId={taskId} />,
    sources: <SourceRows taskId={taskId} />,
    ...(task && isConversation(task)
      ? {
          folder: <ProjectFolderRow task={task} />,
          repositories: <ProjectRepositoryRows task={task} />,
          host: <ProjectHostRow />,
        }
      : {}),
  }
  return (
    <OverlayScrollArea data-summary-of={key} className="min-h-0" contentClassName="flex flex-col pt-1 pb-2">
      {SUMMARY_GROUPS.map((group) => (
        <SummaryGroup key={group.name} label={t(group.name)}>
          {group.rows.map((name) => (
            <SummarySlot key={name} name={name} slotRef={slotRefs[name]} className={SLOT_CLASS[name]}>
              {rows[name]}
            </SummarySlot>
          ))}
        </SummaryGroup>
      ))}
    </OverlayScrollArea>
  )
}

/**
 * The summary's card over the top right of the chat, between the title bar, or the find bar while that is open, and the
 * message box. It takes no room from the
 * conversation, so opening it moves nothing, and in a very narrow chat it leaves a strip of the messages in view.
 */
export function SummaryPane({
  taskId,
  appear,
}: {
  taskId: string
  /** How the card opens and closes, from `useAppear`. */
  appear?: { ref: RefObject<HTMLDivElement | null>; 'data-appear': string; inert: boolean }
}) {
  useLanguage()
  const { key, setOpen } = useSummaryActions(taskId)
  const pane = useRef<HTMLElement>(null)
  const phase = appear?.['data-appear']
  // The card grows out of its button, wherever the title bar has it. The pane around it has no motion, so it is measured.
  useLayoutEffect(() => {
    const button = summaryButton(key)
    if (!pane.current || !button || phase === 'still') return
    const from = button.getBoundingClientRect(),
      to = pane.current.getBoundingClientRect()
    pane.current.style.setProperty(
      '--appear-origin',
      `${Math.round(from.left + from.width / 2 - to.left)}px ${Math.round(from.top + from.height / 2 - to.top)}px`,
    )
  }, [phase, key])
  // Escape in the card closes it and gives the keyboard back to its button. Listened for on the element, since the chat
  // draws some of its rows through portals; a menu opened from a row takes its own Escape first.
  useEffect(() => {
    const element = pane.current
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.stopPropagation()
      setOpen(false)
      summaryButton(key)?.focus()
    }
    element?.addEventListener('keydown', close)
    return () => element?.removeEventListener('keydown', close)
  }, [key, setOpen])
  return (
    // It is only as tall as it needs, and ends in line with the icon of the title bar's last button.
    <aside
      ref={pane}
      className="summary-pane pointer-events-none absolute top-[var(--chat-find-foot,var(--pane-bar-h,0px))] right-0 bottom-(--chat-foot,0px) z-10 flex min-h-0 max-w-[calc(100%-72px)] flex-col items-stretch pt-2 pr-(--title-bar-icon-inset) pb-2"
      style={{ width: listCss('summary') }}
      aria-label={t('Thread summary')}
    >
      <div
        {...appear}
        className="pointer-events-auto flex min-h-0 max-h-full flex-col rounded-(--radius-m) bg-popover text-popover-foreground ring-1 ring-foreground/10"
      >
        <SummaryRows taskId={taskId} />
      </div>
    </aside>
  )
}

/** The agents' own rows, which the agents panel draws too, take the card's text weight and right edge here. */
const SLOT_CLASS: Partial<Record<SummaryRowName, string>> = {
  agents: '[&_.agent-task-row]:pr-2 [&_.row-title_span]:font-normal',
}

/** The thread's branch and how much it changed; it opens Changes. */
function ChangesRow({ taskId }: { taskId: string }) {
  useLanguage()
  const { closePopover } = useSummaryActions(taskId)
  const ws = useWorkspace()
  const task = ws.task(taskId)
  const bindings = (ws.bindings[taskId] ?? []).filter((b) => b.setupState === 'ready' && !b.folderOnly)
  const changes = useGitChanges(taskId, bindings, true)
  const branch = changes.branch ?? task?.branch
  const lines = changes.added > 0 || changes.removed > 0
  const pullRequest = !!task?.pullRequest
  const changed = lines || changes.count > 0
  if (!bindings.length && !pullRequest) return null
  if (!showsSummaryBranch({ changed, pullRequest, branch, title: task?.title, branchFromTitle: task?.branchFromTitle }))
    return null
  const project = ws.projectOf(taskId)?.name
  const exact = t('{0} lines added, {1} lines removed', {
    '0': formatCount(changes.added),
    '1': formatCount(changes.removed),
  })
  return (
    <Row
      icon={<GitBranch aria-hidden="true" />}
      onClick={() => {
        closePopover()
        openSourceControl(ws, taskId)
      }}
      value={
        lines ? (
          <span className="inline-flex gap-1" title={exact} aria-label={exact}>
            <span className="text-ok">+{formatShortCount(changes.added)}</span>
            <span className="text-bad">−{formatShortCount(changes.removed)}</span>
          </span>
        ) : (
          !changed && t('No changes')
        )
      }
    >
      {branch ? (
        <BranchName branch={branch} title={[project, branch].filter(Boolean).join(' · ')} />
      ) : (
        <span className="min-w-0 truncate">{project ?? t('No repository')}</span>
      )}
    </Row>
  )
}

/** A branch without its folder prefix. One too long is cut at its start: its end tells it apart from its siblings. */
function BranchName({ branch, title }: { branch: string; title: string }) {
  return (
    <span className="min-w-0 truncate text-left [direction:rtl]" title={title}>
      <bdi dir="ltr">{branch.slice(branch.lastIndexOf('/') + 1)}</bdi>
    </span>
  )
}

/** The thread's pull request with its status; it opens the pull request beside the conversation. */
function PullRequestRow({ taskId, pullRequest }: { taskId: string; pullRequest: TaskPullRequest }) {
  useLanguage()
  const { closePopover } = useSummaryActions(taskId)
  const ws = useWorkspace()
  const failed = useFailedChecks(taskId, pullRequest)
  const status = taskPullRequestState(pullRequest)
  const checks = pullRequestChecksChip(pullRequest)
  // Its one status, as every other place shows it; failed checks say how many.
  const shown =
    failed && status.key === 'checks-failed' ? { ...status, label: '{0} failing', values: { 0: failed } } : status
  const showChecks =
    !!checks && checks.state === 'success' && (status.key === 'review-waiting' || status.key === 'ready')
  return (
    <Row
      icon={<GitPullRequest aria-hidden="true" />}
      onClick={() => {
        closePopover()
        openThreadPullRequest(ws, taskId, pullRequest)
      }}
      value={
        <span className="inline-flex flex-none items-center gap-1.5">
          {showChecks && <ChecksChip pr={pullRequest} />}
          <StateBadge state={shown} />
        </span>
      }
    >
      <span className="min-w-0 truncate">
        #{pullRequest.number} {pullRequest.title}
      </span>
    </Row>
  )
}

/** A thread's several pull requests: how they stand, the few that matter now, and the way to the rest. */
function PullRequestRows({
  taskId,
  title,
  pullRequest,
}: {
  taskId: string
  title: string
  pullRequest: TaskPullRequest
}) {
  useLanguage()
  const { closePopover } = useSummaryActions(taskId)
  const ws = useWorkspace()
  const { invoke } = useHost()
  const viewOnly = useViewOnly()
  const [listing, setListing] = useState(false)
  const { rows, totals, moreOpen } = pullRequestGlance(pullRequest)
  const open = (pr: TaskPullRequest) => {
    closePopover()
    openThreadPullRequest(ws, taskId, pr)
  }
  const list = viewOnly ? undefined : () => setListing(true)
  return (
    <>
      <Row icon={<GitPullRequest aria-hidden="true" />} aria-label={t('Pull requests')} onClick={list}>
        <PullRequestTotals totals={totals} />
      </Row>
      {rows.map(({ pr, badge }) => (
        <Row
          key={pr.url}
          icon={
            <span className="grid size-4 flex-none place-items-center">
              <PullRequestStateMark icon={badge.icon} tone={badge.tone} />
              <span className="sr-only">{t(badge.label, badge.values)}</span>
            </span>
          }
          title={`#${pr.number} ${pr.title}\n${t(badge.label, badge.values)}`}
          onClick={() => open(pr)}
        >
          <span className="min-w-0 truncate">
            #{pr.number} {pr.title}
          </span>
        </Row>
      ))}
      {moreOpen > 0 && (
        <Row quiet icon={<span className="size-4 flex-none" />} onClick={list}>
          {t('{0} more open', { 0: moreOpen })}
        </Row>
      )}
      {listing && (
        <ThreadPullRequestsDialog
          taskId={taskId}
          title={title}
          invoke={invoke}
          onOpenPullRequest={(pr) => {
            setListing(false)
            open(pr)
          }}
          onClose={() => setListing(false)}
        />
      )}
    </>
  )
}

/** A chat's standing instructions, or the ones this thread started with. */
function InstructionsRow({ taskId, kind }: { taskId: string; kind: NonNullable<Task['instructions']> }) {
  useLanguage()
  const hostId = useHostId()
  return (
    <Row
      quiet={kind === 'none'}
      icon={<ListChecks aria-hidden="true" />}
      onClick={() => openInstructions({ hostId, taskId, readOnly: kind === 'started' })}
    >
      {kind === 'none' ? t('Add instructions') : kind === 'started' ? t('Set by its project') : t('View and edit')}
    </Row>
  )
}

/** The repositories and folders the person gave a chat. */
function ContextRow({ taskId, count }: { taskId: string; count: number }) {
  useLanguage()
  const hostId = useHostId()
  return (
    <Row
      quiet={!count}
      icon={<Layers aria-hidden="true" />}
      onClick={() => openChatContext({ hostId, taskId })}
      value={count || undefined}
    >
      {count ? t('Context') : t('Add context')}
    </Row>
  )
}

/** The threads this one leads, those that need the person first; the finished ones wait behind View all. */
function StartedThreadRows({ taskId }: { taskId: string }) {
  useLanguage()
  const ws = useWorkspace()
  const summary = useMemo(() => threadSummary(taskId, ws.tasks, (entry) => entry.goalState), [taskId, ws.tasks])
  const open = summary.threads.filter(({ group }) => group !== 'done' && group !== 'finished').length
  return (
    <ShortList
      icon={<Workflow aria-hidden="true" />}
      shown={Math.min(open, SUMMARY_SHOWN)}
      counts={summary.parts.map((part) => t(part.text, part.values)).join(' · ')}
      rows={summary.threads.map(({ task, group }) => {
        const status = threadStatus(task, false, task.goalState)
        return (
          <Row
            key={task.id}
            quiet={group === 'done' || group === 'finished' || group === 'idle'}
            icon={
              <span className="grid size-4 flex-none place-items-center">
                <StatusGlyph status={group === 'done' ? 'done' : status ? statusKind(status) : 'idle'} />
              </span>
            }
            title={task.title}
            onClick={() => ws.openTask(task.id)}
          >
            <span className="min-w-0 truncate">{task.title}</span>
          </Row>
        )
      })}
    />
  )
}

/** What the thread drew on, as one line of names; it opens their tab, which lists them. */
function SourceRows({ taskId }: { taskId: string }) {
  useLanguage()
  const { closePopover } = useSummaryActions(taskId)
  const ws = useWorkspace()
  const groups = useSourceGroups(taskId)
  if (!groups?.length) return null
  return (
    <Row
      quiet
      icon={<Plug aria-hidden="true" />}
      onClick={() => {
        closePopover()
        openSources(ws, taskId)
      }}
    >
      {/* The names say what the row holds; its heading says that they are sources. */}
      <span className="min-w-0 truncate">
        {[...new Set(groups.map((group) => (group.kind === 'skill' ? t('Skills') : group.label)))].join(', ')}
      </span>
    </Row>
  )
}
