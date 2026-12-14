import { useLoadState } from '../runtime/useLoadState'
import { LoadingLine } from './LoadingLine'
import { useMemo, useState } from 'react'
import { Linking, RefreshControl, View } from 'react-native'
import { useRouter } from 'expo-router'
import { CircleDot, ExternalLink, MessageSquare, SquarePen } from '../icons'
import { issuesByOwner, mergedIssueRows, type IssueRow, type IssueState } from '@ramu/shared/issues'
import { forgeBrand } from '@ramu/shared/brands'
import { shortHostName } from '@ramu/shared/hostLabel'
import { font, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { useHostIssues } from '../runtime/issues'
import { useIdentityView } from '../runtime/identities'
import { translate } from '@ramu/shared/i18n'
import { ago, useSay } from '../i18n'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from './Screen'
import { Nothing } from './NeedsYouParts'
import { useTabActions } from './Overlays'
import { Chip, GroupLabel, Row, Sheet, T } from './ui'
import { BrandIcon } from './Logos'
import { SheetGroup, SheetOption } from './SheetOptions'
import { LoadMoreRow } from './LoadMoreRow'
import { ROW_HEIGHT, ROW_LINE_GAP } from '@ramu/shared/tokens'
import { afterDismissals } from '../runtime/presentation'

const ALL = ''
const rawId = (id: string) => id.slice(id.indexOf(':') + 1)

/**
 * The Issues tab: issues from every connected tracker on the paired hosts in one list, grouped as pull requests are
 * (assigned to you, then mentioning you or in your projects), each with its tracker's mark and New thread on each.
 */
export function WorkIssues() {
  const { c } = useTheme()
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
  // Whether a host has a tracker connected; until one does, the page says how to connect one.
  const { lists, loaded, available, reload, more, loadingMore, capped, loadMore } = useHostIssues(state)
  const load = useLoadState({ hasData: lists.length > 0, loading: !loaded })
  const actions = useTabActions()
  const multi = store.computers.length > 1
  const rows = mergedIssueRows(lists)
  const trackers = [...new Map(lists.flatMap(({ list }) => list.trackers.map((entry) => [entry.id, entry]))).values()]
  const projects = [...new Set(rows.flatMap((row) => (row.projectName ? [row.projectName] : [])))].sort()
  const hostIds = store.computers.map((pc) => pc.id).join('\n')
  const identities = useIdentityView(useMemo(() => (hostIds ? hostIds.split('\n') : []), [hostIds]))
  const shown = rows.filter(
    (row) =>
      (tracker === ALL || row.issue.tracker === tracker) &&
      (project === ALL || row.projectName === project) &&
      identities.shows(row.host, row.projectId),
  )
  // A host out of reach shows the issues this phone last read of it, and says so.
  const offline = lists.flatMap(({ host, stale }) =>
    stale
      ? [
          {
            key: `offline:${host}`,
            text: `${multi ? say('{0} is offline', { 0: shortHostName(store.computers.find((pc) => pc.id === host)?.name ?? '') }) : say('Host is offline')}. ${say('Showing the issues this phone last read. They update when it is back.')}`,
          },
        ]
      : [],
  )
  const errors = [
    ...offline,
    ...lists.flatMap(({ host, list, stale }) =>
      stale
        ? []
        : list.errors.map((error) => ({
            key: `${host}:${error.tracker}:${error.message}`,
            text: `${trackers.find((entry) => entry.id === error.tracker)?.name ?? error.tracker}: ${error.message}`,
          })),
    ),
  ]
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
          <RefreshControl
            refreshing={refreshing}
            tintColor={c.text2}
            onRefresh={() => {
              setRefreshing(true)
              void reload().finally(() => setRefreshing(false))
            }}
          />
        }
      >
        <LargeTitle>{say('Issues')}</LargeTitle>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: space.s,
            paddingHorizontal: space.l,
            paddingTop: space.m,
            paddingBottom: space.xs,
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
              label={project === ALL ? say('All projects') : project}
              accessibilityLabel={say('Project')}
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
        </View>
        {errors.map((error) => (
          <T
            key={error.key}
            tone="text2"
            size={font.control}
            style={{ paddingHorizontal: space.l, paddingTop: space.m }}
          >
            {error.text}
          </T>
        ))}
        <View style={{ paddingTop: space.xs }}>
          {issuesByOwner(shown).map((group) => (
            <View key={group.group}>
              <GroupLabel count={group.rows.length}>{say(ISSUE_GROUP_LABEL[group.group])}</GroupLabel>
              {group.rows.map((row) => (
                <View key={row.issue.url}>
                  <Row
                    accessibilityLabel={`${row.issue.key}: ${row.issue.title}`}
                    onPress={() => setMenu(row)}
                    style={{ minHeight: ROW_HEIGHT.phone }}
                  >
                    <View style={{ flex: 1, minWidth: 0, gap: ROW_LINE_GAP }}>
                      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
                        <T weight="500" numberOfLines={1} style={{ flex: 1 }}>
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
                            row.issue.status,
                            row.projectName,
                            multi ? shortHostName(store.computers.find((pc) => pc.id === row.host)?.name ?? '') : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </T>
                      </View>
                    </View>
                  </Row>
                </View>
              ))}
            </View>
          ))}
        </View>
        {load.state === 'first-load' ? (
          <LoadingLine />
        ) : !lists.length ? (
          // No host gave a list: none is in reach, or the ones that are run a Ramu too old to list issues.
          store.computers.some((pc) => pc.status === 'online') ? (
            <Nothing
              icon={CircleDot}
              title={say('Issues need a newer Ramu')}
              detail={say('Update Ramu on the host to list its issues here.')}
            />
          ) : (
            <Nothing
              icon={CircleDot}
              title={say('Host is offline')}
              detail={say('Issues are listed here once a host is back.')}
            />
          )
        ) : !available ? (
          <Nothing
            icon={CircleDot}
            title={say('No issue tracker connected')}
            detail={say(
              'Connect GitHub, GitLab, Jira or Linear on the computer running Ramu, and your issues are listed here.',
            )}
          />
        ) : !shown.length ? (
          <Nothing
            icon={CircleDot}
            title={
              state === 'open' ? say('No open issues') : state === 'closed' ? say('No closed issues') : say('No issues')
            }
            detail={say('Issues assigned to you, mentioning you or in your projects are listed here.')}
          />
        ) : null}
        {lists.length && available ? (
          <LoadMoreRow
            label={say('Load more issues')}
            more={more}
            loading={loadingMore}
            error={null}
            notes={capped.map((name) => say('Showing only the first issues from {0}', { 0: name }))}
            onLoadMore={() => void loadMore()}
          />
        ) : null}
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
        {menu?.issue.excerpt ? (
          // The start of its description, as the desktop's issue pane opens with, so the sheet says what it is about.
          <T
            size={font.control}
            numberOfLines={6}
            style={{ paddingHorizontal: space.l, paddingBottom: space.s, lineHeight: font.control * 1.45 }}
          >
            {menu.issue.excerpt}
          </T>
        ) : null}
        {menu ? (
          <SheetGroup>
            <SheetOption
              icon={SquarePen}
              title={say('New thread')}
              help={menu.projectId ? undefined : say('Choose its project next')}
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
                  title={entry || say('All projects')}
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

/** English copy keys for the two groups, translated where they are drawn. */
const ISSUE_GROUP_LABEL = { yours: 'Assigned to you', others: 'Mentioning you or in your projects' } as const

/** The tracker's own mark before an issue's key: GitHub, GitLab, Jira or Linear; another connector's is a plain issue dot. */
function TrackerMark({ tracker }: { tracker: string }) {
  const { c } = useTheme()
  if (tracker === 'github' || tracker === 'gitlab') return <BrandIcon brand={forgeBrand(tracker)} size={12} />
  if (tracker === 'jira' || tracker === 'linear')
    return <BrandIcon brand={tracker === 'jira' ? 'atlassian' : 'linear'} size={12} />
  return <CircleDot size={12} color={c.text3} />
}
