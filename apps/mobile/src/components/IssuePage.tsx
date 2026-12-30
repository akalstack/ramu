import { useMemo, useState, type ReactNode } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { shortHostName } from '@ramu/shared/hostLabel'
import { issueProjectWord, type IssueDetail, type IssuePerson, type IssueRow } from '@ramu/shared/issues'
import { pullRequestLinkBadge } from '@ramu/shared/pullRequestState'
import { ROW_HEIGHT, ROW_LINE_GAP } from '@ramu/shared/tokens'
import { CircleCheck, CircleDot, Copy, ExternalLink, Monitor, Share, type LucideIcon } from '../icons'
import { ago, useSay } from '../i18n'
import { copyText, openLink, shareContent } from '../runtime/feedback'
import { useIssueDetail } from '../runtime/issueDetail'
import { useIssueRow } from '../runtime/issues'
import { openLinkMenu, openWebLink, PULL_REQUEST_LINKS_DRAFT, tapPullRequest } from '../runtime/linkMenu'
import { openIssueLink } from '../runtime/openIssue'
import { openPullRequestLink } from '../runtime/openPullRequest'
import { afterDismissals } from '../runtime/presentation'
import { useLatestStore, useStore } from '../runtime/store'
import { font, space, TEXT_SCALE, useTheme } from '../theme'
import { ChatRow } from './ChatRow'
import { CommentAvatar } from './CommentAvatar'
import { useIssueActions } from './IssueStartOptions'
import { LoadingLine } from './LoadingLine'
import { ReferenceContext, type ReferenceActions } from './Markdown'
import { PullRefresh } from './PullRefresh'
import { PullRequestMarkdown } from './PullRequestMarkdown'
import { ACTION_BAR_SPACE, PullRequestActionBar, PullRequestNote } from './PullRequestOverview'
import { StateBadge } from './PullRequestParts'
import { Choice } from './PullRequestPickers'
import { Header, HeaderMenu, PageScrollView, Screen, type HeaderMenuAction } from './Screen'
import { SheetGroup, SheetOption } from './SheetOptions'
import { TrackerMark, trackerName } from './TrackerMark'
import { Button, Card, Chip, Pill, Row, Sheet, T } from './ui'
import { useHostConnecting } from './HostUnreachable'

/**
 * An issue on its own page, built from the pull request page's parts: what it is and where it stands, the work on it,
 * then its text and comments. It draws at once from what the phone has and fills in as the tracker answers.
 */
export function IssuePage({ url }: { url: string }) {
  const say = useSay()
  const { row, state, error, look } = useIssueRow(url)
  if (row) return <IssueView key={`${row.host}:${row.issue.id}`} row={row} refresh={look} />
  if (state === 'loading' || state === 'shown')
    return (
      <Screen bg="canvas">
        <Header title={say('Issue')} />
        <LoadingLine style={{ marginVertical: space.xl }} />
      </Screen>
    )
  const text =
    state === 'offline'
      ? say('Can’t reach the host. Check that it’s online, then try again.')
      : state === 'failed'
        ? (error ?? '')
        : say(
            'None of your hosts lists it. It may be closed to their accounts, or on a tracker they are not signed in to.',
          )
  return (
    <Screen bg="canvas">
      <Header title={say('Issue')} />
      <PageScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: space.l, gap: space.m }}
      >
        <T weight="600" accessibilityRole="header">
          {state === 'missing' ? say('Issue not found') : say('This issue could not be read')}
        </T>
        <T tone="text2">{text}</T>
        <Button title={say('Open in browser')} icon={ExternalLink} onPress={() => void openLink(url)} />
        <Button kind="secondary" title={say('Try again')} onPress={() => void look()} />
      </PageScrollView>
    </Screen>
  )
}

/** Links in an issue's text open pull requests and other issues in the app, as links in a thread do. */
function useIssueLinks(host: string): ReferenceActions {
  const say = useSay()
  const router = useRouter()
  const latest = useLatestStore()
  return useMemo(() => {
    const openPullRequest = (link: string) => openPullRequestLink(latest(), router, host, link, say)
    const openIssue = (link: string) => openIssueLink(latest(), router, link, say)
    const outside = (link: string) => void openLink(link)
    const openUrl = (link: string) =>
      openWebLink(
        link,
        {
          openPullRequest: (pull) =>
            tapPullRequest(latest().drafts[PULL_REQUEST_LINKS_DRAFT], pull, openPullRequest, outside),
          openIssue,
        },
        outside,
      )
    return { openUrl, openFile: openUrl, linkMenu: (link) => openLinkMenu(link, { openPullRequest, openIssue }) }
  }, [host, latest, router, say])
}

type MenuEntry = {
  key: string
  icon: LucideIcon
  symbol: HeaderMenuAction['icon']
  title: string
  help?: string | undefined
  disabled?: boolean
  section: 'work' | 'link'
  run: () => void
}

function IssueView({ row, refresh }: { row: IssueRow; refresh: () => Promise<void> }) {
  const say = useSay()
  const store = useStore()
  const insets = useSafeAreaInsets()
  const { host, issue } = row
  const computer = store.computers.find((pc) => pc.id === host)
  const hostName = shortHostName(computer?.name ?? '')
  const online = store.isOnline(host)
  const connecting = useHostConnecting(host)
  const { detail, error, old, loading, reload } = useIssueDetail(row, online)
  const links = useIssueLinks(host)
  // The menu's sheet closes itself before an entry runs, so an action opens its screen at once.
  const { actions, busy, away } = useIssueActions(row, (run) => run())
  const [refreshing, setRefreshing] = useState(false)
  const [menu, setMenu] = useState<'all' | 'link' | null>(null)
  const tracker = trackerName(issue.tracker)
  const at = issue.key.lastIndexOf('#')
  const place = at > 0 ? issue.key.slice(0, at) : (row.projectName ?? '')
  const [main, ...others] = actions
  const entries: MenuEntry[] = [
    ...others.map((action) => ({ ...action, section: 'work' as const })),
    {
      key: 'browser',
      icon: ExternalLink,
      symbol: 'safari',
      title: say('Open on {0}', { 0: tracker }),
      section: 'link',
      run: () => void openLink(issue.url),
    },
    {
      key: 'copy',
      icon: Copy,
      symbol: 'link',
      title: say('Copy link'),
      section: 'link',
      run: () => void copyText(issue.url),
    },
    {
      key: 'share',
      icon: Share,
      symbol: 'square.and.arrow.up',
      title: say('Share'),
      section: 'link',
      run: () => void shareContent({ url: issue.url, message: `${issue.title}\n${issue.url}` }),
    },
  ]
  const sections = (menu === 'link' ? ['link'] : ['work', 'link'])
    .map((section) => entries.filter((entry) => entry.section === section))
    .filter((group) => group.length)
  const said = [
    issue.assignedToMe ? say('Yours') : null,
    issueProjectWord(issue.key, row.projectName) || null,
    detail?.author ? say('Opened by {0} {1}', { 0: detail.author.name, 1: ago(detail.createdAt) }) : null,
    issue.updatedAt ? say('Updated {0}', { 0: ago(issue.updatedAt) }) : null,
  ].filter(Boolean)
  const body = (detail ? detail.body : issue.excerpt).trim()
  const closed = issue.state === 'closed'
  return (
    <Screen bg="canvas">
      <Header
        title={at > 0 ? issue.key.slice(at) : issue.key}
        name={`${issue.key} ${issue.title}`}
        subtitle={[place, online ? null : say('Offline')].filter(Boolean).join(' · ')}
        right={
          <HeaderMenu
            label={say('Issue actions')}
            onPress={() => setMenu('all')}
            actions={entries.map((entry) => ({
              label: entry.title,
              detail: entry.help,
              icon: entry.symbol,
              section: entry.section,
              disabled: entry.disabled,
              onPress: entry.run,
            }))}
          />
        }
      />
      <ReferenceContext.Provider value={links}>
        <PageScrollView
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{
            padding: space.l,
            paddingTop: space.s,
            gap: space.l,
            // The floating action bar sits over the page; the last content scrolls clear of it.
            paddingBottom: space.xl + ACTION_BAR_SPACE + insets.bottom,
          }}
          refreshControl={
            <PullRefresh
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true)
                void Promise.all([refresh(), online ? reload() : null]).finally(() => setRefreshing(false))
              }}
            />
          }
        >
          <View style={{ gap: space.s }}>
            <T
              size={font.heading}
              weight="600"
              selectable
              accessibilityRole="header"
              style={{ lineHeight: Math.round(font.heading * 1.35) }}
            >
              {issue.title}
            </T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s }}>
              <Chip
                small
                outside
                lead={<TrackerMark tracker={issue.tracker} size={13} />}
                label={issue.key}
                accessibilityLabel={`${issue.key}, ${say('Open on {0}', { 0: tracker })}`}
                accessibilityHint={say('Hold for Copy link and Share')}
                onPress={() => void openLink(issue.url)}
                onLongPress={() => setMenu('link')}
              />
              <Pill tone={closed ? 'text2' : 'ok'} icon={closed ? CircleCheck : CircleDot}>
                {issue.status || say(closed ? 'Closed' : 'Open')}
              </Pill>
              {store.computers.length > 1 && computer ? (
                <Pill icon={Monitor} label={say('On {0}', { 0: computer.name })}>
                  {hostName}
                </Pill>
              ) : null}
            </View>
            {said.length ? (
              <T size={font.caption} tone="text3">
                {said.join(' · ')}
              </T>
            ) : null}
          </View>
          {detail ? <IssueFacts host={host} detail={detail} /> : null}
          <WorkOnIssue row={row} />
          <View style={{ gap: space.s }}>
            <Heading>{say('Description')}</Heading>
            {detail || loading || connecting ? null : (
              <PullRequestNote>
                {!online
                  ? say('{0} is offline, so this is only the start of the issue.', { 0: hostName })
                  : old
                    ? say('Update Ramu on {0} to read the whole issue here.', { 0: hostName })
                    : `${say('Could not read the whole issue.')} ${error ?? ''}`}
              </PullRequestNote>
            )}
            {detail && error ? (
              <PullRequestNote>{`${say('This may be out of date')}. ${error}`}</PullRequestNote>
            ) : null}
            {!detail && online && !old && error ? (
              <Button kind="secondary" title={say('Try again')} onPress={() => void reload()} />
            ) : null}
            {body ? (
              <PullRequestMarkdown name={`issue:${issue.url}`} text={body} density="reply" />
            ) : loading ? null : (
              <T tone="text2">{say('No description.')}</T>
            )}
            {loading ? <LoadingLine /> : null}
          </View>
          {detail?.comments.length ? (
            <View style={{ gap: space.s }}>
              <Heading count={detail.comments.length}>{say('Comments')}</Heading>
              {detail.comments.map((comment) => (
                <Card key={comment.id} style={{ padding: space.m, gap: space.s }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                    <CommentAvatar
                      computerId={host}
                      name={comment.author?.name ?? null}
                      url={comment.author?.avatarUrl}
                      size={20}
                    />
                    <T size={font.control} weight="600" style={{ flex: 1 }}>
                      {comment.author?.name ?? say('Someone')}
                    </T>
                    {comment.at ? (
                      <T size={font.caption} tone="text3">
                        {ago(comment.at)}
                      </T>
                    ) : null}
                  </View>
                  <PullRequestMarkdown name={`issue-comment:${comment.id}`} text={comment.body} />
                </Card>
              ))}
            </View>
          ) : null}
          {detail?.more ? (
            <Button
              kind="secondary"
              icon={ExternalLink}
              title={say('Read the rest on {0}', { 0: tracker })}
              onPress={() => void openLink(issue.url)}
            />
          ) : null}
        </PageScrollView>
      </ReferenceContext.Provider>
      <PullRequestActionBar
        busy={busy}
        primary={
          main && !(main.disabled && away)
            ? { key: main.key, title: main.title, icon: main.icon, onPress: main.run }
            : null
        }
        note={
          away
            ? {
                text: say('Work can start once {0} is back online.', {
                  0: shortHostName(store.computers.find((pc) => pc.id === away)?.name ?? ''),
                }),
              }
            : null
        }
      />
      <Sheet open={!!menu} onClose={() => setMenu(null)} title={say('Issue actions')}>
        {sections.map((group) => (
          <SheetGroup key={group[0]!.section}>
            {group.map((entry) => (
              <SheetOption
                key={entry.key}
                icon={entry.icon}
                title={entry.title}
                help={entry.help}
                disabled={entry.disabled}
                onPress={() => {
                  setMenu(null)
                  // iOS presents what comes next only once this sheet has gone.
                  afterDismissals(entry.run)
                }}
              />
            ))}
          </SheetGroup>
        ))}
      </Sheet>
    </Screen>
  )
}

function Heading({ children, count }: { children: string; count?: number }) {
  return (
    <T size={font.control} weight="600" tone="text2" accessibilityRole="header">
      {children}
      {count ? (
        <T size={font.control} tone="text3">
          {` ${count}`}
        </T>
      ) : null}
    </T>
  )
}

/** Who the issue is for and how its tracker files it; what it has none of is left out. */
function IssueFacts({ host, detail }: { host: string; detail: IssueDetail }) {
  const say = useSay()
  const person = (entry: IssuePerson) => (
    <Choice
      key={entry.name}
      computerId={host}
      kind="assignees"
      option={{ value: entry.name, label: entry.name, ...(entry.avatarUrl ? { avatarUrl: entry.avatarUrl } : {}) }}
    />
  )
  if (!(detail.assignees.length || detail.priority || detail.labels.length || detail.milestone)) return null
  return (
    <View style={{ gap: space.s }}>
      {detail.assignees.length ? <Fact name={say('Assignees')}>{detail.assignees.map(person)}</Fact> : null}
      {detail.priority ? (
        <Fact name={say('Priority')}>
          <T size={font.control}>{detail.priority}</T>
        </Fact>
      ) : null}
      {detail.labels.length ? (
        <Fact name={say('Labels')}>
          {detail.labels.map((label) => (
            <Choice
              key={label.name}
              computerId={host}
              kind="labels"
              option={{ value: label.name, label: label.name, ...(label.color ? { color: label.color } : {}) }}
            />
          ))}
        </Fact>
      ) : null}
      {detail.milestone ? (
        <Fact name={say('Milestone')}>
          <T size={font.control}>{detail.milestone}</T>
        </Fact>
      ) : null}
    </View>
  )
}

/** One fact, its name beside what it says, or above it at large text. */
function Fact({ name, children }: { name: string; children: ReactNode }) {
  const { textSize } = useTheme()
  const window = useWindowDimensions()
  const stacked = window.fontScale * TEXT_SCALE[textSize] >= 1.3
  return (
    <View style={stacked ? { gap: space.xs } : { flexDirection: 'row', alignItems: 'center', gap: space.s }}>
      <T size={font.control} tone="text3" style={stacked ? undefined : { width: 112 }}>
        {name}
      </T>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: space.xs,
          ...(stacked ? {} : { flex: 1 }),
        }}
      >
        {children}
      </View>
    </View>
  )
}

/** The projects, threads and pull requests already on the issue, each with where it stands; nothing when there are none. */
function WorkOnIssue({ row }: { row: IssueRow }) {
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const latest = useLatestStore()
  const { issue } = row
  if (!issue.threads.length && !issue.pullRequests.length) return null
  return (
    <View style={{ gap: space.xs }}>
      <Heading>{say('Work on this issue')}</Heading>
      {/* Rows run edge to edge, as in the lists they come from. */}
      <View style={{ marginHorizontal: -space.l }}>
        {issue.threads.map((link) => {
          const host = link.host ?? row.host
          const key = `${host}:${link.taskId}`
          const chat = store.chats.find((entry) => entry.computerId === host && entry.taskId === link.taskId)
          if (chat) return <ChatRow key={key} chat={chat} />
          return (
            <Row
              key={key}
              accessibilityLabel={link.title}
              onPress={() =>
                router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(host, link.taskId) } })
              }
              style={{ minHeight: ROW_HEIGHT.phone }}
            >
              <View style={{ flex: 1, minWidth: 0, gap: ROW_LINE_GAP }}>
                <T weight="500" numberOfLines={2}>
                  {link.title}
                </T>
                <T size={font.control} tone="text2">
                  {link.project ? say('Project') : say('Thread')}
                </T>
              </View>
            </Row>
          )
        })}
        {issue.pullRequests.map((pr) => {
          const badge = pullRequestLinkBadge(pr.state)
          return (
            <Row
              key={pr.url}
              accessibilityLabel={`#${pr.number} ${pr.title}, ${say(badge.label)}`}
              onPress={() => openPullRequestLink(latest(), router, row.host, pr.url, say)}
              style={{ minHeight: ROW_HEIGHT.phone }}
            >
              <View style={{ flex: 1, minWidth: 0, gap: ROW_LINE_GAP }}>
                <T weight="500" numberOfLines={2}>
                  {pr.title}
                </T>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                  <T size={font.control} tone="text2">{`#${pr.number}`}</T>
                  <StateBadge state={badge} />
                </View>
              </View>
            </Row>
          )
        })}
      </View>
    </View>
  )
}
