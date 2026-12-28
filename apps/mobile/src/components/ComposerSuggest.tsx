import { Spinner } from './Spinner'
import { useSay } from '../i18n'
import { useEffect, useMemo, useState } from 'react'
import { Alert, Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Command, FileText, GitPullRequest, MessagesSquare, Sparkles } from '../icons'
import type { AgentProvider, ProviderCatalog, PullRequestSummary, SkillInfo } from '@ramu/shared/types'
import { acceptComposerTrigger, composerTrigger } from '@ramu/shared/chat/composerTrigger'
import { isConversation } from '@ramu/shared/chat/conversations'
import { slashCommand, type CommandLabel } from '@ramu/shared/chat/composerCommands'
import { pullRequestChipSource, pullRequestOptions, threadChipSource, threadOptions } from '@ramu/shared/chat/linkChips'
import { PULL_REQUEST_STAGE_LABEL, pullRequestStage } from '@ramu/shared/pullRequests'
import { modelHandle } from '@ramu/shared/chat/modelChoice'
import { skillHelperLabel } from '@ramu/shared/chat/skillHelper'
import { modelLabel } from '@ramu/shared/providers/modelLabel'
import type { TranslationValues } from '@ramu/shared/i18n'
import { font, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { workHref } from '../runtime/places'
import { noteOpenedChat } from '../runtime/newChat'
import { STANDALONE } from '../runtime/types'
import { ProviderIcon } from './Logos'
import { T, tap } from './ui'
import { hostSettingsLink } from '../runtime/hostSettingsLink'

export type Choice = {
  id: string
  description: string
  insertion?: string
  file?: { repoId: string; path: string }
  /** A model's provider, whose mark the row shows. */
  provider?: AgentProvider
  run?: () => void
  // A command's label is built by `slashCommand`, so every command offered is one the draft shows as a chip.
} & (
  | { kind: 'Command'; label: CommandLabel }
  | { kind: 'Skill' | 'Learned skill' | 'File' | 'Model' | 'Thread' | 'Pull request'; label: string }
)

/** Threads `@` lists after the files, kept in view however many files match. */
const THREADS_SHOWN = 8
const NO_PULL_REQUESTS: PullRequestSummary[] = []

/**
 * What `@` and a name asks as a helper: the host's models by handle, then its skills, each run with the rest of the
 * message. A model's handle wins over a skill of the same name, so that skill is left out. Nothing until a letter is typed,
 * so `@` alone still lists files first.
 */
export function helperChoices(
  query: string,
  catalogs: readonly ProviderCatalog[],
  skills: readonly SkillInfo[],
  say: (text: string, values?: TranslationValues) => string,
): Choice[] {
  if (!query) return []
  const models = catalogs.flatMap((catalog) => catalog.models)
  const handles = new Set<string>()
  const modelChoices: Choice[] = []
  for (const model of models) {
    const handle = modelHandle(model)
    if (model.isLegacy || handles.has(handle)) continue
    handles.add(handle)
    if (!handle.includes(query)) continue
    modelChoices.push({
      id: `model:${handle}`,
      label: `@${handle}`,
      description: `${modelLabel(model).name} · ${say('Ask this model as a helper')}`,
      kind: 'Model',
      insertion: `@${handle} `,
      provider: model.provider,
    })
  }
  const skillChoices = skills
    .filter((skill) => !handles.has(skill.name) && skill.name.toLowerCase().includes(query))
    .map((skill): Choice => {
      const runs = skillHelperLabel(skill, models, say)
      return {
        id: `helper:${skill.path}`,
        label: `@${skill.name}`,
        description: [
          runs ? say('Runs as a helper on {0}', { 0: runs }) : say('Runs as a helper on the thread’s model'),
          skill.readOnly ? say('Only reads') : null,
        ]
          .filter(Boolean)
          .join(' · '),
        kind: skill.learned ? 'Learned skill' : 'Skill',
        insertion: `@${skill.name} `,
      }
    })
  return [...modelChoices, ...skillChoices]
}

/** A project's pull requests as `#` lists them, for the host and project they were read for. */
interface LoadedPullRequests {
  computerId: string
  projectId: string
  list: PullRequestSummary[]
}

interface Loaded {
  computerId: string
  scope: string
  files: { repoId: string; path: string }[]
  skills: SkillInfo[]
  names: Record<string, string>
}

/**
 * The desktop composer's `/`, `@` and `#` pickers: commands and skills after a slash, files and threads after an at-sign,
 * pull requests after a hash. The trigger is the word at the caret; choosing an entry replaces it. Files and skills come
 * from the computer for the chat's workspace, pull requests for its project.
 */
export function useComposerSuggest({
  computerId,
  scope,
  chatId,
  onMcp,
  compact,
  goals = true,
  text,
  caret,
  onSecret,
}: {
  computerId: string
  scope?: string
  chatId?: string
  onMcp?: () => void
  /** The thread's provider summarizes its own context when sent `/compact`. */
  compact?: boolean
  /** Offers /goal; off where the thread's provider has no goal mode. */
  goals?: boolean
  text: string
  caret: number
  /** Opens the masked secret sheet for `/secret`; absent where the phone cannot send. */
  onSecret?: () => void
}) {
  const store = useStore()
  const say = useSay()
  const router = useRouter()
  const [loaded, setLoaded] = useState<Loaded>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [dismissed, setDismissed] = useState<string | null>(null)
  const trigger = composerTrigger(text, caret)
  const mode = trigger?.mode
  const query = (trigger?.query ?? '').toLowerCase()
  const signature = `${caret}:${mode}:${query}`
  const visible = Boolean(mode) && dismissed !== signature
  const online = store.isOnline(computerId)
  const offersSecret = !!onSecret
  const listsPullRequests = mode === '#'
  const chat = chatId ? store.chats.find((entry) => entry.id === chatId) : undefined
  const inProject = !!chat && isConversation(chat)
  // The project whose pull requests `#` lists: the thread's, or the one a new thread starts in.
  const projectId = chat
    ? chat.projectId === STANDALONE
      ? null
      : chat.projectId.slice(chat.projectId.indexOf(':') + 1)
    : scope?.startsWith('project:')
      ? scope.slice('project:'.length)
      : null
  const [pullRequests, setPullRequests] = useState<LoadedPullRequests>()
  const [pullRequestsLoading, setPullRequestsLoading] = useState(false)
  useEffect(() => {
    setDismissed(null)
  }, [mode, query])
  useEffect(() => {
    if (!visible || !listsPullRequests || !projectId || !online) return
    if (pullRequests?.computerId === computerId && pullRequests.projectId === projectId) return
    let alive = true
    setPullRequestsLoading(true)
    // Closed and merged ones too, so an older pull request can be named; the host keeps each repository's list briefly.
    void store
      .invoke(computerId, 'forge.allPullRequests', true, false)
      .then(
        (repositories) => {
          if (alive)
            setPullRequests({
              computerId,
              projectId,
              list: repositories.filter((repo) => repo.projectId === projectId).flatMap((repo) => repo.pullRequests),
            })
        },
        () => {},
      )
      .finally(() => {
        if (alive) setPullRequestsLoading(false)
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [visible, listsPullRequests, projectId, online, computerId] by design; the values it reads beyond these are current as of that run
  }, [visible, listsPullRequests, projectId, online, computerId])
  const projectPullRequests =
    pullRequests?.computerId === computerId && pullRequests.projectId === projectId
      ? pullRequests.list
      : NO_PULL_REQUESTS
  useEffect(() => {
    if (!visible || listsPullRequests || !scope || (loaded?.scope === scope && loaded.computerId === computerId)) return
    if (!online) {
      setError(say('Reconnect this host to browse its files and skills.'))
      return
    }
    let alive = true
    setLoading(true)
    setError(undefined)
    void Promise.all([
      store.invoke(computerId, 'files.all', scope),
      store.invoke(computerId, 'skills.list', scope),
      store.invoke(computerId, 'tasks.bindings', scope),
    ])
      .then(
        ([files, skills, bindings]) => {
          if (alive)
            setLoaded({
              computerId,
              scope,
              files,
              skills,
              names: Object.fromEntries(bindings.map((b) => [b.repoId, b.repoName])),
            })
        },
        (e) => {
          if (alive) setError(e instanceof Error ? e.message : String(e))
        },
      )
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [visible, listsPullRequests, scope, online, computerId] by design; the values it reads beyond these are current as of that run
  }, [visible, listsPullRequests, scope, online, computerId])
  const data = loaded && loaded.scope === scope && loaded.computerId === computerId ? loaded : undefined

  const hostCatalogs = store.catalogs[computerId]
  const choices = useMemo<Choice[]>(() => {
    if (!mode) return []
    const go = (to: Parameters<typeof router.push>[0]) => () => router.push(to)
    const goSettings = (section: string) => () => router.push(hostSettingsLink(store, computerId, section))
    // A tab is gone to, not pushed over the thread.
    const goTab = (to: Parameters<typeof router.navigate>[0]) => () => router.navigate(to)
    // In a project, /new starts another project on its host.
    const startProject = () => {
      noteOpenedChat(store, { host: computerId, missed: null, standIn: false })
      router.push({ pathname: '/new-chat', params: { host: computerId } })
    }
    const commands: Choice[] = [
      {
        id: 'new',
        label: slashCommand('new'),
        description: inProject ? say('Start a new project') : say('Start a new thread'),
        kind: 'Command',
        run: inProject ? startProject : go('/new'),
      },
      ...(goals
        ? [
            {
              id: 'goal',
              label: slashCommand('goal'),
              description: say('Keep working until a goal is complete'),
              kind: 'Command' as const,
              insertion: `${slashCommand('goal')} `,
            },
          ]
        : []),
      ...(onSecret
        ? [
            {
              id: 'secret',
              label: slashCommand('secret'),
              description: say('Give the agent a secret without putting it in the message'),
              kind: 'Command' as const,
              insertion: '',
              run: onSecret,
            },
          ]
        : []),
      ...(chatId
        ? [
            {
              id: 'goal-pause',
              label: slashCommand('goal', 'pause'),
              description: say('Pause goal'),
              kind: 'Command' as const,
              insertion: slashCommand('goal', 'pause'),
            },
            {
              id: 'goal-resume',
              label: slashCommand('goal', 'resume'),
              description: say('Resume goal'),
              kind: 'Command' as const,
              insertion: slashCommand('goal', 'resume'),
            },
            {
              id: 'goal-clear',
              label: slashCommand('goal', 'clear'),
              description: say('Clear goal'),
              kind: 'Command' as const,
              insertion: slashCommand('goal', 'clear'),
            },
          ]
        : []),
      ...(chatId
        ? [
            {
              id: 'mcp',
              label: slashCommand('mcp'),
              description: say('Show MCP connection status'),
              kind: 'Command' as const,
              // The thread's own servers, where one is signed in, as the desktop's /mcp opens.
              run: onMcp ?? goSettings('connectors'),
            },
            {
              id: 'clear',
              label: slashCommand('clear'),
              description: say('Start this thread over; the earlier conversation is kept under Archived'),
              kind: 'Command' as const,
              insertion: slashCommand('clear'),
            },
            ...(compact
              ? [
                  {
                    id: 'compact',
                    label: slashCommand('compact'),
                    description: say('Summarize the conversation to free up context'),
                    kind: 'Command' as const,
                    insertion: slashCommand('compact'),
                  },
                ]
              : []),
            {
              id: 'aside',
              label: slashCommand('aside'),
              description: say('Ask a side question without interrupting the thread'),
              kind: 'Command' as const,
              insertion: `${slashCommand('aside')} `,
            },
            {
              id: 'btw',
              label: slashCommand('btw'),
              description: say('Same as /aside: ask without interrupting the thread'),
              kind: 'Command' as const,
              insertion: `${slashCommand('btw')} `,
            },
            {
              id: 'changes',
              label: slashCommand('changes'),
              description: say('Open the thread’s changed files'),
              kind: 'Command' as const,
              run: go({ pathname: '/chat/[id]/changes', params: { id: chatId } }),
            },
          ]
        : []),
      {
        id: 'routine',
        label: slashCommand('routine'),
        description: say('Create a routine through the agent'),
        kind: 'Command',
        insertion: say('Create a routine for: '),
      },
      {
        id: 'routines',
        label: slashCommand('routines'),
        description: say('Open routines and run history'),
        kind: 'Command',
        run: goTab(workHref('routines')),
      },
      {
        id: 'settings',
        label: slashCommand('settings'),
        description: say('Open app settings'),
        kind: 'Command',
        run: goTab('/settings'),
      },
      ...(store.appPreferences[computerId]?.memory.enabled === false
        ? []
        : [
            {
              id: 'remember',
              label: slashCommand('remember'),
              description: say('Save something to shared memory'),
              kind: 'Command' as const,
              insertion: say('Remember this for future threads: '),
            },
            {
              id: 'forget',
              label: slashCommand('forget'),
              description: say('Ask the agent to forget a memory'),
              kind: 'Command' as const,
              insertion: say('Forget this memory: '),
            },
            {
              id: 'memory',
              label: slashCommand('memory'),
              description: say('Open saved memories'),
              kind: 'Command' as const,
              run: goSettings('memory'),
            },
          ]),
      {
        id: 'learn',
        label: slashCommand('learn'),
        description: say('Review recent threads for lessons and skills now'),
        kind: 'Command',
        run: () => {
          store.invoke(computerId, 'learning.run').then(
            () => Alert.alert(say('Learning started'), say('Ramu is reviewing recent threads on the host.')),
            (e) => Alert.alert(say('Could not start learning'), e instanceof Error ? e.message : String(e)),
          )
        },
      },
    ]
    const names = data?.names ?? {}
    const threads = store.chats
      // An archived thread the phone holds because it is open is not offered: archived threads are listed nowhere.
      .filter((entry) => entry.computerId === computerId && entry.status !== 'archived')
      .map((entry) => ({
        id: entry.taskId,
        title: entry.title,
        lastActiveAt: entry.lastActiveAt,
        status: entry.status,
      }))
    const options: Choice[] =
      mode === '#'
        ? pullRequestOptions(projectPullRequests, query).map((pr): Choice => ({
            id: `pr:${pr.url}`,
            label: `#${pr.number} ${pr.title}`,
            description: say(PULL_REQUEST_STAGE_LABEL[pullRequestStage(pr)]),
            kind: 'Pull request',
            insertion: `${pullRequestChipSource(pr)} `,
          }))
        : mode === '@'
          ? [
              ...helperChoices(query, hostCatalogs ?? [], data?.skills ?? [], say),
              ...(data?.files ?? []).map((file) => ({
                id: `${file.repoId}:${file.path}`,
                label: `${names[file.repoId] ?? ''}${names[file.repoId] ? '/' : ''}${file.path}`,
                description: say('Add file context'),
                kind: 'File' as const,
                insertion: `@"${names[file.repoId] ? `${names[file.repoId]}/` : ''}${file.path}" `,
                file,
              })),
              ...threadOptions(threads, query, chat?.taskId).map((thread): Choice => ({
                id: `thread:${thread.id}`,
                label: thread.title,
                description: say('Link this thread'),
                kind: 'Thread',
                insertion: `${threadChipSource(thread.title, thread.id)} `,
              })),
            ]
          : [
              ...(mode === '/' ? commands : []),
              ...(data?.skills ?? []).map((s): Choice => ({
                id: `skill:${s.path}`,
                label: `${mode}${s.name}`,
                description: s.description,
                kind: s.learned ? 'Learned skill' : 'Skill',
                insertion: `$${s.name} `,
              })),
            ]
    // Threads and pull requests matched their words already; the rest match the text typed as it is.
    const matched = options.filter(
      (choice) =>
        choice.kind === 'Thread' ||
        choice.kind === 'Pull request' ||
        `${choice.label} ${choice.description}`.toLowerCase().includes(query),
    )
    const shownThreads = matched.filter((choice) => choice.kind === 'Thread').slice(0, THREADS_SHOWN)
    return [...matched.filter((choice) => choice.kind !== 'Thread').slice(0, 30 - shownThreads.length), ...shownThreads]
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [mode, query, data, chatId, compact, computerId, the host's models, language, whether /goal and /secret are offered, the host's threads, the project's pull requests] by design; the values it reads beyond these are current as of that run
  }, [
    mode,
    query,
    data,
    chatId,
    inProject,
    compact,
    computerId,
    hostCatalogs,
    store.language,
    offersSecret,
    goals,
    store.chats,
    projectPullRequests,
  ])

  const busy = listsPullRequests ? pullRequestsLoading : loading
  return {
    // `$` and `#` are ordinary text unless a skill or pull request matches, so they never show an empty picker.
    visible: visible && !((mode === '$' || mode === '#') && !busy && choices.length === 0),
    choices,
    loading: busy,
    /** The project's pull requests as `#` last listed them, open first, so a typed `#12` can become its chip. */
    pullRequests: pullRequestOptions(projectPullRequests, ''),
    error,
    dismiss: () => setDismissed(signature),
    /** Replaces the typed trigger with the choice; the caller stores the result. */
    choose(choice: Choice) {
      const insertion = choice.insertion ?? ''
      choice.run?.()
      setDismissed(signature)
      const next = trigger ? acceptComposerTrigger(text, caret, trigger, insertion) : { value: text, caret }
      return {
        text: next.value,
        caret: next.caret,
        file: choice.file,
        insertion,
      }
    },
  }
}

export function SuggestionList({
  choices,
  loading,
  error,
  onChoose,
}: {
  choices: Choice[]
  loading: boolean
  error?: string
  onChoose: (choice: Choice) => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const { height } = useWindowDimensions()
  return (
    // On its side a phone keeps about 300 points for the keyboard and the composer.
    <View
      style={{
        maxHeight: Math.max(72, Math.min(232, height - 300)),
        borderBottomWidth: 0.5,
        borderBottomColor: c.line2,
      }}
    >
      <ScrollView keyboardShouldPersistTaps="always" keyboardDismissMode="none" nestedScrollEnabled>
        {choices.map((choice) => (
          <Pressable
            key={choice.id}
            accessibilityRole="button"
            accessibilityLabel={`${choice.label}. ${choice.description}`}
            onPress={() => {
              tap()
              onChoose(choice)
            }}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.m,
              paddingHorizontal: space.l,
              paddingVertical: 9,
              backgroundColor: pressed ? c.pressed : 'transparent',
            })}
          >
            {choice.provider ? (
              <ProviderIcon provider={choice.provider} size={15} />
            ) : choice.kind === 'File' ? (
              <FileText size={15} color={c.text2} />
            ) : choice.kind === 'Skill' || choice.kind === 'Learned skill' ? (
              <Sparkles size={15} color={c.accent} />
            ) : choice.kind === 'Thread' ? (
              <MessagesSquare size={15} color={c.text2} />
            ) : choice.kind === 'Pull request' ? (
              <GitPullRequest size={15} color={c.text2} />
            ) : (
              <Command size={15} color={c.text2} />
            )}
            <View style={{ flex: 1 }}>
              <T
                size={font.control}
                weight="500"
                mono={choice.kind === 'Command' || choice.kind === 'File'}
                numberOfLines={1}
              >
                {choice.label}
              </T>
              <T size={font.caption} tone="text2" numberOfLines={1}>
                {choice.description}
              </T>
            </View>
            <T size={font.caption} tone="text3">
              {say(choice.kind)}
            </T>
          </Pressable>
        ))}
        {loading ? <Spinner style={{ padding: space.m }} /> : null}
        {error ? (
          <T size={font.caption} tone="text2" style={{ padding: space.m }}>
            {error}
          </T>
        ) : null}
        {!loading && !error && !choices.length ? (
          <T size={font.caption} tone="text2" style={{ padding: space.m }}>
            {say('Nothing matches.')}
          </T>
        ) : null}
      </ScrollView>
    </View>
  )
}
