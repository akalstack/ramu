import {
  ChevronDown,
  ChevronRight,
  Ellipsis,
  GitBranch,
  Layers,
  ListChecks,
  MessagesSquare,
  Plug,
  Sparkles,
  GitPullRequest,
} from '../icons'
import { Linking, View } from 'react-native'
import { useSay } from '../i18n'
import { summaryThreads, SUMMARY_THREADS, threadBoardTotals } from '@ramu/shared/chat/threadBoard'
import { shownDone } from '@ramu/shared/chat/threadDone'
import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { useLatestStore, useStore, useStoreValue } from '../runtime/store'
import { STANDALONE, type Chat } from '../runtime/types'
import { control, font, space, useTheme } from '../theme'
import { FoldingGroup, SheetGroup, SheetOption } from './SheetOptions'
import { planProgress } from '@ramu/shared/chat/planSteps'
import { SUMMARY_GROUPS, type SummaryRowName } from '@ramu/shared/chat/threadSummary'
import { taskPullRequestState } from '@ramu/shared/pullRequestState'
import { PlanSteps } from './PlanSteps'
import { PullRequestGlanceGroup, PullRequestGlyph, StateBadge } from './PullRequestParts'
import type { ThreadSources } from '@ramu/shared/chat/threadSources'
import { useThreadChanges } from '../runtime/threadChanges'
import { paletteTone, T } from './ui'
import { rowGoal } from '../runtime/rowGoal'
import { boardSummary } from '../runtime/startedSummary'
import { SummaryLine, useLedThreads } from './StartedCounts'
import { ThreadRowMark, ThreadRowTime, useThreadRowState } from './ThreadRowState'

/**
 * The threads a project or thread leads, by the desktop's rules: those that ask the person, failed, work, wait or have
 * work to review, a few at most, under how they all stand in words. View all opens a project's Threads list and unfolds
 * a thread's own here. Read from the thread list the phone already keeps live, so rows update in place.
 */
export function SummaryThreadsGroup({
  chat,
  onThread,
  onAll,
}: {
  chat: Chat
  onThread?: (thread: Chat) => void
  /** Opens a project's Threads list; a thread has none. */
  onAll?: () => void
}) {
  const say = useSay()
  const [unfolded, setUnfolded] = useState(false)
  const { threads, sections } = useLedThreads(chat)
  // An older finished thread may still be only on its host.
  const partly = useStoreValue(({ doneBases }) =>
    threads.some((other) => {
      const base = doneBases[other.computerId]
      return !!base && base.floor !== 'end'
    }),
  )
  if (!threads.length) return null
  const pressing = summaryThreads(sections, rowGoal).slice(0, SUMMARY_THREADS)
  const rest = unfolded
    ? sections.flatMap((section) => section.threads).filter((other) => !pressing.includes(other))
    : []
  const named = new Set(threads.map((other) => `${other.computerId}:${other.projectId}`)).size > 1
  const row = (other: Chat) => (
    <SummaryThreadRow
      key={other.id}
      chat={other}
      named={named}
      onPress={onThread ? () => onThread(other) : undefined}
    />
  )
  return (
    <FoldingGroup
      foldKey="info-threads"
      title={say('Threads')}
      right={<SummaryLine parts={boardSummary(threadBoardTotals(sections))} />}
    >
      {pressing.map(row)}
      {rest.map(row)}
      {!unfolded && (onAll || threads.length > pressing.length) ? (
        <SheetOption
          key="all"
          icon={onAll ? MessagesSquare : Ellipsis}
          title={say('View all')}
          trailing={
            <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
              {`${threads.length}${onAll && partly ? '+' : ''}`}
            </T>
          }
          onPress={onAll ?? (() => setUnfolded(true))}
        />
      ) : null}
    </FoldingGroup>
  )
}

/** One of those threads: its mark, its title, its repository when there are several, and its state word or else its time. */
function SummaryThreadRow({ chat, named, onPress }: { chat: Chat; named: boolean; onPress?: () => void }) {
  const { c } = useTheme()
  const state = useThreadRowState(chat, { unread: false, done: shownDone(chat) })
  const online = useStoreValue((store) => store.isOnline(chat.computerId))
  const repository = useStoreValue(({ projects }) =>
    named && chat.projectId !== STANDALONE
      ? projects.find((entry) => entry.computerId === chat.computerId && entry.id === chat.projectId)?.name
      : undefined,
  )
  // Work to review has no state of its own to mark: its pull request says it.
  const pr = state.mark || chat.pending ? null : chat.pullRequest
  const stage = pr && taskPullRequestState(pr)
  return (
    <SheetOption
      leading={
        pr && stage ? (
          <PullRequestGlyph pr={pr} state={stage} size={13} color={c[paletteTone(stage.tone)]} />
        ) : (
          <ThreadRowMark chat={chat} state={state} />
        )
      }
      title={chat.title}
      help={repository}
      trailing={
        state.word ? (
          <T size={font.caption} weight="500" tone={state.tone} style={state.soft}>
            {state.word}
          </T>
        ) : (
          <ThreadRowTime chat={chat} state={state} online={online} />
        )
      }
      onPress={onPress}
    />
  )
}

function FoldMark({ open }: { open: boolean }) {
  const { c } = useTheme()
  const Mark = open ? ChevronDown : ChevronRight
  return <Mark size={control.icon.default} color={c.text2} />
}

export const ViewAll = ({ onPress }: { onPress: () => void }) => {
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
  results,
  place,
  onReview,
  onPullRequests,
  onInstructions,
  onContext,
}: {
  chat: Chat
  project?: string
  branch?: string
  threads: ReactNode
  /** What it made and was given (`WorkContentsGroups`). */
  results: ReactNode
  /** A project's folder and repositories (`ProjectPlaceGroups`). */
  place?: ReactNode
  onReview?: () => void
  /** Opens the thread's list of pull requests. */
  onPullRequests?: (() => void) | undefined
  onInstructions?: (() => void) | undefined
  onContext?: (() => void) | undefined
}) {
  const groups: Partial<Record<SummaryRowName, ReactNode>> = {
    progress: <ProgressGroup chat={chat} />,
    // Its pull request is what came of the changes, so both are one group.
    changes: (
      <ChangesGroup
        chat={chat}
        place={[project, branch].filter(Boolean).join(' · ')}
        onReview={onReview}
        onPullRequests={onPullRequests}
      />
    ),
    results,
    instructions:
      chat.instructions && onInstructions ? (
        <InstructionsGroup chat={chat} kind={chat.instructions} onPress={onInstructions} onContext={onContext} />
      ) : null,
    threads,
    sources: <SourcesGroup chat={chat} />,
    folder: place,
  }
  return SUMMARY_GROUPS.flatMap((group) => group.rows).map((name) => <Fragment key={name}>{groups[name]}</Fragment>)
}

/** A chat's standing instructions and its context, or the instructions this thread started with. */
function InstructionsGroup({
  chat,
  kind,
  onPress,
  onContext,
}: {
  chat: Chat
  kind: NonNullable<Chat['instructions']>
  onPress: () => void
  onContext: (() => void) | undefined
}) {
  const say = useSay()
  return (
    <SheetGroup>
      <SheetOption
        key="instructions"
        icon={ListChecks}
        title={kind === 'none' ? say('Add instructions') : say('Project instructions')}
        onPress={onPress}
      />
      {chat.contextItems !== undefined && onContext ? (
        <SheetOption
          key="context"
          icon={Layers}
          title={chat.contextItems ? `${say('Project context')} · ${chat.contextItems}` : say('Add context')}
          onPress={onContext}
        />
      ) : null}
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
function ChangesGroup({
  chat,
  place,
  onReview,
  onPullRequests,
}: {
  chat: Chat
  place: string
  onReview?: () => void
  onPullRequests?: (() => void) | undefined
}) {
  const say = useSay()
  const store = useStore()
  const changes = useThreadChanges(store.invoke, store.isOnline(chat.computerId), chat)
  // Several are a group of their own, which says how they stand.
  const several = chat.pullRequest?.otherCount ? chat.pullRequest : null
  const pr = several ? null : chat.pullRequest
  const group =
    changes || pr ? (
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
    ) : null
  return several ? (
    <>
      {group}
      <PullRequestGlanceGroup pr={several} onAll={onPullRequests} />
    </>
  ) : (
    group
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
