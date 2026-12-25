import {
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Ellipsis,
  GitBranch,
  GitFork,
  ListChecks,
  MessagesSquare,
  Plug,
  Sparkles,
  GitPullRequest,
} from '../icons'
import { Linking, View } from 'react-native'
import { useSay } from '../i18n'
import { STARTED_WAIT_LABELS, startedCounts, startedWait } from '@ramu/shared/chat/startedThreads'
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLatestStore, useStore, useStoreValue } from '../runtime/store'
import { STANDALONE, type Chat } from '../runtime/types'
import { control, font, space, useTheme } from '../theme'
import { LifecycleChip } from './LifecycleChip'
import { FoldingGroup, SheetGroup, SheetOption } from './SheetOptions'
import type { ArtifactInfo } from '@ramu/shared/artifacts'
import { planProgress } from '@ramu/shared/chat/planSteps'
import { SUMMARY_GROUPS, SUMMARY_SHOWN, type SummaryRowName } from '@ramu/shared/chat/threadSummary'
import { taskPullRequestState } from '@ramu/shared/pullRequestState'
import { PlanSteps } from './PlanSteps'
import { StateBadge } from './PullRequestParts'
import type { ThreadSources } from '@ramu/shared/chat/threadSources'
import { useThreadChanges } from '../runtime/threadChanges'
import { T } from './ui'
import { boardSummary, startedSummary } from '../runtime/startedSummary'
import { SummaryLine, useChatThreadsStatus, useLedThreads } from './StartedCounts'

/**
 * The threads this one leads on its host that are not archived, each with its project and the same chip its own screen
 * shows, opening it on tap: those asking the person first, the rest of a long list behind View all, and those done
 * under Done (n). Read from the thread list the phone already keeps live, so rows update in place. A chat's own threads
 * have their Threads list instead (`ChatThreadsRow`).
 */
export function StartedThreadsGroup({ chat, onThread }: { chat: Chat; onThread?: (taskId: string) => void }) {
  const say = useSay()
  const store = useStore()
  const [showDone, setShowDone] = useState(false)
  const [all, setAll] = useState(false)
  const { open, done } = useLedThreads(chat)
  const counts = useMemo(() => startedCounts(open), [open])
  if (!open.length && !done.length) return null
  const projectOf = (other: Chat) =>
    other.projectId === STANDALONE
      ? undefined
      : store.projects.find((entry) => entry.computerId === other.computerId && entry.id === other.projectId)?.name
  // A thread that is not at work says what it waits for: a free slot, another thread, its turn to land, or you.
  const waitOf = (other: Chat, group: string) => {
    if (group !== 'waiting' && group !== 'needs-you') return undefined
    const wait = startedWait(other, other.goal ?? other.goalState)
    return wait ? say(STARTED_WAIT_LABELS[wait]) : undefined
  }
  const threadRow = (other: Chat, group = 'done') => (
    <SheetOption
      key={other.id}
      icon={GitFork}
      title={other.title}
      help={[waitOf(other, group), projectOf(other)].filter(Boolean).join(' · ') || undefined}
      trailing={<LifecycleChip chat={other} />}
      onPress={onThread ? () => onThread(other.taskId) : undefined}
    />
  )
  const shown = all ? open : open.slice(0, SUMMARY_SHOWN)
  return (
    <FoldingGroup foldKey="info-threads" title={say('Threads')} right={<SummaryLine parts={startedSummary(counts)} />}>
      {shown.map((entry) => threadRow(entry.chat, entry.group))}
      {open.length > shown.length ? <ViewAll key="all" onPress={() => setAll(true)} /> : null}
      {done.length ? (
        <SheetOption
          key="done"
          icon={CircleCheck}
          title={say('Done ({0})', { 0: done.length })}
          trailing={<FoldMark open={showDone} />}
          onPress={() => setShowDone((shown) => !shown)}
        />
      ) : null}
      {showDone ? done.map((other) => threadRow(other)) : null}
    </FoldingGroup>
  )
}

/** A chat's way to its Threads list from its details, with how they stand. */
export function ChatThreadsRow({ chat, onOpen }: { chat: Chat; onOpen: () => void }) {
  const say = useSay()
  const status = useChatThreadsStatus(chat)
  return (
    <SheetGroup>
      <SheetOption
        key="threads"
        icon={MessagesSquare}
        title={say('Threads')}
        trailing={<SummaryLine parts={boardSummary(status)} />}
        onPress={onOpen}
      />
    </SheetGroup>
  )
}

function FoldMark({ open }: { open: boolean }) {
  const { c } = useTheme()
  const Mark = open ? ChevronDown : ChevronRight
  return <Mark size={control.icon.default} color={c.text2} />
}

const ViewAll = ({ onPress }: { onPress: () => void }) => {
  const say = useSay()
  return <SheetOption icon={Ellipsis} title={say('View all')} trailing={<FoldMark open={false} />} onPress={onPress} />
}

/**
 * The thread as a whole, by the same rules and in the same order as the desktop's summary (`SUMMARY_GROUPS`), since a
 * phone has no side panel for it: how far its plan is, what it changed with its pull request, the artifacts it made, the
 * threads it leads and what it drew on. What is live (its goal, agents, servers) is a chip on the thread's screen
 * instead. A part with nothing to say, or that an older host cannot tell, is left out.
 */
export function ThreadSummaryGroups({
  chat,
  project,
  branch,
  threads,
  onReview,
  onArtifact,
  onInstructions,
}: {
  chat: Chat
  project?: string
  branch?: string
  threads: ReactNode
  onReview?: () => void
  onArtifact?: (id: string) => void
  onInstructions?: (() => void) | undefined
}) {
  const groups: Partial<Record<SummaryRowName, ReactNode>> = {
    progress: <ProgressGroup chat={chat} />,
    // Its pull request is what came of the changes, so both are one group.
    changes: <ChangesGroup chat={chat} place={[project, branch].filter(Boolean).join(' · ')} onReview={onReview} />,
    results: <ArtifactsGroup chat={chat} onArtifact={onArtifact} />,
    instructions:
      chat.instructions && onInstructions ? (
        <InstructionsGroup kind={chat.instructions} onPress={onInstructions} />
      ) : null,
    threads,
    sources: <SourcesGroup chat={chat} />,
  }
  return SUMMARY_GROUPS.flatMap((group) => group.rows).map((name) => <Fragment key={name}>{groups[name]}</Fragment>)
}

/** A chat's standing instructions, or the ones this thread started with. */
function InstructionsGroup({ kind, onPress }: { kind: NonNullable<Chat['instructions']>; onPress: () => void }) {
  const say = useSay()
  return (
    <SheetGroup>
      <SheetOption
        key="instructions"
        icon={ListChecks}
        title={kind === 'none' ? say('Add instructions') : say('Chat instructions')}
        onPress={onPress}
      />
    </SheetGroup>
  )
}

/** How far the agent is in its own list of steps, which a tap lists. Nothing once every step is done. */
function ProgressGroup({ chat }: { chat: Chat }) {
  const say = useSay()
  const [open, setOpen] = useState(false)
  const plan = chat.doneAt ? undefined : chat.items?.findLast((item) => item.kind === 'plan')
  const progress = planProgress(plan?.entries)
  if (!plan || !progress) return null
  return (
    <SheetGroup>
      <SheetOption
        key="progress"
        icon={ListChecks}
        title={progress.step}
        help={`${say('Plan')} · ${say('{0} of {1}', { 0: progress.done, 1: progress.total })}`}
        trailing={<FoldMark open={open} />}
        onPress={() => setOpen((shown) => !shown)}
      />
      {open ? (
        <View key="steps" style={{ padding: space.m }}>
          <PlanSteps entries={plan.entries} />
        </View>
      ) : null}
    </SheetGroup>
  )
}

/** The lines the thread changed with its branch, and its pull request with its status. */
function ChangesGroup({ chat, place, onReview }: { chat: Chat; place: string; onReview?: () => void }) {
  const say = useSay()
  const store = useStore()
  const changes = useThreadChanges(store.invoke, store.isOnline(chat.computerId), chat)
  const pr = chat.pullRequest
  if (!changes && !pr) return null
  return (
    <FoldingGroup foldKey="info-changes" title={say('Changes')}>
      {changes ? (
        <SheetOption
          key="changes"
          icon={GitBranch}
          title={place || say('Changes')}
          onPress={onReview}
          trailing={
            changes.added > 0 || changes.removed > 0 ? (
              <T
                size={font.caption}
                style={{ fontVariant: ['tabular-nums'] }}
                accessibilityLabel={say('{0} lines added, {1} lines removed', {
                  '0': changes.added,
                  '1': changes.removed,
                })}
              >
                <T size={font.caption} tone="ok">{`+${changes.added}`}</T>
                <T size={font.caption} tone="bad">{` −${changes.removed}`}</T>
              </T>
            ) : undefined
          }
        />
      ) : null}
      {pr ? (
        <SheetOption
          key="pull-request"
          icon={GitPullRequest}
          title={`#${pr.number} ${pr.title}`}
          trailing={<StateBadge state={taskPullRequestState(pr)} />}
          onPress={() => void Linking.openURL(pr.url)}
        />
      ) : null}
    </FoldingGroup>
  )
}

/** The artifacts the thread made, latest first, the rest of a long list behind View all. */
function ArtifactsGroup({ chat, onArtifact }: { chat: Chat; onArtifact?: (id: string) => void }) {
  const say = useSay()
  const [all, setAll] = useState(false)
  const made = useThreadArtifacts(chat)
  if (!made.length) return null
  const shown = all ? made : made.slice(0, SUMMARY_SHOWN)
  return (
    <FoldingGroup foldKey="info-artifacts" title={say('Artifacts')}>
      {shown.map((page) => (
        <SheetOption
          key={page.id}
          leading={<T size={font.body}>{page.icon}</T>}
          title={page.title}
          onPress={onArtifact && (() => onArtifact(page.id))}
        />
      ))}
      {made.length > shown.length ? <ViewAll key="all" onPress={() => setAll(true)} /> : null}
    </FoldingGroup>
  )
}

/** The connectors and skills the thread drew on. */
function SourcesGroup({ chat }: { chat: Chat }) {
  const say = useSay()
  const sources = useThreadSources(chat)
  if (!sources || !(sources.connectors.length + sources.skills.length)) return null
  return (
    <FoldingGroup foldKey="info-sources" title={say('Sources')}>
      {sources.connectors.map((name) => (
        <SheetOption key={`connector:${name}`} icon={Plug} title={name} help={say('Connector')} />
      ))}
      {sources.skills.map((name) => (
        <SheetOption key={`skill:${name}`} icon={Sparkles} title={name} help={say('Skill')} />
      ))}
    </FoldingGroup>
  )
}

/** The artifacts this thread published, read when the sheet opens; none until read and on an older host. */
function useThreadArtifacts(chat: Chat): ArtifactInfo[] {
  const latest = useLatestStore()
  const [pages, setPages] = useState<ArtifactInfo[]>([])
  const online = useStoreValue((store) => store.isOnline(chat.computerId))
  const { computerId, sessionId } = chat
  useEffect(() => {
    if (!online || !sessionId) return
    let current = true
    const read = () =>
      void latest()
        .invoke(computerId, 'artifacts.list')
        .then(
          (list) =>
            current &&
            setPages(list.filter((page) => page.sessionId === sessionId).sort((a, b) => b.changedAt - a.changedAt)),
          () => undefined,
        )
    read()
    // One deleted or renamed while the panel is open leaves or changes here too.
    const off = latest().subscribe(computerId, (...[channel, payload]) => {
      if (channel === 'artifacts:changed' && !(payload as { run?: unknown }).run) read()
    })
    return () => {
      current = false
      off()
    }
  }, [online, computerId, sessionId, latest])
  return pages
}

/** The connectors and skills a thread's agents used, read when the sheet opens; null until read and on an older host. */
function useThreadSources(chat: Chat): ThreadSources | null {
  const latest = useLatestStore()
  const [sources, setSources] = useState<ThreadSources | null>(null)
  const online = useStoreValue((store) => store.isOnline(chat.computerId))
  useEffect(() => {
    if (!online) return
    let current = true
    latest()
      .invoke(chat.computerId, 'agent.sources', chat.taskId)
      .then(
        (value) => current && setSources(value),
        () => undefined,
      )
    return () => {
      current = false
    }
  }, [online, chat.computerId, chat.taskId, latest])
  return sources
}
