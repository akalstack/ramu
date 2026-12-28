import { useState, type ReactElement } from 'react'
import { View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { matchesWords, searchWords } from '@ramu/shared/listView'
import { contextEntryName } from '@ramu/shared/workspace/repositoryGroups'
import { pullRepository } from '@ramu/shared/chat/workPages'
import {
  narrowing,
  showsListTools,
  WORK_ARTIFACT_VIEW,
  WORK_PULL_VIEW,
  workArtifactChoices,
  workArtifactFilter,
  workPullChoices,
  workPullFilter,
  type ListChoice,
} from '@ramu/shared/chat/workViews'
import { pullRequestChecksChip, taskPullRequestState } from '@ramu/shared/pullRequestState'
import { ROUTINE_VIEW, showsRoutineTools, viewRoutines } from '@ramu/shared/routineList'
import { ROW_HEIGHT, ROW_LINE_GAP } from '@ramu/shared/tokens'
import { useSay } from '../../../i18n'
import { AppWindow, Bot, CalendarClock, GitPullRequest, Layers, Plug, type LucideIcon } from '../../../icons'
import { useKeptState } from '../../../runtime/keptState'
import { openPullRequestLink } from '../../../runtime/openPullRequest'
import { useLatestStore, useStoreFields, useStoreValue } from '../../../runtime/store'
import type { Chat } from '../../../runtime/types'
import { useProjectContext } from '../../../runtime/useProjectContext'
import { everyAgent } from '../../../runtime/threadActivity'
import { useThreadSources } from '../../../runtime/useThreadSources'
import { threadProjectName } from '../../../runtime/threadProjects'
import { useWorkContents, useWorkList, type WorkContents } from '../../../runtime/useWorkContents'
import { font, space } from '../../../theme'
import { ArtifactLines } from '../../../components/ArtifactLines'
import { ContextEntryRow, contextEntryCtx } from '../../../components/ContextEntryRow'
import { HelperRoster } from '../../../components/Helpers'
import { ListTools } from '../../../components/ListTools'
import { LoadingLine } from '../../../components/LoadingLine'
import { LoadMoreRow } from '../../../components/LoadMoreRow'
import { Nothing } from '../../../components/NeedsYouParts'
import { ChecksChip, StateBadge } from '../../../components/PullRequestParts'
import { RoutineRow } from '../../../components/RoutineRow'
import { RoutineTools } from '../../../components/RoutineTools'
import { Header, PageLegendList, PageScrollView, Screen } from '../../../components/Screen'
import { McpStatusSheet } from '../../../components/McpStatusSheet'
import { SheetGroup, SheetOption } from '../../../components/SheetOptions'
import { SOURCE_KINDS } from '../../../components/sourceKinds'
import { Row, T } from '../../../components/ui'

export type WorkKind = 'pulls' | 'artifacts' | 'routines' | 'repositories' | 'sources' | 'agents'
const TITLES: Record<WorkKind, string> = {
  pulls: 'Pull requests',
  artifacts: 'Artifacts',
  routines: 'Routines',
  repositories: 'Context',
  sources: 'Sources',
  agents: 'Agents',
}

/**
 * Everything of one kind that came of a chat and the threads it started, as the desktop's panel tab lists it, or what
 * they worked with: the Context of a project, the sources and the sub-agents of a thread.
 */
export default function ChatWorkScreen() {
  const { id, kind = 'pulls' } = useLocalSearchParams<{ id: string; kind?: WorkKind }>()
  const say = useSay()
  const { chat } = useStoreFields((store) => ({ chat: store.chats.find((chat) => chat.id === id) }))
  return (
    <Screen>
      <Header title={say(TITLES[kind] ?? TITLES.pulls)} subtitle={chat?.title} />
      {kind === 'repositories' ? (
        <ContextList id={id} chat={chat} />
      ) : kind === 'sources' ? (
        <SourceList id={id} chat={chat} />
      ) : kind === 'agents' ? (
        <AgentList chat={chat} />
      ) : (
        <MadeList id={id} chat={chat} kind={kind} />
      )}
    </Screen>
  )
}

/** The lists read from the hosts, a page at a time. */
function MadeList({ id, chat, kind }: { id: string; chat: Chat | undefined; kind: WorkKind }) {
  const contents = useWorkContents(chat)
  const List = kind === 'routines' ? RoutineList : kind === 'artifacts' ? ArtifactList : PullList
  return <List id={id} contents={contents} />
}

/** A project's whole Context; each entry opens in Files. */
function ContextList({ id, chat }: { id: string; chat: Chat | undefined }) {
  const say = useSay()
  const router = useRouter()
  const viewOnly = useStoreValue(
    (store) => store.computers.find((computer) => computer.id === chat?.computerId)?.access === 'viewer',
  )
  const { entries, add, adding } = useProjectContext(chat, viewOnly)
  return (
    <NameList
      viewKey={`work-repositories:${id}`}
      entries={entries}
      nameOf={contextEntryName}
      draw={(entry) => (
        <ContextEntryRow
          entry={entry}
          add={add}
          adding={adding}
          onPress={
            viewOnly || !chat
              ? undefined
              : () =>
                  router.push({
                    pathname: '/explorer',
                    params: { computer: chat.computerId, ctx: contextEntryCtx(entry) },
                  })
          }
        />
      )}
      keyOf={contextEntryCtx}
      search={say('Search context')}
      icon={Layers}
      none={say('No repositories or folders yet')}
    />
  )
}

/** A thread's sub-agents, as its agents pill lists them. */
function AgentList({ chat }: { chat: Chat | undefined }) {
  const say = useSay()
  const agents = chat ? everyAgent(chat) : []
  return (
    <PageScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: space.m }}>
      {chat && agents.length ? (
        <HelperRoster agents={agents} chat={chat} />
      ) : (
        <Nothing icon={Bot} title={say('No agents yet')} detail="" />
      )}
    </PageScrollView>
  )
}

/** The connectors and skills a thread drew on. */
function SourceList({ id, chat }: { id: string; chat: Chat | undefined }) {
  const say = useSay()
  const sources = useThreadSources(chat)
  return (
    <NameList
      viewKey={`work-sources:${id}`}
      entries={sources}
      nameOf={({ kind, name }) => `${name} ${say(SOURCE_KINDS[kind].label)}`}
      draw={({ kind, name }) => (
        <SheetOption icon={SOURCE_KINDS[kind].icon} title={name} help={say(SOURCE_KINDS[kind].label)} />
      )}
      keyOf={({ kind, name }) => `${kind}:${name}`}
      search={say('Search sources')}
      icon={Plug}
      none={say('No sources yet')}
      lead={chat?.sessionId ? <Connections chat={chat} sessionId={chat.sessionId} /> : undefined}
    />
  )
}

/** The thread's MCP servers as they stand now, with sign in and Reconnect, above what it used so far. */
function Connections({ chat, sessionId }: { chat: Chat; sessionId: string }) {
  const say = useSay()
  const [open, setOpen] = useState(false)
  const viewOnly = useStoreValue(
    (store) => store.computers.find(({ id }) => id === chat.computerId)?.access === 'viewer',
  )
  return (
    <>
      <SheetGroup>
        <SheetOption
          icon={Plug}
          title={say('MCP servers')}
          help={say('Status, sign in and reconnect')}
          onPress={() => setOpen(true)}
        />
      </SheetGroup>
      <McpStatusSheet
        open={open}
        onClose={() => setOpen(false)}
        computerId={chat.computerId}
        sessionId={sessionId}
        readOnly={viewOnly}
      />
    </>
  )
}

const NAME_VIEW = { query: '' }

/** A list this phone holds whole, so only its search narrows it. */
function NameList<T>({
  viewKey,
  entries,
  nameOf,
  draw,
  keyOf,
  search,
  icon,
  none,
  lead,
}: {
  viewKey: string
  /** Null while it is being read. */
  entries: T[] | null
  nameOf: (entry: T) => string
  draw: (entry: T) => ReactElement
  keyOf: (entry: T) => string
  search: string
  icon: LucideIcon
  none: string
  /** Stands above the list, whatever is in it. */
  lead?: ReactElement
}) {
  const say = useSay()
  const [view, setView] = useKeptState(viewKey, NAME_VIEW)
  const words = searchWords(view.query)
  return (
    <WorkRows
      lead={lead}
      rows={(entries ?? []).filter((entry) => matchesWords(nameOf(entry), words))}
      keyOf={keyOf}
      draw={draw}
      list={{
        total: entries?.length ?? 0,
        more: false,
        loading: false,
        waiting: !entries,
        error: null,
        next: () => undefined,
      }}
      view={view}
      empty={NAME_VIEW}
      onChange={setView}
      search={search}
      filters={[]}
      more=""
      icon={icon}
      none={none}
      noMatch={say('No matches')}
    />
  )
}

interface ListProps {
  /** The chat's id on this phone. */
  id: string
  contents: WorkContents
}

function PullList({ id, contents }: ListProps) {
  const say = useSay()
  const latest = useLatestStore()
  const router = useRouter()
  const [view, setView] = useKeptState(`work-pulls:${id}`, WORK_PULL_VIEW)
  const list = useWorkList(contents.pullRequests, workPullFilter(view))
  return (
    <WorkRows
      rows={list.rows}
      keyOf={({ pullRequest }) => pullRequest.url}
      draw={({ host, pullRequest, threadId, threadTitle }) => (
        <Row
          accessibilityLabel={`#${pullRequest.number} ${pullRequest.title}`}
          onPress={() => openPullRequestLink(latest(), router, host, pullRequest.url, say)}
          style={{ minHeight: ROW_HEIGHT.phone }}
        >
          <View style={{ flex: 1, minWidth: 0, gap: ROW_LINE_GAP }}>
            <T weight="500" numberOfLines={1}>
              {pullRequest.title}
            </T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
              <T size={font.control} tone="text2" numberOfLines={1} style={{ flex: 1 }}>
                {[
                  `${pullRepository(pullRequest.url)} #${pullRequest.number}`.trim(),
                  `${host}:${threadId}` === id ? null : threadTitle,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </T>
              {/* Checks that failed or still run are what the state already says. */}
              {pullRequestChecksChip(pullRequest)?.state === 'success' ? <ChecksChip pr={pullRequest} /> : null}
              <StateBadge state={taskPullRequestState(pullRequest)} />
            </View>
          </View>
        </Row>
      )}
      list={list}
      view={view}
      empty={WORK_PULL_VIEW}
      onChange={setView}
      search={say('Search pull requests')}
      filters={workPullChoices(list.values, view, say)}
      more={say('Load more pull requests')}
      icon={GitPullRequest}
      none={say('No pull requests yet')}
      noMatch={say('No pull requests match these filters')}
    />
  )
}

function ArtifactList({ id, contents }: ListProps) {
  const say = useSay()
  const router = useRouter()
  const [view, setView] = useKeptState(`work-artifacts:${id}`, WORK_ARTIFACT_VIEW)
  const list = useWorkList(contents.artifacts, workArtifactFilter(view))
  return (
    <WorkRows
      rows={list.rows}
      keyOf={(artifact) => artifact.id}
      draw={(artifact) => (
        <Row
          accessibilityLabel={artifact.title}
          onPress={() =>
            router.push({
              pathname: '/artifact/[computer]/[id]',
              params: { computer: artifact.host, id: artifact.id },
            })
          }
        >
          <ArtifactLines page={artifact} />
        </Row>
      )}
      list={list}
      view={view}
      empty={WORK_ARTIFACT_VIEW}
      onChange={setView}
      search={say('Search artifacts')}
      filters={workArtifactChoices(list.values, view, say)}
      more={say('Load more artifacts')}
      icon={AppWindow}
      none={say('No artifacts yet')}
      noMatch={say('No artifacts match these filters')}
    />
  )
}

function RoutineList({ id, contents: { routines } }: ListProps) {
  const say = useSay()
  const { projects } = useStoreFields((store) => ({ projects: store.projects }))
  const [view, setView] = useKeptState(`work-routines:${id}`, ROUTINE_VIEW)
  const computerId = id.slice(0, Math.max(0, id.indexOf(':')))
  const entries = routines.routines.map((routine) => ({
    host: computerId,
    routine,
    lastRun: routines.runs.find((run) => run.routineId === routine.id),
    project: threadProjectName({ computerId, projectId: routine.projectId }, projects) ?? null,
  }))
  return (
    <PageLegendList
      fullWidth
      data={viewRoutines(entries, view)}
      keyExtractor={({ routine }) => routine.id}
      renderItem={({ item }) => <RoutineRow computerId={computerId} routine={item.routine} lastRun={item.lastRun} />}
      estimatedItemSize={60}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ paddingBottom: space.xl * 2 }}
      ListHeaderComponent={
        showsRoutineTools(entries.length, view) ? (
          <Tools>
            <RoutineTools entries={entries} view={view} onChange={setView} />
          </Tools>
        ) : undefined
      }
      ListEmptyComponent={
        entries.length ? (
          <Nothing icon={CalendarClock} title={say('No routines match')} detail={say('Try other words or filters.')} />
        ) : (
          <Nothing icon={CalendarClock} title={say('No routines here yet')} detail="" />
        )
      }
    />
  )
}

const Tools = ({ children }: { children: ReactElement }) => <View style={{ paddingBottom: space.m }}>{children}</View>

/** One list with its search and filters above it and its next page below, on a page of its own. */
function WorkRows<T, V extends Record<string, string>>({
  rows,
  keyOf,
  draw,
  list,
  view,
  empty,
  onChange,
  search,
  filters,
  more,
  icon,
  none,
  noMatch,
  lead,
}: {
  lead?: ReactElement
  rows: T[]
  keyOf: (row: T) => string
  draw: (row: T) => ReactElement
  list: {
    total: number
    more: boolean
    loading: boolean
    waiting: boolean
    error: string | null
    next: () => void
  }
  view: V
  /** The view that shows everything. */
  empty: V
  onChange: (view: V) => void
  search: string
  filters: readonly ListChoice[]
  more: string
  icon: LucideIcon
  none: string
  noMatch: string
}) {
  const say = useSay()
  const narrowed = narrowing(view)
  return (
    <PageLegendList
      fullWidth
      data={rows}
      keyExtractor={keyOf}
      renderItem={({ item }) => draw(item)}
      estimatedItemSize={60}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ paddingBottom: space.xl * 2 }}
      ListHeaderComponent={
        <>
          {lead}
          {showsListTools(list.total, view) ? (
            <Tools>
              <ListTools
                label={search}
                query={view.query!}
                filters={filters}
                onChange={(key, value) => onChange({ ...view, [key]: value })}
                narrowed={narrowed}
                onClear={() => onChange(empty)}
              />
            </Tools>
          ) : null}
        </>
      }
      ListEmptyComponent={
        list.error ? undefined : list.waiting ? (
          <LoadingLine />
        ) : (
          <Nothing
            icon={icon}
            title={narrowed && list.total ? noMatch : none}
            detail={narrowed && list.total ? say('Try other words or filters.') : ''}
          />
        )
      }
      ListFooterComponent={
        <LoadMoreRow
          label={list.more ? more : say('Try again')}
          more={list.more || !!list.error}
          loading={list.loading}
          error={list.error}
          onLoadMore={list.next}
        />
      }
    />
  )
}
