import { Bot, ChevronDown, ChevronUp, GitBranch, GitPullRequest, ListChecks, Plug, ThreadGlyph } from '../icons'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { useSay } from '../i18n'
import { summaryThreads, SUMMARY_THREADS, threadBoardTotals } from '@ramu/shared/chat/threadBoard'
import { reasonText, threadAsks } from '@ramu/shared/needsYouReasons'
import { shownDone } from '@ramu/shared/chat/threadDone'
import { Fragment, useState, type ReactNode } from 'react'
import { useStore, useStoreValue } from '../runtime/store'
import { STANDALONE, type Chat } from '../runtime/types'
import { control, font, space, useTheme } from '../theme'
import { FoldingGroup, SheetGroup, SheetOption } from './SheetOptions'
import { isConversation } from '@ramu/shared/chat/conversations'
import { helperActive } from '@ramu/shared/chat/helperPresentation'
import { planProgress } from '@ramu/shared/chat/planSteps'
import { detailsGroups, namesLine, type SummaryRowName } from '@ramu/shared/chat/threadSummary'
import { taskPullRequestState } from '@ramu/shared/pullRequestState'
import { PlanSteps } from './PlanSteps'
import { PullRequestFoot, PullRequestGlanceGroup, PullRequestGlyph } from './PullRequestParts'
import { everyAgent } from '../runtime/threadActivity'
import { openPullRequestLink } from '../runtime/openPullRequest'
import { useThreadSources } from '../runtime/useThreadSources'
import { useThreadChanges } from '../runtime/threadChanges'
import { paletteTone, T } from './ui'
import { rowGoal } from '../runtime/rowGoal'
import { boardSummary } from '../runtime/startedSummary'
import { SummaryLine, useLedThreads } from './StartedCounts'
import { StatusGlyph } from './StatusGlyph'
import { RowMark } from './ThreadMark'
import { ViewAll } from './ViewAll'
import { ThreadRowMark, ThreadRowTime, useThreadRowState } from './ThreadRowState'

/**
 * The threads a project or thread leads, by the desktop's rules: those that ask the person, failed, work, wait or have
 * work to review, a few at most, under how they all stand in words. View all opens the list of them all. Read from the thread list the phone already keeps live, so rows update in place.
 */
export function SummaryThreadsGroup({
  chat,
  onThread,
  onAll,
}: {
  chat: Chat
  onThread?: (thread: Chat) => void
  /** Opens the Threads list. */
  onAll: () => void
}) {
  const say = useSay()
  const { threads, sections } = useLedThreads(chat)
  // An older finished thread may still be only on its host.
  const partly = useStoreValue(({ doneBases }) =>
    threads.some((other) => {
      const base = doneBases[other.computerId]
      return !!base && base.floor !== 'end'
    }),
  )
  if (!threads.length) return null
  // A project names those that ask in a part of its own, with what they ask.
  const asking = new Set(isConversation(chat) ? threadAsks(threads, itself).map(({ thread }) => thread) : [])
  const pressing = summaryThreads(sections, rowGoal)
    .filter((other) => !asking.has(other))
    .slice(0, SUMMARY_THREADS)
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
      {/* A project's list also holds what is done, so its way there stands even when every row is here. */}
      {isConversation(chat) || threads.length > pressing.length ? (
        <ViewAll key="all" icon={ThreadGlyph} total={`${threads.length}${partly ? '+' : ''}`} onPress={onAll} />
      ) : null}
    </FoldingGroup>
  )
}

const itself = (chat: Chat) => chat

/** The project's threads that ask a question, an approval or a sign-in, with what they ask; one opens where it waits. */
export function ProjectAsksGroup({
  chat,
  onThread,
  onAll,
}: {
  chat: Chat
  onThread?: (thread: Chat) => void
  /** Opens the Threads list. */
  onAll: () => void
}) {
  const say = useSay()
  const asks = threadAsks(useLedThreads(chat).threads, itself)
  if (!asks.length) return null
  return (
    <SheetGroup title={say('Needs you')}>
      {asks.slice(0, SUMMARY_THREADS).map(({ thread, reason }) => (
        <SheetOption
          key={thread.id}
          leading={<RowMark chat={thread} computerId={thread.computerId} />}
          title={thread.title}
          help={reasonText(reason, say)}
          trailing={<StatusGlyph status="needs-you" size={14} />}
          onPress={onThread ? () => onThread(thread) : undefined}
        />
      ))}
      {asks.length > SUMMARY_THREADS ? (
        <ViewAll key="all" icon={ThreadGlyph} total={String(asks.length)} onPress={onAll} />
      ) : null}
    </SheetGroup>
  )
}

/** One of those threads: its repository's icon, its title, the repository when there are several, then how it stands. */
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
      leading={<RowMark chat={chat} computerId={chat.computerId} lines={repository ? 2 : 1} />}
      title={chat.title}
      help={repository}
      trailing={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {pr && stage ? (
            <PullRequestGlyph pr={pr} state={stage} size={13} color={c[paletteTone(stage.tone)]} />
          ) : (
            <ThreadRowMark chat={chat} state={state} />
          )}
          {state.word ? (
            <T size={font.caption} weight="500" tone={state.tone} style={state.soft}>
              {state.word}
            </T>
          ) : (
            <ThreadRowTime chat={chat} state={state} online={online} />
          )}
        </View>
      }
      onPress={onPress}
    />
  )
}

/** The arrow of a row that opens something under itself; one that opens a page has its own (`ViewAll`). */
function FoldMark({ open }: { open: boolean }) {
  const { c } = useTheme()
  const Mark = open ? ChevronUp : ChevronDown
  return <Mark size={control.icon.default} color={c.text2} />
}

/**
 * The thread as a whole, by the same rules and in the same order as the desktop's card (`detailsGroups`), since a
 * phone has no side panel for it: how far its plan is, what it changed with its pull request, the artifacts it made, the
 * threads it leads and what it drew on. What is live (its goal, agents, servers) is a chip on the thread's screen
 * instead. A part with nothing to say, or that an older host cannot tell, is left out.
 */
export function ThreadSummaryGroups({
  chat,
  project,
  branch,
  asks,
  threads,
  results,
  place,
  onReview,
  onPullRequests,
  onInstructions,
  onSources,
  onAgents,
  leave,
  agent,
  host,
  origin,
}: {
  chat: Chat
  project?: string
  branch?: string
  /** A project's threads that ask the person (`ProjectAsksGroup`). */
  asks?: ReactNode
  threads: ReactNode
  /** What it made and was given (`WorkContentsGroups`). */
  results: ReactNode
  /** Where it works: a project's folder and repositories (`ProjectPlaceGroups`), a thread's repository and branch. */
  place?: ReactNode
  onReview?: () => void
  /** Opens the thread's list of pull requests. */
  onPullRequests?: (() => void) | undefined
  onInstructions?: (() => void) | undefined
  /** Opens the list of everything the thread drew on. */
  onSources: () => void
  /** Opens the list of its sub-agents. */
  onAgents: () => void
  /** Closes the sheet, then goes on. */
  leave: (go: () => void) => void
  /** What it runs on and what that cost. */
  agent?: ReactNode
  host?: ReactNode
  /** Where it came from and who it reports to. */
  origin?: ReactNode
}) {
  const inProject = isConversation(chat)
  const groups: Partial<Record<SummaryRowName, ReactNode>> = {
    progress: <ProgressGroup chat={chat} />,
    // Its pull request is what came of the changes, so both are one group.
    changes: (
      <ChangesGroup
        chat={chat}
        place={[project, branch].filter(Boolean).join(' · ')}
        onReview={onReview}
        onPullRequests={onPullRequests}
        leave={leave}
      />
    ),
    agents: <AgentsGroup chat={chat} onAll={onAgents} />,
    results,
    instructions:
      chat.instructions && onInstructions ? (
        <InstructionsGroup kind={chat.instructions} onPress={onInstructions} />
      ) : null,
    'needs-you': asks,
    threads,
    sources: <SourcesGroup chat={chat} onAll={onSources} />,
    folder: inProject ? place : null,
    place: inProject ? null : place,
    agent,
    host,
    origin,
  }
  return detailsGroups(inProject)
    .flatMap((group): readonly SummaryRowName[] => group.rows)
    .map((name) => <Fragment key={name}>{groups[name]}</Fragment>)
}

/** A chat's standing instructions, or the instructions this thread started with. */
function InstructionsGroup({ kind, onPress }: { kind: NonNullable<Chat['instructions']>; onPress: () => void }) {
  const say = useSay()
  return (
    <SheetGroup>
      <SheetOption
        key="instructions"
        icon={ListChecks}
        title={kind === 'none' ? say('Add instructions') : say('Project instructions')}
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
function ChangesGroup({
  chat,
  place,
  onReview,
  onPullRequests,
  leave,
}: {
  chat: Chat
  place: string
  onReview?: () => void
  onPullRequests?: (() => void) | undefined
  leave: (go: () => void) => void
}) {
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const changes = useThreadChanges(store.invoke, store.isOnline(chat.computerId), chat)
  // A project works in repositories through its threads: with no code folder of its own there is nothing to name here.
  const shown = changes && (chat.projectId !== STANDALONE || changes.added || changes.removed) ? changes : null
  // Several are a group of their own, which says how they stand.
  const several = chat.pullRequest?.otherCount ? chat.pullRequest : null
  const pr = several ? null : chat.pullRequest
  const group =
    shown || pr ? (
      <FoldingGroup foldKey="info-changes" title={say('Changes')}>
        {shown ? (
          <SheetOption
            key="changes"
            icon={GitBranch}
            title={(chat.projectId !== STANDALONE && place) || say('Changes')}
            onPress={onReview}
            trailing={
              shown.added > 0 || shown.removed > 0 ? (
                <T
                  size={font.caption}
                  style={{ fontVariant: ['tabular-nums'] }}
                  accessibilityLabel={say('{0} lines added, {1} lines removed', {
                    '0': shown.added,
                    '1': shown.removed,
                  })}
                >
                  <T size={font.caption} tone="ok">{`+${shown.added}`}</T>
                  <T size={font.caption} tone="bad">{` −${shown.removed}`}</T>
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
            foot={<PullRequestFoot state={taskPullRequestState(pr)} />}
            onPress={() => leave(() => openPullRequestLink(store, router, chat.computerId, pr.url, say))}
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

/** Its sub-agents, and how many are at work; it opens the list of them all. */
function AgentsGroup({ chat, onAll }: { chat: Chat; onAll: () => void }) {
  const say = useSay()
  const online = useStoreValue((store) => store.isOnline(chat.computerId))
  const agents = everyAgent(chat)
  if (!agents.length) return null
  const running = agents.filter((agent) => online && helperActive(agent)).length
  return (
    <SheetGroup>
      <ViewAll
        key="agents"
        icon={Bot}
        title={say('Agents')}
        total={[running && say('{0} running', { 0: running }), agents.length].filter(Boolean).join(' · ')}
        onPress={onAll}
      />
    </SheetGroup>
  )
}

/** What the thread drew on, as one line of names; it opens the list of them. */
function SourcesGroup({ chat, onAll }: { chat: Chat; onAll: () => void }) {
  const say = useSay()
  const sources = useThreadSources(chat)
  if (!sources?.length) return null
  const names = new Set(sources.map(({ kind, name }) => (kind === 'skill' ? say('Skills') : name)))
  return (
    <SheetGroup>
      <SheetOption key="sources" icon={Plug} title={namesLine([...names])} help={say('Sources')} onPress={onAll} />
    </SheetGroup>
  )
}
