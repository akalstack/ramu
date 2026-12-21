import { Fragment, useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { ExternalLink, GitCommitHorizontal, GitPullRequest } from '../icons'
import { pullRequestRepo, type ThreadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import {
  REPORT_ASK_LABELS,
  type ReportAsk,
  type ReportTone,
  type reportDelivery,
  type reportPullRequests,
} from '@ramu/shared/chat/threadReport'
import { threadPlace, type ThreadPlace } from '@ramu/shared/chat/threadRow'
import type { StatusKind } from '@ramu/shared/tokens'
import { NO_PROJECT, type AgentProvider, type ReasoningEffort, type ReportDelivery } from '@ramu/shared/types'
import { ago, useSay } from '../i18n'
import { deliveryLines } from '../runtime/startedThreads'
import { useStore, useStoreValue } from '../runtime/store'
import { providerNames, type Chat } from '../runtime/types'
import { font, space, useTheme } from '../theme'
import { ProviderIcon } from './Logos'
import { ProjectIcon, ProjectTile } from './ProjectIcon'
import { StatusGlyph } from './StatusGlyph'
import { CardAction, cardTone } from './TranscriptCard'
import { CreatePullRequest } from './CreatePullRequest'
import { ReviewChanges } from './ReviewChanges'
import { T } from './ui'
import { openLink } from '../runtime/feedback'

/** The project a place line names: a local thread's own (with an id, for its icon), or only a name from another host. */
interface PlaceProject {
  id?: string
  name: string
  computerId: string
}

/**
 * The place line's inputs for a thread: its project (the store's for a thread on this host, else just the name it was
 * reported with) and what it runs on. Where the chat is a project's own thread, that same project is left out.
 */
export function useThreadPlace(input: {
  live: Pick<Chat, 'projectId' | 'computerId'> | undefined
  computerId: string
  name: string
  provider?: AgentProvider
  model?: string
  effort?: ReasoningEffort | string | null
  login?: string
  projectName?: string
  host?: string
  branch?: string
  delivery?: ReportDelivery | null
  here: Pick<Chat, 'projectId'>
}) {
  const say = useSay()
  const found = useStoreValue((store) =>
    input.live && input.live.projectId !== NO_PROJECT
      ? store.projects.find((p) => p.computerId === input.computerId && p.id === input.live!.projectId)
      : undefined,
  )
  const named = found?.name ?? input.projectName
  const project: PlaceProject | undefined = named
    ? { ...(found ? { id: found.id } : {}), name: named, computerId: input.computerId }
    : undefined
  const place = threadPlace(
    {
      name: input.name,
      ...(project ? { project } : {}),
      here: input.here,
      provider: input.provider,
      model: input.model,
      effort: input.effort as ReasoningEffort | null | undefined,
      login: input.login,
      host: input.host,
      branch: input.branch,
      delivery: input.delivery,
    },
    say,
  )
  return { place, project }
}

/**
 * One thread in a card, the same row in the "Started a thread" card and in a report: its status glyph, its title on up
 * to two lines with the place line under it, and at the right, in one order, its status, the time and the ⋯ menu.
 * Ongoing threads read at full strength, settled ones quieter. What a card adds (why, delivery, words) goes under the
 * row as `children`.
 */
export function ThreadRow({
  glyph,
  title,
  ongoing,
  place,
  project,
  status,
  at,
  menu,
  onOpen,
  onLongPress,
  longPressAction,
  children,
}: {
  glyph: StatusKind
  title: string
  ongoing: boolean
  place: ThreadPlace
  project?: PlaceProject
  status: { text: string; tone: ReportTone }
  at?: number
  /** The ⋯ button, last at the right. */
  menu?: ReactNode
  /** Opens the thread, where it is on this host. */
  onOpen?: () => void
  onLongPress?: () => void
  longPressAction?: { name: string; label: string }
  children?: ReactNode
}) {
  const say = useSay()
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: space.s,
        paddingLeft: space.m,
        paddingVertical: space.s,
      }}
    >
      <View style={{ width: 16, height: 20, alignItems: 'center', justifyContent: 'center' }}>
        <StatusGlyph status={glyph} label={null} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: space.xs }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.s }}>
          <Pressable
            onPress={onOpen}
            onLongPress={onLongPress}
            delayLongPress={350}
            disabled={!onOpen && !onLongPress}
            accessibilityRole={onOpen ? 'button' : undefined}
            accessibilityHint={onOpen ? say('Open thread') : undefined}
            accessibilityActions={longPressAction ? [longPressAction] : undefined}
            onAccessibilityAction={(event) => event.nativeEvent.actionName === longPressAction?.name && onLongPress?.()}
            style={{ flex: 1, minWidth: 0, gap: 2 }}
          >
            <T size={font.control} weight={ongoing ? '600' : '400'} tone={ongoing ? 'text' : 'text2'} numberOfLines={2}>
              {title}
            </T>
            <ThreadPlaceLine place={place} project={project} />
          </Pressable>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, flexShrink: 0, marginTop: 1 }}>
            <T size={font.caption} weight="600" tone={cardTone(status.tone)}>
              {status.text}
            </T>
            {at !== undefined ? (
              <T
                size={font.caption}
                tone="text2"
                accessibilityLabel={new Date(at).toLocaleString()}
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {ago(at)}
              </T>
            ) : null}
          </View>
          {/* The button's own padding keeps the status and time off the card's edge when there is none. */}
          {menu ? (
            <View style={{ marginTop: -4, marginBottom: -4, marginLeft: -space.s }}>{menu}</View>
          ) : (
            <View style={{ width: space.m - space.s }} />
          )}
        </View>
        {children ? <View style={{ gap: space.xs, paddingRight: space.m }}>{children}</View> : null}
      </View>
    </View>
  )
}

/** The place line: the project's icon and name, then the provider's mark and the model, where it runs and the branch. */
function ThreadPlaceLine({ place, project }: { place: ThreadPlace; project?: PlaceProject }) {
  const say = useSay()
  const parts: ReactNode[] = [
    place.project && project ? (
      <View key="project" style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, maxWidth: '100%' }}>
        {project.id ? (
          <ProjectIcon project={{ id: project.id, name: project.name, computerId: project.computerId }} size={12} />
        ) : (
          <ProjectTile name={project.name} src={null} size={12} />
        )}
        <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
          {place.project}
        </T>
      </View>
    ) : null,
    place.provider && place.model ? (
      <View
        key="model"
        accessible
        accessibilityLabel={providerNames[place.provider]}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}
      >
        <ProviderIcon provider={place.provider} size={12} />
        <T size={font.caption} tone="text2" numberOfLines={1}>
          {place.model}
        </T>
      </View>
    ) : place.model ? (
      <T key="model" size={font.caption} tone="text2" numberOfLines={1}>
        {place.model}
      </T>
    ) : null,
    place.login ? <PlaceWords key="login">{say('Login: {0}', { 0: place.login })}</PlaceWords> : null,
    place.host ? <PlaceWords key="host">{say('on {0}', { '0': place.host })}</PlaceWords> : null,
    place.branch ? (
      <T key="branch" size={font.caption} tone="text2" mono numberOfLines={1} style={{ flexShrink: 1 }}>
        {place.branch}
      </T>
    ) : null,
  ].filter(Boolean)
  if (!parts.length) return null
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.xs }}>
      {parts.map((part, at) => (
        <Fragment key={at}>
          {at ? (
            <T size={font.caption} tone="text2">
              ·
            </T>
          ) : null}
          {part}
        </Fragment>
      ))}
    </View>
  )
}

function PlaceWords({ children }: { children: string }) {
  return (
    <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
      {children}
    </T>
  )
}

/** A link in a card's line: caption words in the accent with the external mark, opening outside the app. */
function LinkText({ url, children }: { url: string; children: string }) {
  const { c } = useTheme()
  return (
    <Pressable
      onPress={() => void openLink(url)}
      accessibilityRole="link"
      hitSlop={8}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 0 }}
    >
      <T size={font.caption} tone="accent">
        {children}
      </T>
      <ExternalLink size={11} color={c.accent} />
    </Pressable>
  )
}

/**
 * Where a thread's work stands, said once in every thread card: one line with one phrase and the pull request or commit
 * as its link, or each open pull request's own line (its checks and stage, with the commit) in place of it.
 */
export function DeliveryLines({
  delivery,
  prs,
}: {
  delivery: ReturnType<typeof reportDelivery>
  prs: ReturnType<typeof reportPullRequests>
}) {
  const say = useSay()
  const { c } = useTheme()
  const { line, commit } = deliveryLines(delivery, prs)
  const link = line?.link
  return (
    <>
      {line ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 20 }}>
          <GitCommitHorizontal size={13} color={c.text2} />
          <T size={font.caption} tone={cardTone(line.tone)} style={{ flexShrink: 1 }}>
            {line.text}
          </T>
          {link ? (
            <>
              <T size={font.caption} tone="text2">
                ·
              </T>
              {link.kind === 'url' ? (
                <LinkText url={link.url}>{link.text}</LinkText>
              ) : (
                <T size={font.caption} tone="text2" mono accessibilityLabel={link.label}>
                  {link.text}
                </T>
              )}
            </>
          ) : null}
        </View>
      ) : null}
      {prs.map((pr, at) => (
        <View key={pr.url} style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 20 }}>
          <GitPullRequest size={13} color={c.text2} />
          <LinkText url={pr.url}>{`#${pr.number}`}</LinkText>
          <T size={font.caption} tone={cardTone(pr.tone)} numberOfLines={1} style={{ flexShrink: 1 }}>
            {pr.status.map((key) => say(key)).join(' · ')}
          </T>
          {at === 0 && commit ? (
            <T size={font.caption} tone="text2" mono>
              {commit}
            </T>
          ) : null}
        </View>
      ))}
    </>
  )
}

/**
 * The buttons every thread card offers for its thread, in one order: the next step (Review request or Answer), Merge for
 * each pull request that can merge now, Create pull request, Review changes and Open thread. The card puts its own
 * after them. Nothing shows for a thread that is not on this host.
 */
export function ThreadButtons({
  thread,
  lifecycle,
  ask,
  prs,
  onOpen,
  children,
}: {
  thread: Chat | undefined
  lifecycle: ThreadLifecycle | null
  ask: ReportAsk | null
  prs: ReturnType<typeof reportPullRequests>
  /** Opens the thread, where it is on this host. */
  onOpen?: () => void
  children?: ReactNode
}) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  const [creating, setCreating] = useState(false)
  const writable = store.computers.find((computer) => computer.id === thread?.computerId)?.access !== 'viewer'
  const mergeable = writable ? prs.filter((pr) => pr.merge) : []
  const createRepo = writable && lifecycle ? pullRequestRepo(lifecycle) : null
  return (
    <>
      {ask && onOpen ? <CardAction label={say(REPORT_ASK_LABELS[ask])} onPress={onOpen} tone="need" primary /> : null}
      {thread
        ? mergeable.map((pr) => (
            <CardAction
              key={pr.url}
              label={mergeable.length > 1 ? say('Merge #{0}…', { 0: pr.number }) : say('Merge…')}
              onPress={() =>
                router.push({
                  pathname: '/chat/[id]/pull-request',
                  params: { id: thread.id, repoId: pr.repoId, url: pr.url, merge: '1' },
                })
              }
              primary
            />
          ))
        : null}
      {createRepo ? <CardAction label={say('Create pull request')} onPress={() => setCreating(true)} primary /> : null}
      {thread ? <ReviewChanges thread={thread} filled /> : null}
      {onOpen && !ask ? <CardAction label={say('Open thread')} onPress={onOpen} primary /> : null}
      {children}
      {createRepo && thread ? (
        <CreatePullRequest
          computerId={thread.computerId}
          taskId={thread.taskId}
          repoId={createRepo}
          open={creating}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false)
            void store.refresh(thread.computerId, new Set([thread.taskId]))
          }}
        />
      ) : null}
    </>
  )
}
