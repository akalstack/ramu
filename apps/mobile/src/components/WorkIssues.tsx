import { useLoadState } from '../runtime/useLoadState'
import { LoadingLine } from './LoadingLine'
import { useMemo, useState } from 'react'
import { Linking, View } from 'react-native'
import { useRouter } from 'expo-router'
import { CircleDot, ExternalLink, MessageSquare, SquarePen, X } from '../icons'
import {
  issueSearchUnsupported,
  issueProjectWord,
  issuesByOwner,
  issueStatusWord,
  mergedIssueRows,
  searchedIssueRows,
  type IssueRow,
  type IssueState,
} from '@ramu/shared/issues'
import { forgeBrand } from '@ramu/shared/brands'
import { shortHostName } from '@ramu/shared/hostLabel'
import { font, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { useHostIssues, useIssueSearch } from '../runtime/issues'
import { useIdentityView } from '../runtime/identities'
import { translate } from '@ramu/shared/i18n'
import { ago, useSay } from '../i18n'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from './Screen'
import { Nothing } from './NeedsYouParts'
import { useTabActions } from './Overlays'
import { Chip, GroupLabel, Row, Sheet, T } from './ui'
import { BrandIcon } from './Logos'
import { SheetGroup, SheetOption } from './SheetOptions'
import { IssueText } from './IssueText'
import { LoadMoreRow } from './LoadMoreRow'
import { StillReading } from './StillReading'
import { ROW_HEIGHT, ROW_LINE_GAP } from '@ramu/shared/tokens'
import { PullRefresh } from './PullRefresh'
import { ListSearch } from './ListSearch'
import { OfflineHostsLine, OfflineMark, useOfflineEmpty } from './OfflineHosts'
import { useAwayHosts } from '../runtime/awayHosts'
import { Spinner } from './Spinner'
import { afterDismissals } from '../runtime/presentation'

const ALL = ''
const rawId = (id: string) => id.slice(id.indexOf(':') + 1)

/**
 * The Issues tab: issues from every connected tracker on the paired hosts in one list, grouped as pull requests are
 * (assigned to you, in your repositories, then elsewhere), each with its tracker's mark and New thread on each.
 */
export function WorkIssues() {
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const edge = useScrolledUnderBar(40)
  const [state, setState] = useState<IssueState | 'all'>('open')
  const [tracker, setTracker] = useState(ALL)
  const [project, setProject] = useState(ALL)
  const [picking, setPicking] = useState<'state' | 'tracker' | 'project' | null>(null)
  const [menu, setMenu] = useState<IssueRow | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [search, setSearch] = useState('')
  // Whether a host has a tracker connected; until one does, the page says how to connect one.
  const { lists, loaded, available, reload, more, loadingMore, capped, reading, loadMore } = useHostIssues(state)
  // Trackers still being read may have the first issues, so nothing says there are none yet.
  const waiting = reading.length > 0 && !lists.some(({ list }) => list.issues.length)
  const load = useLoadState({ hasData: lists.length > 0 && !waiting, loading: !loaded || waiting })
  const actions = useTabActions()
  const multi = store.computers.length > 1
  const remote = useIssueSearch(search, state)
  const searching = !!search.trim()
  const loadedRows = mergedIssueRows(lists)
  const rows = searching ? searchedIssueRows(loadedRows, mergedIssueRows(remote.answered), search) : loadedRows
  const everyList = [...lists.map((entry) => entry.list), ...remote.answered.map((entry) => entry.list)]
  const trackers = [...new Map(everyList.flatMap((list) => list.trackers.map((entry) => [entry.id, entry]))).values()]
  // From every row, searched out or not, so the chosen project's chip stays while nothing matches.
  const projects = [
    ...new Set([...loadedRows, ...rows].flatMap((row) => (row.projectName ? [row.projectName] : []))),
  ].sort()
  const hostIds = store.computers.map((pc) => pc.id).join('\n')
  const identities = useIdentityView(useMemo(() => (hostIds ? hostIds.split('\n') : []), [hostIds]))
  const shown = rows.filter(
    (row) =>
      (tracker === ALL || row.issue.tracker === tracker) &&
      (project === ALL || row.projectName === project) &&
      identities.shows(row.host, row.projectId),
  )
  const hostName = (id: string) => shortHostName(store.computers.find((pc) => pc.id === id)?.name ?? '')
  const loadedOnly = say('Showing matches in the issues already loaded.')
  const away = useAwayHosts(store.computers)
  const offline = {
    hosts: store.computers,
    away,
    saved: (id: string) => {
      const kept = lists.find((entry) => entry.host === id)
      return kept ? { at: kept.at } : null
    },
  }
  const offlineEmpty = useOfflineEmpty(offline, CircleDot)
  // A host that could not search (too old, or failing) is searched only in what this phone already has of it.
  const unsearched = searching
    ? remote.failed.map(({ host, error }) => {
        const values = { 0: hostName(host) }
        const why = issueSearchUnsupported(error)
          ? say('Update Ramu on {0} to search all its issues.', values)
          : `${say('Could not search {0}.', values)} ${error instanceof Error ? error.message : String(error)}`
        return { key: `search:${host}`, text: `${why} ${loadedOnly}` }
      })
    : []
  const failures = [
    ...lists.flatMap(({ host, list, stale }) => (stale ? [] : [{ host, list }])),
    ...remote.answered,
  ].flatMap(({ host, list }) =>
    list.errors.map((error) => ({
      key: `${host}:${error.tracker}:${error.message}`,
      text: `${trackers.find((entry) => entry.id === error.tracker)?.name ?? error.tracker}: ${error.message}`,
    })),
  )
  const errors = [...unsearched, ...new Map(failures.map((error) => [error.key, error])).values()]
  const cappedMatches = [...new Set(remote.answered.flatMap(({ list }) => list.capped ?? []))]
  const stateLabel = { open: say('Open issues'), closed: say('Closed issues'), all: say('All issues') }
  const later = (run: () => void) => {
    setMenu(null)
    // iOS presents what comes next only once this sheet has gone.
    afterDismissals(run)
  }
  /** The project a thread from this issue opens in: the one it matched, or any project on its host. */
  // An issue outside every project opens New thread without one, whose own project list (searchable, however many
  // there are) picks it, instead of a row here for each project.
  const newThread = (row: IssueRow, projectId?: string) =>
    later(() =>
      router.push({
        pathname: '/new',
        params: {
          computer: row.host,
          ...(projectId
            ? {
                project:
                  store.projects.find((entry) => entry.computerId === row.host && rawId(entry.id) === projectId)?.id ??
                  projectId,
              }
            : {}),
          issue: row.issue.id,
        },
      }),
    )

  return (
    <Screen>
      <Header back={false} large scrollEdge collapsed={edge.scrolled} title={say('Issues')} right={actions} />
      <PageScrollView
        ref={edge.ref}
        fullWidth
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: space.xl * 2 }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
        refreshControl={
          <PullRefresh
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true)
              void Promise.all([reload(), remote.reload()]).finally(() => setRefreshing(false))
            }}
          />
        }
      >
        <LargeTitle>{say('Issues')}</LargeTitle>
        {available || searching ? (
          <ListSearch
            value={search}
            onChangeText={setSearch}
            label={say('Search issues')}
            trailing={remote.searching ? <Spinner accessibilityLabel={say('Searching…')} /> : null}
          />
        ) : null}
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: space.s,
            paddingHorizontal: space.l,
            paddingTop: space.m,
            paddingBottom: space.m,
          }}
        >
          <Chip
            label={stateLabel[state]}
            accessibilityLabel={say('State')}
            chevron
            onPress={() => setPicking('state')}
          />
          {trackers.length > 1 ? (
            <Chip
              label={tracker === ALL ? say('All trackers') : (trackers.find((e) => e.id === tracker)?.name ?? '')}
              accessibilityLabel={say('Tracker')}
              chevron
              onPress={() => setPicking('tracker')}
            />
          ) : null}
          {projects.length ? (
            <Chip
              label={project === ALL ? say('All repositories') : project}
              accessibilityLabel={say('Repository')}
              chevron
              onPress={() => setPicking('project')}
            />
          ) : null}
          {identities.choices?.map((identity) => (
            <Chip
              key={identity.id}
              label={translate(store.language, 'Only {name}', { name: identity.name })}
              selected={identities.only === identity.id}
              onPress={() => identities.toggle(identity.id)}
            />
          ))}
          {tracker !== ALL || project !== ALL || identities.only ? (
            <Chip
              icon={X}
              label={say('Clear filters')}
              onPress={() => {
                setSearch('')
                setTracker(ALL)
                setProject(ALL)
                if (identities.only) identities.toggle(identities.only)
              }}
            />
          ) : null}
        </View>
        {errors.map((error) => (
          <T
            key={error.key}
            tone="text2"
            size={font.control}
            style={{ paddingHorizontal: space.l, paddingBottom: space.m }}
          >
            {error.text}
          </T>
        ))}
        <OfflineHostsLine
          {...offline}
          note={searching ? say('Search finds only the issues already loaded from it.') : undefined}
        />
        <View>
          {issuesByOwner(shown).map((group, index) => (
            <View key={group.group}>
              <GroupLabel count={group.rows.length} first={!index}>
                {say(ISSUE_GROUP_LABEL[group.group])}
              </GroupLabel>
              {group.rows.map((row) => (
                <View key={row.issue.url}>
                  <Row
                    accessibilityLabel={`${row.issue.key}: ${row.issue.title}${away.has(row.host) ? `, ${say('Offline')}` : ''}`}
                    onPress={() => setMenu(row)}
                    style={{ minHeight: ROW_HEIGHT.phone }}
                  >
                    <View style={{ flex: 1, minWidth: 0, gap: ROW_LINE_GAP }}>
                      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
                        <T
                          weight="500"
                          tone={away.has(row.host) ? 'text2' : 'text'}
                          numberOfLines={1}
                          style={{ flex: 1 }}
                        >
                          {row.issue.title}
                        </T>
                        <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
                          {row.issue.updatedAt ? ago(row.issue.updatedAt) : ''}
                        </T>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                        <TrackerMark tracker={row.issue.tracker} />
                        <T size={font.control} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
                          {/* Who it is for, its pull requests and threads are in its sheet; the row says what and where. */}
                          {[
                            row.issue.key,
                            issueStatusWord(row.issue),
                            issueProjectWord(row.issue.key, row.projectName),
                            multi ? shortHostName(store.computers.find((pc) => pc.id === row.host)?.name ?? '') : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </T>
                        {away.has(row.host) ? <OfflineMark /> : null}
                      </View>
                    </View>
                  </Row>
                </View>
              ))}
            </View>
          ))}
        </View>
        {remote.searching && !shown.length ? (
          <T size={font.control} tone="text2" style={{ paddingHorizontal: space.l, paddingTop: space.m }}>
            {say('Searching…')}
          </T>
        ) : null}
        {load.state === 'first-load' ? (
          remote.searching ? null : (
            <LoadingLine />
          )
        ) : offlineEmpty ? (
          offlineEmpty
        ) : !lists.length ? (
          // A host in reach gave no list: it runs a Ramu too old to list issues. One still connecting may give one.
          store.computers.some((pc) => pc.status === 'online') ? (
            <Nothing
              icon={CircleDot}
              title={say('Issues need a newer Ramu')}
              detail={say('Update Ramu on the host to list its issues here.')}
            />
          ) : (
            <LoadingLine />
          )
        ) : !available ? (
          <Nothing
            icon={CircleDot}
            title={say('No issue tracker connected')}
            detail={say(
              'Connect GitHub, GitLab, Jira or Linear on the computer running Ramu, and your issues are listed here.',
            )}
          />
        ) : !shown.length && searching ? (
          remote.searching ? null : (
            <Nothing
              icon={CircleDot}
              title={say('No issues match “{0}”', { 0: search.trim() })}
              detail={say('Try other words, or another state.')}
            />
          )
        ) : !shown.length ? (
          <Nothing
            icon={CircleDot}
            title={
              state === 'open' ? say('No open issues') : state === 'closed' ? say('No closed issues') : say('No issues')
            }
            detail={say('Issues assigned to you, mentioning you or in your repositories are listed here.')}
          />
        ) : null}
        {searching ? (
          cappedMatches.map((name) => (
            <T key={name} size={font.control} tone="text2" style={{ paddingHorizontal: space.l, paddingTop: space.m }}>
              {say('Showing only the first matches from {0}', { 0: name })}
            </T>
          ))
        ) : lists.length && available ? (
          <LoadMoreRow
            label={say('Load more issues')}
            more={more}
            loading={loadingMore}
            error={null}
            notes={capped.map((name) => say('Showing only the first issues from {0}', { 0: name }))}
            onLoadMore={() => void loadMore()}
          />
        ) : null}
        <StillReading names={reading} />
        {loaded && available && !trackers.some((entry) => entry.kind === 'jira' || entry.kind === 'linear') ? (
          // Jira and Linear keys are kept only on the host, so signing in to them happens on its computer.
          <T size={font.control} tone="text2" style={{ paddingHorizontal: space.l, paddingTop: space.m }}>
            {say(
              'To list Jira or Linear issues here, sign in to them in Customize → Connectors on the computer running Ramu.',
            )}
          </T>
        ) : null}
      </PageScrollView>
      <Sheet open={!!menu} onClose={() => setMenu(null)} title={menu?.issue.title}>
        {menu && (menu.issue.assignedToMe || menu.issue.pullRequests.length) ? (
          <T size={font.control} tone="text2" style={{ paddingHorizontal: space.l, paddingBottom: space.s }}>
            {[menu.issue.assignedToMe ? say('Yours') : null, ...menu.issue.pullRequests.map((pr) => `#${pr.number}`)]
              .filter(Boolean)
              .join(' · ')}
          </T>
        ) : null}
        {menu ? (
          <SheetGroup>
            <SheetOption
              icon={SquarePen}
              title={say('New thread')}
              help={menu.projectId ? undefined : say('Choose its repository next')}
              onPress={() => newThread(menu, menu.projectId ?? undefined)}
            />
            {menu.issue.threads.map((thread) => (
              <SheetOption
                key={thread.taskId}
                icon={MessageSquare}
                title={say('Open thread')}
                help={thread.title}
                onPress={() =>
                  later(() =>
                    router.push({
                      pathname: '/chat/[id]',
                      params: { id: store.resolveChat(menu.host, thread.taskId) },
                    }),
                  )
                }
              />
            ))}
            <SheetOption
              icon={ExternalLink}
              title={say('Open {0} in the browser', { 0: menu.issue.key })}
              onPress={() => later(() => void Linking.openURL(menu.issue.url).catch(() => {}))}
            />
          </SheetGroup>
        ) : null}
        {menu ? <IssueText key={menu.issue.url} row={menu} online={!away.has(menu.host)} /> : null}
      </Sheet>
      <Sheet open={picking !== null} onClose={() => setPicking(null)} title={say('Issues')}>
        <SheetGroup>
          {picking === 'state'
            ? (['open', 'closed', 'all'] as const).map((entry) => (
                <SheetOption
                  key={entry}
                  title={stateLabel[entry]}
                  selected={state === entry}
                  onPress={() => {
                    setState(entry)
                    setPicking(null)
                  }}
                />
              ))
            : null}
          {picking === 'tracker'
            ? [{ id: ALL, name: say('All trackers') }, ...trackers].map((entry) => (
                <SheetOption
                  key={entry.id}
                  title={entry.name}
                  selected={tracker === entry.id}
                  onPress={() => {
                    setTracker(entry.id)
                    setPicking(null)
                  }}
                />
              ))
            : null}
          {picking === 'project'
            ? [ALL, ...projects].map((entry) => (
                <SheetOption
                  key={entry || 'all'}
                  title={entry || say('All repositories')}
                  selected={project === entry}
                  onPress={() => {
                    setProject(entry)
                    setPicking(null)
                  }}
                />
              ))
            : null}
        </SheetGroup>
      </Sheet>
    </Screen>
  )
}

/** English copy keys for the groups, translated where they are drawn. */
const ISSUE_GROUP_LABEL = {
  yours: 'Assigned to you',
  repositories: 'In your repositories',
  elsewhere: 'Elsewhere, involving you',
} as const

/** The tracker's own mark before an issue's key: GitHub, GitLab, Jira or Linear; another connector's is a plain issue dot. */
function TrackerMark({ tracker }: { tracker: string }) {
  const { c } = useTheme()
  if (tracker === 'github' || tracker === 'gitlab') return <BrandIcon brand={forgeBrand(tracker)} size={12} />
  if (tracker === 'jira' || tracker === 'linear')
    return <BrandIcon brand={tracker === 'jira' ? 'atlassian' : 'linear'} size={12} />
  return <CircleDot size={12} color={c.text3} />
}
