import { ListSkeleton } from '../components/Skeleton'
import { routeStale } from '@ramu/shared/chat/routeStale'
import { ProjectIcon } from '../components/ProjectIcon'
import { sameProjectOn } from '@ramu/shared/repositoryIdentity'
import { goBackOrHome, type ThreadArrival } from '../runtime/navigation'
import { ReadableColumn } from '../components/ReadableColumn'
import { translate } from '@ramu/shared/i18n'
import {
  DEFAULT_AGENT_SETTINGS,
  ISSUE_CHOICES,
  type AgentSettings,
  type IssueLink,
  type IssueSummary,
  type WorktreePlanEntry,
} from '@ramu/shared/types'
import { routedAgentSettings } from '@ramu/shared/workspace/agentDefaults'
import { partPrompt } from '@ramu/shared/workspace/projectRouting'
import type { RamuMethods } from '@ramu/shared/api'
import {
  checkoutBusyForDefault,
  checkoutBusyNote,
  currentBranchChoice,
  validBranchName,
  resolveCheckoutMode,
} from '@ramu/shared/workspaceDefaults'
import { projectWorkspaces } from '@ramu/shared/workspace/explorer'
import { readWorkspaceChoice, type WorkspaceChoice } from '../runtime/workspaces'
import { useWorkspaces } from '../runtime/useWorkspaces'
import { useAgentDraft } from '../runtime/useAgentDraft'
import { newComposerKey } from '../runtime/composerDrafts'
import { routingChoiceLabels } from '../runtime/routingChoices'
import { openingHost } from '../runtime/newChatHost'
import { prefillPrompt, promptLinkFrom, promptLinkProject } from '@ramu/shared/promptLink'
import {
  encodeRouteChoice,
  readRouteChoice,
  opensOnComposer,
  readRoutingSelection,
  routingSelectionKey,
  routingSnapshot,
} from '../runtime/routingDraft'
import { useEffect, useRef, useState } from 'react'
import { Alert, Keyboard, Platform, Pressable, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import { prepareRunOn } from '@ramu/shared/runOnHost'
import {
  Check,
  ChevronDown,
  CircleDot,
  Ellipsis,
  ChevronLeft,
  X,
  Folder,
  HardDrive,
  FolderGit2,
  GitBranch,
  MessageCircle,
  Monitor,
  Pencil,
  RotateCcw,
  Search,
  Sparkles,
} from '../icons'
import { control, font, radius, slopFor, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { STANDALONE, type MobileProject } from '../runtime/types'
import { useT, useSay } from '../i18n'
import { Header, HeaderButton, PageScrollView, Screen } from '../components/Screen'
import { KeyboardPadding } from '../components/Keyboard'
import { StartMark } from '../components/StartMark'
import { startMark } from '@ramu/shared/startMark'
import { SentArrive, Shimmer } from '../components/Motion'
import { SENT_ROW, SentBubble } from '../components/Outbox'
import { attachmentsOf } from '../runtime/attachmentPreviews'
import { ChatDateLabel } from '../components/Transcript'
import { formatChatDate } from '@ramu/shared/chat/chatDates'
import { Composer, type ModelChoice } from '../components/Composer'
import { IconButton, Row, Sheet, T, tap } from '../components/ui'
import { ProjectActionsSheet } from '../components/ChatActions'
import { SheetGroup, SheetOption } from '../components/SheetOptions'
import { otherHostTargets } from '../runtime/otherHostTargets'
import { BranchNameControls } from '../components/BranchNameControls'
import { WorkspaceNameSheet } from '../components/WorkspaceNameSheet'

function TrayButton({
  icon: I,
  label,
  onPress,
  prompt,
}: {
  icon: typeof Folder
  label: string
  onPress: () => void
  prompt?: boolean
}) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={slopFor(control.height.sm)}
      onPress={() => {
        tap()
        onPress()
      }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        minHeight: control.height.sm,
        paddingHorizontal: space.s + 2,
        // Pills, like everything in and around the composer, as on the desktop.
        borderRadius: radius.full,
        backgroundColor: pressed ? c.pressed : prompt ? c.accentWash : 'transparent',
      })}
    >
      <I size={control.icon.sm} color={prompt ? c.accent : c.text2} strokeWidth={1.8} />
      <T size={control.label.sm} weight="500" tone={prompt ? 'accent' : 'text2'} numberOfLines={1}>
        {label}
      </T>
      <ChevronDown size={13} color={c.text2} />
    </Pressable>
  )
}

export default function NewChat() {
  const say = useSay()
  const { c } = useTheme()
  const t = useT()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const store = useStore()
  const storeRef = useRef(store)
  storeRef.current = store
  const { projects, computers, createChat, isOnline } = store
  const params = useLocalSearchParams<{
    project?: string
    quote?: string
    computer?: string
    draftContext?: string
    /** A model to start on, as a "new model" notice's Try it hands over. */
    provider?: string
    model?: string
    /** An issue from Work → Issues, by its address: its brief fills the box and the thread is linked to it. */
    issue?: string
    /** A `ramu://new` link's prompt: it goes into the box and is never sent by itself. */
    prompt?: string
  }>()
  const [selected, setHost] = useState(() => openingHost(params, projects, store.selected))
  // Inside the app a project is handed over by this app's own id (No project, or the host's id before the project's,
  // which may not be listed yet); a `ramu://new` link names it by the id its host knows or by its name, and one that
  // matches nothing here opens as if it named none.
  const named = params.project
  const openedProject =
    named === undefined ||
    named === STANDALONE ||
    projects.some((p) => p.id === named) ||
    computers.some((computer) => named.startsWith(`${computer.id}:`))
      ? named
      : promptLinkProject(
          projects.filter((p) => p.computerId === selected),
          promptLinkFrom({ project: named }).project,
          (p) => p.id.slice(p.id.indexOf(':') + 1),
        )?.id
  // "Quote in new chat" hands the passage over once: it goes into the box, then leaves the route, so removing it there
  // (or coming back to this tab later) does not bring it back.
  const [quoted, setQuoted] = useState<{ text: string; n: number } | undefined>()
  useEffect(() => {
    if (!params.quote) return
    const text = `${params.quote
      .trim()
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n')}\n\n`
    setQuoted((current) => ({ text, n: (current?.n ?? 0) + 1 }))
    router.setParams({ quote: undefined })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [params.quote] by design; the router is stable
  }, [params.quote])
  const offline = !isOnline(selected)
  const list = projects.filter((p) => p.computerId === selected)
  // A chat runs in a project's folders, so the project is chosen (by hand or by Auto) rather than defaulted.
  const initialSelection = () =>
    readRoutingSelection(
      store.drafts,
      selected,
      list.map((project) => project.id),
    )
  const [projectId, setProjectId] = useState<string | null>(openedProject ?? initialSelection().projectId)
  // Auto picks the project from the first message; an explicit choice always wins for this draft.
  const [auto, setAuto] = useState(!openedProject && initialSelection().auto)
  // Start something new: the thread starts with no project and asks the agent to create one, as on the desktop.
  const [startingNew, setStartingNew] = useState(!openedProject && initialSelection().startsNew)
  const [choices, setChoices] = useState<{ projectId: string; reason: string }[] | null>(null)
  // The router thought the request starts something new, so No project is the suggestion.
  const [suggestNew, setSuggestNew] = useState(false)
  const pending = useRef<{ text: string; attachments: unknown; context: unknown } | null>(null)
  const routeRevision = useRef(0)
  const routingStart = useRef(false)
  // The message being routed, drawn as the thread it starts while a project is chosen.
  const [routing, setRouting] = useState<{
    text: string
    status: string
    sentAt: number
    attachments?: string[]
  } | null>(null)
  // Auto also weighs projects on the other online hosts; a prompt that needs several projects is reviewed as a list,
  // kept on the phone until it is started or cancelled.
  const others = otherHostTargets(selected, computers, projects)
  const activeScope = useRef({ host: selected, project: projectId })
  activeScope.current = { host: selected, project: projectId }
  const draftContext = params.computer === selected && openedProject === projectId ? params.draftContext : undefined
  const composerKey = newComposerKey(selected, projectId, draftContext)
  const choiceKey = `${composerKey}:workspace`
  const choice = readWorkspaceChoice(store.drafts[choiceKey])
  const manualMode = choice.mode
  const workspaceId = choice.workspaceId
  const chooseWorkspace = (choice: WorkspaceChoice) => {
    store.setDraft(choiceKey, JSON.stringify({ version: 1, ...choice }))
  }
  const catalog = useWorkspaces(selected, !!projectId && projectId !== STANDALONE)
  const workspaces = projectId && projectId !== STANDALONE ? projectWorkspaces(selected, projectId, catalog.rows) : []
  const existingWorkspace = workspaces.find((workspace) => workspace.id === workspaceId)
  const [renamingWorkspace, setRenamingWorkspace] = useState<{
    host: string
    project: string | null
    workspace: { id: string; name: string }
  } | null>(null)
  useEffect(() => {
    setRenamingWorkspace((current) =>
      current && (current.host !== selected || current.project !== projectId) ? null : current,
    )
  }, [selected, projectId])
  const optionsKey = JSON.stringify([selected, projectId])
  const [optionsState, setOptionsState] = useState<{
    key: string
    value: ReturnType<RamuMethods['tasks.workspaceOptions']> | null
    error: string
  }>({ key: optionsKey, value: null, error: '' })
  const workspaceOptions = optionsState.key === optionsKey ? optionsState.value : null
  const optionsError = optionsState.key === optionsKey ? optionsState.error : ''
  const workspaceDefaults = store.appPreferences[selected]
  useEffect(() => {
    let current = true
    let generation = 0
    setOptionsState((current) => (current.key === optionsKey ? current : { key: optionsKey, value: null, error: '' }))
    if (!projectId || projectId === STANDALONE || offline) return
    const read = () => {
      const request = ++generation
      void storeRef.current
        .invoke(selected, 'tasks.workspaceOptions', projectId.slice(projectId.indexOf(':') + 1))
        .then(
          (value) => {
            if (current && request === generation) setOptionsState({ key: optionsKey, value, error: '' })
          },
          (error) => {
            if (current && request === generation)
              setOptionsState({
                key: optionsKey,
                value: null,
                error: String(error instanceof Error ? error.message : error),
              })
          },
        )
    }
    read()
    const off = storeRef.current.subscribe(selected, (...[channel]) => {
      if (channel === 'workspace:changed' || channel === 'settings:changed') read()
    })
    return () => {
      current = false
      off()
    }
  }, [
    selected,
    projectId,
    optionsKey,
    offline,
    workspaceDefaults?.defaultCheckoutMode,
    workspaceDefaults?.worktreeBranchNaming,
    workspaceDefaults?.worktreeBranchPrefix,
    workspaceDefaults?.worktreeBranchInstructions,
  ])
  const resolution = resolveCheckoutMode({
    defaultMode:
      workspaceOptions?.defaultCheckoutMode ?? store.appPreferences[selected]?.defaultCheckoutMode ?? 'current',
    manual: manualMode,
    workspaceId,
    projectFree: projectId === STANDALONE,
    worktreeUnavailable: workspaceOptions?.worktreeUnavailable,
  })
  const mode = resolution.mode
  // This phone has not read the host's default, so a thread written while it is away works where the host says then.
  const defaultUnknown =
    offline &&
    projectId !== STANDALONE &&
    !workspaceId &&
    manualMode === null &&
    !workspaceDefaults &&
    !workspaceOptions
  const busy =
    projectId && projectId !== STANDALONE
      ? checkoutBusyNote(
          checkoutBusyForDefault({
            resolution,
            projectId,
            threads: store.chats.filter((chat) => chat.computerId === selected),
            worktreeUnavailable: workspaceOptions?.worktreeUnavailable,
            leftChanges: (chat) => !!workspaceOptions?.uncommittedThreads?.includes(chat.taskId),
          }),
        )
      : null
  const busyNote = busy ? say(busy.text, busy.values) : null
  const pickWorktree = () => chooseWorkspace({ mode: 'worktree', branch: choice.branch })
  const draftText = store.drafts[composerKey] ?? ''
  const routeChoiceKey = `${composerKey}:routing-choice`
  const routeSnapshot = routingSnapshot(store.drafts, composerKey)
  const routePlace = useRef({ projectId, auto, selected })
  // A pending routing answer belongs to the exact message, destination and host it was asked for.
  useEffect(() => {
    const stale = routeStale(routePlace.current, { projectId, auto, selected }, routingStart.current)
    routePlace.current = { projectId, auto, selected }
    if (stale) routeRevision.current++
    const restored =
      auto && !projectId
        ? readRouteChoice(
            store.drafts[routeChoiceKey],
            routeSnapshot,
            list.map((project) => project.id.slice(project.id.indexOf(':') + 1)),
          )
        : null
    pending.current = restored
    setChoices(restored?.candidates ?? null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [routeSnapshot, projectId, auto, selected] by design; the values it reads beyond these are current as of that run
  }, [routeSnapshot, projectId, auto, selected])
  const branchTitle = draftText.split('\n')[0]!.slice(0, 60) || 'Discuss attachments'
  const namingIntent = {
    strategy: workspaceOptions?.branchNaming ?? workspaceDefaults?.worktreeBranchNaming ?? 'fixed',
    instructions: workspaceOptions?.branchInstructions ?? workspaceDefaults?.worktreeBranchInstructions ?? '',
    prompt: draftText.slice(0, 6000),
  }
  const branchPrefix = workspaceOptions?.branchPrefix ?? workspaceDefaults?.worktreeBranchPrefix ?? 'ramu/'
  const branchChoice = currentBranchChoice(choice.branch, branchTitle, namingIntent)
  const reviewKey = JSON.stringify([selected, projectId, branchTitle, namingIntent, branchPrefix, branchChoice])
  const [reviewed, setReviewed] = useState<{ key: string; plan: WorktreePlanEntry[] } | null>(null)
  type Picker = 'project' | 'mode' | 'host' | 'choice' | 'issue' | null
  // A project's menu, opened from its row in the picker: new thread, files, terminal, rename and the rest.
  const [projectMenu, setProjectMenu] = useState<MobileProject | null>(null)
  const [picker, setPickerState] = useState<Picker>(() =>
    opensOnComposer({ project: openedProject, auto, offline, projects: list.length }) ? null : 'project',
  )
  // The picker the screen opened on is only a default until someone chooses it.
  const pickerChosen = useRef(false)
  const setPicker = (next: Picker) => {
    pickerChosen.current = true
    if (next) Keyboard.dismiss()
    setPickerState(next)
  }
  // The tab mounts before its host connects, so Auto's composer becomes reachable only once the host and projects load.
  const composerReady = opensOnComposer({ project: openedProject, auto, offline, projects: list.length })
  useEffect(() => {
    if (composerReady && !pickerChosen.current) setPickerState((current) => (current === 'project' ? null : current))
  }, [composerReady])
  useEffect(() => {
    if (choices?.length) {
      Keyboard.dismiss()
      setPickerState('choice')
    }
  }, [choices])
  // Starts on the computer's default model step (Settings › Models), like the desktop; a pick here overrides it.
  const preset = store.defaults[selected]
  const agentDraft = useAgentDraft(selected, projectId, composerKey, preset ?? DEFAULT_AGENT_SETTINGS, !!preset)
  const asModelChoice = (value: AgentSettings): ModelChoice => ({
    provider: value.provider,
    model: value.model,
    effort: value.effort ?? '',
    settings: {
      access: value.access,
      autoFallback: value.autoFallback,
      serviceTier: value.serviceTier,
      accountId: value.accountId,
    },
  })
  const model = asModelChoice(agentDraft.settings)
  const chooseModel = (next: ModelChoice) =>
    agentDraft.change({
      ...agentDraft.settings,
      // Cleared before the choice, which may name a login of the new provider.
      ...(next.provider !== model.provider ? { accountId: undefined, serviceTier: 'standard' as const } : {}),
      ...next.settings,
      provider: next.provider,
      model: next.model,
      effort: (next.effort || null) as AgentSettings['effort'],
    })
  // A model handed over by a notice is chosen once, then leaves the route like a quote does.
  useEffect(() => {
    const provider = AGENT_PROVIDERS.find((entry) => entry === params.provider)
    if (!provider || !params.model) return
    chooseModel({ provider, model: params.model, effort: '' })
    router.setParams({ provider: undefined, model: undefined })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when a model is handed over; the router is stable
  }, [params.provider, params.model])
  const project = list.find((p) => p.id === projectId)
  const rawId = (id: string) => id.slice(id.indexOf(':') + 1)
  // As on the desktop: a project's open issues can start the thread; its text fills the box, and the thread is linked
  // to the issue once the host makes it, so its pull request closes it. They are read only when the picker opens.
  const [issues, setIssues] = useState<(IssueSummary & { repoId: string; repoName: string })[] | null>(null)
  const [issue, setIssue] = useState<IssueLink | null>(null)
  // Repositories with more open issues than the picker lists.
  const [truncatedIssues, setTruncatedIssues] = useState<string[]>([])
  const issueProject = project && project.kind !== 'workspace' && !offline ? rawId(project.id) : null
  useEffect(() => {
    setIssues(null)
    setIssue(null)
  }, [selected, issueProject])
  const openIssues = async () => {
    setPicker('issue')
    if (!issueProject || issues) return
    const repos = await store.invoke(selected, 'repos.list', issueProject).catch(() => [])
    const lists = await Promise.all(
      repos.map((repo) =>
        store
          .invoke(selected, 'forge.issueChoices', repo.id, '')
          // A host from before `forge.issueChoices` lists the issues alone.
          .catch(() =>
            store.invoke(selected, 'forge.issues', repo.id, '').then((found) => ({ issues: found, truncated: false })),
          )
          .then((found) => ({
            issues: found.issues.map((entry) => ({ ...entry, repoId: repo.id, repoName: repo.name })),
            truncated: found.truncated ? [repo.name] : [],
          }))
          .catch(() => ({ issues: [], truncated: [] })),
      ),
    )
    setTruncatedIssues(lists.flatMap((list) => list.truncated))
    setIssues(lists.flatMap((list) => list.issues))
  }
  const [trackedIssue, setTrackedIssue] = useState<string | null>(null)
  useEffect(() => {
    const asked = params.issue
    if (!asked) return
    router.setParams({ issue: undefined })
    void storeRef.current
      .invoke(selected, 'issues.brief', asked)
      .then((brief) => {
        setIssue(null)
        setTrackedIssue(asked)
        setQuoted((current) => ({ text: brief.prompt, n: (current?.n ?? 0) + 1 }))
      })
      .catch((error: unknown) =>
        Alert.alert(say('Start from an issue'), error instanceof Error ? error.message : String(error)),
      )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [params.issue] by design; the router is stable
  }, [params.issue])
  // A `ramu://new` link's prompt goes into the box once, above whatever was being written there, and leaves the route
  // as a quote does. A link that reaches this screen already open also moves it to the project it names.
  useEffect(() => {
    if (params.prompt === undefined) return
    router.setParams({ prompt: undefined })
    const { prompt } = promptLinkFrom({ prompt: params.prompt })
    const target = openedProject ?? projectId
    if (openedProject && openedProject !== projectId) {
      setProjectId(openedProject)
      setAuto(false)
      setStartingNew(false)
      setPickerState(null)
    }
    if (!prompt) return
    const draft = storeRef.current.drafts[newComposerKey(selected, target, draftContext)] ?? ''
    setQuoted((current) => ({ text: prefillPrompt(draft, prompt), n: (current?.n ?? 0) + 1 }))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [params.prompt] by design; the router is stable
  }, [params.prompt])
  const pickIssue = async (picked: NonNullable<typeof issues>[number] | null) => {
    setTrackedIssue(null)
    setPicker(null)
    if (!picked) return setIssue(null)
    try {
      const details = await store.invoke(selected, 'forge.issue', picked.repoId, picked.number)
      setIssue(details.link)
      setQuoted((current) => ({ text: details.prompt, n: (current?.n ?? 0) + 1 }))
    } catch (error) {
      Alert.alert(say('Start from an issue'), error instanceof Error ? error.message : String(error))
    }
  }
  const hasProjects = list.some((p) => rawId(p.id) !== STANDALONE)
  type Send = Parameters<NonNullable<React.ComponentProps<typeof Composer>['onSend']>>
  /** A project on another online host: the thread starts there, as it would here, and opens. Text only. */
  /**
   * A message that waited on "Choose a project" went back into the box while the sheet was open. Once the thread has
   * started from the sheet it leaves the box, so it is not there to be sent a second time.
   */
  const clearChosen = () => {
    const asked = pending.current?.text
    pending.current = null
    const drafts = storeRef.current.drafts
    if (asked === undefined || (drafts[composerKey] ?? '') !== asked) return
    storeRef.current.clearComposerDraft(composerKey, {
      text: asked,
      attachments: drafts[`${composerKey}:attachments`] ?? '[]',
      context: drafts[`${composerKey}:context`] ?? '[]',
      mentions: drafts[`${composerKey}:mentions`] ?? '[]',
    })
  }
  /** The host the project is being made ready on (checked, then cloned when missing); one at a time. */
  const [preparingHost, setPreparingHost] = useState<string | null>(null)
  /** The project's id on `computer`, cloned there first when needed; null with the reason shown. */
  const bringProjectHere = async (computer: { id: string; name: string }, current: MobileProject) => {
    setPreparingHost(computer.id)
    try {
      const outcome = await prepareRunOn(
        (host, method, ...args) =>
          (storeRef.current.invoke as (host: string, method: string, ...args: unknown[]) => Promise<unknown>)(
            host,
            method,
            ...args,
          ),
        {
          from: current.computerId,
          project: { id: rawId(current.id), repository: current.repository ?? null },
          target: computer.id,
          provider: agentDraft.settings.provider,
          cloneId: `runon-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
        },
      )
      if (outcome.kind === 'ready') {
        await storeRef.current.refresh(computer.id, true)
        return `${computer.id}:${outcome.projectId}`
      }
      Alert.alert(
        computer.name,
        outcome.kind === 'missing-provider'
          ? outcome.installCommand
            ? say('{agent} is not installed on {host}. Install it there with: {command}', {
                agent: providerName(outcome.provider),
                host: computer.name,
                command: outcome.installCommand,
              })
            : say('{agent} is not installed on {host}. Install it there, then try again.', {
                agent: providerName(outcome.provider),
                host: computer.name,
              })
          : say('{project} has no remote to clone it from, so it can’t run on {host}. Push it to a Git server first.', {
              project: current.name,
              host: computer.name,
            }),
      )
      return null
    } catch (error) {
      Alert.alert(computer.name, error instanceof Error ? error.message : String(error))
      return null
    } finally {
      setPreparingHost(null)
    }
  }
  /** A start from the sheet that failed says why before the sheet comes back, instead of only reopening. */
  const choiceFailed = (error: unknown) => {
    Alert.alert(say('Could not send'), error instanceof Error ? error.message : String(error))
    setPicker('choice')
  }
  const startElsewhere = async (id: string, text: string, settings: AgentSettings) => {
    const target = others.targets.get(id)
    if (!target) throw new Error(say('That host is no longer online.'))
    const started = await storeRef.current.invoke(
      target.computerId,
      'threads.startInProject',
      {
        projectId: target.projectId,
        title: text.trim().split('\n')[0]!.slice(0, 80) || say('New thread'),
        prompt: text,
      },
      settings,
    )
    if (started.error || !started.taskId) throw new Error(started.error || say('The thread did not start.'))
    setPicker(null)
    const drafts = storeRef.current.drafts
    if ((drafts[composerKey] ?? '') === text) {
      storeRef.current.clearComposerDraft(composerKey, {
        text,
        attachments: drafts[`${composerKey}:attachments`] ?? '[]',
        context: drafts[`${composerKey}:context`] ?? '[]',
        mentions: drafts[`${composerKey}:mentions`] ?? '[]',
      })
      agentDraft.consume()
    }
    await storeRef.current.refresh(target.computerId, true)
    router.replace({
      pathname: '/chat/[id]',
      params: { id: storeRef.current.resolveChat(target.computerId, started.taskId) },
    })
  }
  /**
   * Threads Choose for me starts by itself: one in each project of a request that spans several (each told its part and
   * that the others have their own), or one in a project it just made. The first one opens.
   */
  const startInPlaces = async (
    places: { computerId: string; projectId: string; name: string }[],
    text: string,
    settings: AgentSettings,
  ) => {
    const title = text.trim().split('\n')[0]!.slice(0, 80) || say('New thread')
    const started: { computerId: string; taskId: string }[] = []
    for (const [index, place] of places.entries()) {
      setRouting((current) => current && { ...current, status: say('Starting in {0}…', { 0: place.name }) })
      const others = places.filter((_, other) => other !== index).map((other) => other.name)
      const result = await storeRef.current.invoke(
        place.computerId,
        'threads.startInProject',
        { projectId: place.projectId, title, prompt: others.length ? partPrompt(text, place.name, others) : text },
        settings,
      )
      if (result.error || !result.taskId) throw new Error(result.error || say('The thread did not start.'))
      started.push({ computerId: place.computerId, taskId: result.taskId })
    }
    setPicker(null)
    setChoices(null)
    storeRef.current.setDraft(routeChoiceKey, '')
    const drafts = storeRef.current.drafts
    if ((drafts[composerKey] ?? '') === text) {
      storeRef.current.clearComposerDraft(composerKey, {
        text,
        attachments: drafts[`${composerKey}:attachments`] ?? '[]',
        context: drafts[`${composerKey}:context`] ?? '[]',
        mentions: drafts[`${composerKey}:mentions`] ?? '[]',
      })
      agentDraft.consume()
    }
    const first = started[0]!
    await storeRef.current.refresh(first.computerId, true)
    router.replace({
      pathname: '/chat/[id]',
      params: { id: storeRef.current.resolveChat(first.computerId, first.taskId) },
    })
  }
  /** Opens the thread just started, in this screen's place: it draws the first message where this screen left it. */
  const openThread = (id: string, started: ThreadArrival) => {
    router.replace({ pathname: '/chat/[id]', params: { id, started } })
  }
  /** Routes the first message, then starts the thread in the chosen project, or asks when no single project fits. */
  const startInAuto = async (
    text: string,
    attachments: Send[2],
    context: Send[3],
    destination?: string,
  ): Promise<void | false> => {
    if (routingStart.current) return false
    routingStart.current = true
    try {
      // Away, the host chooses once it is back, as a thread waiting on the desktop does. A project picked since is kept.
      if (offline && !destination) {
        const verified = await agentDraft.verify()
        const id = await createChat({
          computerId: selected,
          projectId: STANDALONE,
          later: 'project',
          text,
          mode: 'current',
          workspaceId: undefined,
          attachments,
          context,
          ...asModelChoice(verified),
        })
        if (storeRef.current.drafts[composerKey] === text) agentDraft.consume()
        openThread(id, 'rise')
        return
      }
      setRouting({ text, status: say('Choosing a project…'), sentAt: Date.now(), attachments })
      const revision = ++routeRevision.current
      const verified = await agentDraft.verify()
      if (revision !== routeRevision.current)
        throw new Error(say('The message changed while choosing a project. Send again.'))
      let raw = destination
      // What the agent is sent: the person's own words, unless Choose for me asks it to make a project first.
      let agentText = text
      if (!raw) {
        const outcome = await storeRef.current.invoke(selected, 'projects.route', text, verified, {
          others: others.candidates,
          localHost: computers.find((x) => x.id === selected)?.name,
        })
        if (revision !== routeRevision.current)
          throw new Error(say('The message changed while choosing a project. Send again.'))
        if (outcome.kind === 'resolved' && others.targets.has(outcome.projectId)) {
          await startElsewhere(outcome.projectId, text, verified)
          return
        }
        if (outcome.kind === 'several') {
          const places = outcome.parts.map(({ projectId }) => {
            const remote = others.targets.get(projectId)
            const local = list.find((p) => rawId(p.id) === projectId)
            if (remote) return { computerId: remote.computerId, projectId: remote.projectId, name: remote.name }
            if (local) return { computerId: selected, projectId, name: local.name }
            throw new Error(say('That project is no longer available. Choose a project.'))
          })
          await startInPlaces(places, text, verified)
          return
        }
        if (outcome.kind === 'new') {
          // Work that needs its own project starts with no project and asks the agent to make it, so the agent
          // settles the name and stack with the person and a misread request leaves no empty folder behind.
          raw = STANDALONE
          if (outcome.name)
            agentText = say('Start a new project named {0}, with the stack you recommend: {1}', {
              0: outcome.name,
              1: text,
            })
        } else if (outcome.kind === 'resolved') {
          raw = outcome.projectId
          const name = list.find((p) => rawId(p.id) === raw)?.name ?? ''
          setRouting((current) => current && { ...current, status: say('Starting in {0}…', { 0: name }) })
        } else {
          // With no projects yet there is nothing to weigh; No project is offered first and the person decides.
          setSuggestNew(outcome.kind === 'unavailable' && outcome.reason === 'no-projects')
          const candidates =
            outcome.kind === 'ambiguous'
              ? outcome.candidates
              : list.filter((p) => rawId(p.id) !== STANDALONE).map((p) => ({ projectId: rawId(p.id), reason: '' }))
          pending.current = { text, attachments, context }
          setChoices(candidates)
          storeRef.current.setDraft(
            routeChoiceKey,
            encodeRouteChoice({
              draft: routingSnapshot(storeRef.current.drafts, composerKey),
              text,
              attachments: attachments ?? [],
              context: context ?? [],
              candidates,
            }),
          )
          setPicker('choice')
          return false
        }
      }
      if (raw === STANDALONE) {
        // No project: nothing to check out and no project defaults, as when No project is picked by hand.
        const id = await createChat({
          computerId: selected,
          projectId: STANDALONE,
          text: agentText,
          mode: 'current',
          workspaceId: undefined,
          attachments,
          context,
          ...asModelChoice(verified),
        })
        setChoices(null)
        clearChosen()
        storeRef.current.setDraft(routeChoiceKey, '')
        if (storeRef.current.drafts[composerKey] === text) agentDraft.consume()
        openThread(id, 'shown')
        return
      }
      const destinationProject = list.find((p) => rawId(p.id) === raw)
      if (!destinationProject) throw new Error(say('That project is no longer available. Choose a project.'))
      // The destination's repository model defaults apply as if the project had been picked by hand.
      const base = preset ?? DEFAULT_AGENT_SETTINGS
      const destinationDefaults = agentDraft.choice.selection
        ? undefined
        : await storeRef.current.invoke(selected, 'tasks.agentDefaults', raw, base.provider)
      const routed = routedAgentSettings(base, destinationDefaults, agentDraft.choice)
      if (!routed) {
        // Stay in Auto so the draft remains visible; a model chosen here then wins over the project default.
        throw new Error(
          say("{0}'s model default can't be used. Choose a model, then send again.", { 0: destinationProject.name }),
        )
      }
      const sendModel = asModelChoice(routed)
      const options = await storeRef.current.invoke(selected, 'tasks.workspaceOptions', raw)
      const checkout = resolveCheckoutMode({
        defaultMode: options.defaultCheckoutMode ?? 'current',
        manual: null,
        workspaceId: null,
        projectFree: false,
        worktreeUnavailable: options.worktreeUnavailable,
      })
      if (checkout.blocked) throw new Error(checkout.reason ?? say('Worktree unavailable'))
      const intent = {
        strategy: options.branchNaming ?? 'fixed',
        instructions: options.branchInstructions ?? '',
        prompt: text.slice(0, 6000),
      }
      const branch = currentBranchChoice(undefined, text.split('\n')[0]!.slice(0, 60) || 'Discuss attachments', intent)
      if (checkout.mode === 'worktree' && branch && !validBranchName(branch.name)) throw new Error(t.branchNameInvalid)
      if (revision !== routeRevision.current)
        throw new Error(say('The message changed while choosing a project. Send again.'))
      const id = await createChat({
        computerId: selected,
        projectId: destinationProject.id,
        text,
        mode: checkout.mode,
        // The project-free draft's workspace belongs to another scope; routed threads use the destination default.
        workspaceId: undefined,
        branchNaming: intent,
        branchChoice: branch,
        branchPrefix: options.branchPrefix ?? 'ramu/',
        attachments,
        context,
        ...sendModel,
      })
      setChoices(null)
      clearChosen()
      storeRef.current.setDraft(routeChoiceKey, '')
      if (storeRef.current.drafts[composerKey] === text) agentDraft.consume()
      openThread(id, 'shown')
    } finally {
      routingStart.current = false
      setRouting(null)
    }
  }
  const pc = computers.find((x) => x.id === selected)
  const choiceLabels = routingChoiceLabels([
    ...list.map((p) => ({ id: rawId(p.id), name: p.name, host: pc?.name ?? selected, root: p.root })),
    ...[...others.targets].map(([id, target]) => ({
      id,
      name: target.name,
      host: target.hostName,
      root: null,
    })),
  ])

  const projectPicker = (
    <>
      {computers.length > 1 ? (
        <Row onPress={() => setPicker('host')}>
          <Monitor size={17} color={c.text2} />
          <T numberOfLines={1}>{pc?.name ?? t.computers}</T>
          <ChevronDown size={14} color={c.text2} />
        </Row>
      ) : null}
      <Row
        onPress={() => {
          setProjectId(null)
          setAuto(true)
          setStartingNew(false)
          store.setDraft(routingSelectionKey(selected), JSON.stringify({ version: 1, auto: true, projectId: null }))
          setPicker(null)
        }}
      >
        {/* Choose for me is a choice, not a folder: the same sparkle as the project menu's names for it. */}
        <Sparkles size={17} color={c.text2} />
        <View style={{ flex: 1 }}>
          <T weight="500">{translate(store.language, 'Choose for me')}</T>
          <T size={font.caption} tone="text2">
            {translate(store.language, 'Ramu picks one or more projects, or makes a new one, from your first message')}
          </T>
        </View>
        {auto && projectId === null ? <Check size={16} color={c.accent} /> : null}
      </Row>
      {list.map((p) => (
        <Row
          key={p.id}
          onPress={() => {
            setProjectId(p.id)
            setAuto(false)
            setStartingNew(false)
            store.setDraft(routingSelectionKey(selected), JSON.stringify({ version: 1, auto: false, projectId: p.id }))
            setPicker(null)
          }}
        >
          <ProjectIcon project={p} size={28} />
          <View style={{ flex: 1 }}>
            <T weight="500">{p.name}</T>
            <T size={font.caption} tone="text2">
              {p.root}
            </T>
          </View>
          {p.id === projectId ? <Check size={16} color={c.accent} /> : null}
          <IconButton
            icon={Ellipsis}
            label={`${t.projectActions} · ${p.name}`}
            size={32}
            tone="text2"
            onPress={() => {
              tap()
              setProjectMenu(p)
            }}
          />
        </Row>
      ))}
      <Row
        onPress={() => {
          setProjectId(STANDALONE)
          setAuto(false)
          setStartingNew(true)
          store.setDraft(
            routingSelectionKey(selected),
            JSON.stringify({ version: 1, auto: false, projectId: STANDALONE, startsNew: true }),
          )
          setPicker(null)
        }}
      >
        <Sparkles size={17} color={c.text2} />
        <View style={{ flex: 1 }}>
          <T weight="500">{say(hasProjects ? 'New project' : 'Start something new')}</T>
          <T size={font.caption} tone="text2">
            {say('Create a project for it and continue there')}
          </T>
        </View>
        {startingNew ? <Check size={16} color={c.accent} /> : null}
      </Row>
      <Row
        onPress={() => {
          setPicker(null)
          store.select(selected)
          router.push('/folders')
        }}
      >
        <Monitor size={17} color={c.text2} />
        <T tone="text2">{say('Add a folder on {0}…', { 0: pc?.name ?? '' })}</T>
      </Row>
      {/* Work outside every project is the rare case, so it comes last. */}
      <Row
        onPress={() => {
          setProjectId(STANDALONE)
          setAuto(false)
          setStartingNew(false)
          store.setDraft(
            routingSelectionKey(selected),
            JSON.stringify({ version: 1, auto: false, projectId: STANDALONE }),
          )
          setPicker(null)
        }}
      >
        <MessageCircle size={17} color={c.text2} />
        <View style={{ flex: 1 }}>
          <T weight="500">{say('Standalone')}</T>
          <T size={font.caption} tone="text2">
            {say('No project folder')}
          </T>
        </View>
        {projectId === STANDALONE && !startingNew ? <Check size={16} color={c.accent} /> : null}
      </Row>
    </>
  )

  return (
    <Screen bg="window" scrollable={false}>
      <Header
        back={picker === 'project'}
        left={
          picker !== 'project' ? (
            <HeaderButton
              icon={ChevronLeft}
              systemIcon="chevron.left"
              actionId="new-thread-back"
              label={say('Back to projects')}
              onPress={() => setPicker('project')}
            />
          ) : undefined
        }
        right={
          // Android's up arrow already leaves the screen; a second Close beside it is not how Material bars read.
          Platform.OS === 'android' && picker === 'project' ? undefined : (
            <HeaderButton
              icon={X}
              systemIcon="xmark"
              actionId="new-thread-close"
              label={say('Close')}
              onPress={() => {
                Keyboard.dismiss()
                goBackOrHome(router)
              }}
            />
          )
        }
        scrollEdge={picker === 'project'}
        align="center"
        title={picker === 'project' ? say('Choose a project') : t.newChat}
      />
      {picker === 'project' ? (
        <PageScrollView
          style={{ flex: 1 }}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, space.l) }}
        >
          {projectPicker}
        </PageScrollView>
      ) : null}
      {projectMenu ? <ProjectActionsSheet project={projectMenu} open onClose={() => setProjectMenu(null)} /> : null}
      <KeyboardPadding style={{ flex: 1, display: picker === 'project' ? 'none' : 'flex' }}>
        {/* Nothing here scrolls: the hero simply centers in the space above the composer. */}
        {routing ? (
          // Laid out as the thread draws its first message (the list's padding and header gap, the day label, the bubble
          // and the status line under it), so the thread that opens in this screen's place shows it where it already is.
          <ScrollView
            style={{ flex: 1 }}
            scrollEnabled={false}
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={{ padding: space.l }}
          >
            <View style={{ paddingBottom: space.m }} />
            <SentArrive identity={`routing:${routing.sentAt}`} start>
              <ChatDateLabel date={formatChatDate(routing.sentAt, Date.now(), store.language)} />
              {routing.text || routing.attachments?.length ? (
                <View style={SENT_ROW}>
                  <SentBubble text={routing.text} files={attachmentsOf(routing.attachments)} computerId={pc?.id} />
                </View>
              ) : null}
            </SentArrive>
            <View style={{ paddingTop: space.m }}>
              <View
                accessibilityRole="text"
                accessibilityLiveRegion="polite"
                style={{ height: 24, justifyContent: 'center' }}
              >
                <Shimmer size={font.control}>{routing.status}</Shimmer>
              </View>
            </View>
          </ScrollView>
        ) : (
          <View style={{ flex: 1, justifyContent: 'center', padding: space.l }}>
            {/* The desktop's start screen: who you talk to (Ramu, or the project's mark) over the same question, centred. One size with the
                keyboard up or down: only its place moves, with the space the keyboard leaves, so nothing flickers. */}
            <View style={{ alignItems: 'center', gap: space.s }}>
              <View style={{ marginBottom: space.s }}>
                {!startingNew && project ? (
                  <ProjectIcon project={project} size={48} />
                ) : (
                  <StartMark mark={startMark({ kind: 'thread', project: startingNew ? null : (project ?? null) })} />
                )}
              </View>
              <T size={font.hero} weight="600" style={{ letterSpacing: -0.5, textAlign: 'center' }}>
                {startingNew
                  ? say('Start something new')
                  : project
                    ? say('What needs doing in {0}?', { 0: project.name })
                    : say('What needs doing?')}
              </T>
              {busyNote ? (
                <Pressable accessibilityRole="button" onPress={pickWorktree} style={{ paddingTop: space.xs }}>
                  <T tone="text2" style={{ textAlign: 'center' }}>
                    {busyNote} <T tone="accent">{say('Use a new worktree')}</T>
                  </T>
                </Pressable>
              ) : null}
            </View>
          </View>
        )}
        <ReadableColumn style={{ paddingBottom: Math.max(insets.bottom, space.s) }}>
          <Composer
            key={composerKey}
            running={false}
            restore={quoted}
            autoFocus={picker === null && (projectId !== null || auto)}
            header={
              <>
                {computers.length > 1 && (
                  <TrayButton icon={Monitor} label={pc?.name ?? t.computers} onPress={() => setPicker('host')} />
                )}
                <TrayButton
                  prompt={projectId === null && !auto}
                  icon={
                    project
                      ? project.kind === 'workspace'
                        ? Folder
                        : FolderGit2
                      : startingNew
                        ? Sparkles
                        : projectId === STANDALONE
                          ? MessageCircle
                          : Folder
                  }
                  label={
                    project?.name ??
                    (startingNew
                      ? say('New project')
                      : projectId === STANDALONE
                        ? say('Standalone')
                        : auto
                          ? say('Choose for me')
                          : say('Choose a project'))
                  }
                  onPress={() => setPicker(choices?.length ? 'choice' : 'project')}
                />
                {project ? (
                  <TrayButton
                    icon={GitBranch}
                    label={
                      workspaceId
                        ? (existingWorkspace?.name ?? choice.name ?? t.existingWorkspace)
                        : mode === 'current'
                          ? t.currentCheckout
                          : t.isolatedWorktree
                    }
                    onPress={() => setPicker('mode')}
                  />
                ) : null}
                {issueProject ? (
                  <TrayButton
                    icon={CircleDot}
                    label={issue ? `#${issue.number}` : say('Start from an issue')}
                    onPress={() => void openIssues()}
                  />
                ) : null}
              </>
            }
            draftKey={composerKey}
            computerId={selected}
            scope={
              projectId && projectId !== STANDALONE
                ? workspaceId
                  ? `worktree:${workspaceId}`
                  : `project:${projectId.slice(projectId.indexOf(':') + 1)}`
                : undefined
            }
            offline={offline}
            placeholder={
              offline
                ? pc?.name
                  ? say('What should the agent do? Sends when {0} is back', { 0: pc.name })
                  : say('What should the agent do? Sends when the host is back')
                : startingNew
                  ? say('Describe what to build')
                  : t.newPlaceholder
            }
            model={model}
            onModel={chooseModel}
            onSend={async (text, _mode, attachments, context) => {
              if (projectId === null && auto) return startInAuto(text, attachments, context)
              if (projectId === null) {
                setPicker('project')
                throw new Error(say('Choose a project first.'))
              }
              if (workspaceId && !offline && !existingWorkspace) throw new Error(t.workspaceUnavailable)
              if (resolution.blocked) throw new Error(resolution.reason ?? say('Worktree unavailable'))
              if (!offline && !workspaceId && projectId !== STANDALONE && !workspaceOptions && manualMode !== 'current')
                throw new Error(optionsError ? t.workspaceSettingsFailed : t.loadingWorkspaces)
              const sendIntent = { ...namingIntent, prompt: text.slice(0, 6000) }
              const sendChoice = currentBranchChoice(
                choice.branch,
                text.split('\n')[0]!.slice(0, 60) || 'Discuss attachments',
                sendIntent,
              )
              if (mode === 'worktree' && !workspaceId && sendChoice && !validBranchName(sendChoice.name)) {
                setPicker('mode')
                throw new Error(t.branchNameInvalid)
              }
              const sendModel = asModelChoice(await agentDraft.verify())
              const id = await createChat({
                computerId: selected,
                projectId,
                ...(defaultUnknown ? { later: 'checkout' as const } : {}),
                // The agent reads this as the request to make a project; the person sees the same words in the thread.
                text: startingNew ? say('Start a new project: {0}', { 0: text.trim() }) : text,
                mode,
                workspaceId,
                branchNaming: sendIntent,
                branchChoice: sendChoice,
                reviewedPlan:
                  reviewed?.key ===
                  JSON.stringify([
                    selected,
                    projectId,
                    text.split('\n')[0]!.slice(0, 60) || 'Discuss attachments',
                    sendIntent,
                    branchPrefix,
                    sendChoice,
                  ])
                    ? reviewed.plan
                    : undefined,
                branchPrefix,
                attachments,
                context,
                ...(issue ? { issue } : {}),
                ...(trackedIssue ? { trackedIssue } : {}),
                ...sendModel,
              })
              // The compose tab keeps this screen: the issue belongs to the thread just started, not the next one.
              setIssue(null)
              setTrackedIssue(null)
              if (storeRef.current.drafts[composerKey] === text) agentDraft.consume()
              if (startingNew) {
                setStartingNew(false)
                store.setDraft(
                  routingSelectionKey(selected),
                  JSON.stringify({ version: 1, auto: false, projectId: STANDALONE }),
                )
              }
              openThread(id, 'rise')
            }}
          />
        </ReadableColumn>
      </KeyboardPadding>

      <Sheet open={picker === 'issue'} onClose={() => setPicker(null)} title={say('Start from an issue')}>
        <SheetGroup>
          <SheetOption icon={X} title={say('No issue')} selected={!issue} onPress={() => void pickIssue(null)} />
          {issues === null ? <ListSkeleton rows={3} /> : null}
          {issues?.length === 0 ? (
            <T tone="text2" style={{ padding: space.m }}>
              {say('No open issues')}
            </T>
          ) : null}
          {(issues ?? []).map((entry) => (
            <SheetOption
              key={`${entry.repoId}:${entry.number}`}
              icon={CircleDot}
              title={`#${entry.number} ${entry.title}`}
              help={new Set((issues ?? []).map((other) => other.repoId)).size > 1 ? entry.repoName : undefined}
              selected={issue?.repoId === entry.repoId && issue.number === entry.number}
              onPress={() => void pickIssue(entry)}
            />
          ))}
          {issues?.length && truncatedIssues.length ? (
            <T size={font.caption} tone="text2" style={{ padding: space.m }}>
              {say('Showing the {0} most recently updated open issues of {1}', {
                0: String(ISSUE_CHOICES),
                1: truncatedIssues.join(', '),
              })}
            </T>
          ) : null}
        </SheetGroup>
      </Sheet>
      <Sheet open={picker === 'host'} onClose={() => setPicker(null)} title={t.computers}>
        <SheetGroup>
          {computers.map((computer) => (
            <SheetOption
              key={computer.id}
              icon={Monitor}
              title={computer.name}
              help={
                preparingHost === computer.id
                  ? say('Getting {project} ready there…', { project: project?.name ?? '' })
                  : t[computer.status]
              }
              selected={computer.id === selected}
              disabled={computer.status === 'revoked' || (!!preparingHost && preparingHost !== computer.id)}
              onPress={async () => {
                if (preparingHost) return
                if (computer.id !== selected) {
                  const choice = readRoutingSelection(
                    store.drafts,
                    computer.id,
                    projects.filter((project) => project.computerId === computer.id).map((project) => project.id),
                  )
                  // The same work on the other host: Auto and a new project mean the same everywhere, and a project is
                  // the one there with the same repository or name. Without one, that host's own last choice stands.
                  const same =
                    auto || startingNew
                      ? undefined
                      : sameProjectOn(
                          projects.find((project) => project.computerId === selected && project.id === projectId),
                          projects.filter((project) => project.computerId === computer.id),
                        )
                  // A connected host without the project gets a clone of it, so the thread runs there; one with no remote can't.
                  const current = auto || startingNew || same ? undefined : project
                  let brought: string | null = null
                  if (current?.repository && computer.status === 'online') {
                    brought = await bringProjectHere(computer, current)
                    if (!brought) return
                  }
                  setHost(computer.id)
                  if (auto || startingNew) {
                    setProjectId(null)
                    setAuto(auto)
                    setStartingNew(startingNew)
                  } else {
                    setProjectId(same?.id ?? brought ?? choice.projectId)
                    setAuto(same || brought ? false : choice.auto)
                    setStartingNew(same || brought ? false : choice.startsNew)
                  }
                }
                setPicker('project')
              }}
            />
          ))}
        </SheetGroup>
      </Sheet>
      <Sheet open={picker === 'choice'} onClose={() => setPicker(null)} title={say('Choose a project')}>
        <SheetGroup
          footer={say(
            choices?.some((choice) => choice.reason)
              ? 'More than one project could fit. Choose where to start.'
              : suggestNew
                ? 'This looks like something new. Choose where to start.'
                : 'No project matched. Choose where to start.',
          )}
        >
          {choices?.some((choice) => choice.reason) ? null : (
            <SheetOption
              icon={Sparkles}
              title={say('New project')}
              help={say('Create a project for it and continue there')}
              onPress={() => {
                const request = pending.current
                setPicker(null)
                // Starts in No project; the agent creates the project and continues there.
                if (request)
                  void startInAuto(
                    say('Start a new project: {0}', { 0: request.text.trim() }),
                    request.attachments as Send[2],
                    request.context as Send[3],
                    STANDALONE,
                  ).catch(choiceFailed)
              }}
            />
          )}
          {choices?.some((choice) => choice.reason) ? null : (
            <SheetOption
              icon={MessageCircle}
              title={say('Standalone')}
              help={
                suggestNew
                  ? say('Suggested · something new that needs no project yet')
                  : say('Something new that needs no project yet')
              }
              onPress={() => {
                const request = pending.current
                setPicker(null)
                if (request)
                  void startInAuto(
                    request.text,
                    request.attachments as Send[2],
                    request.context as Send[3],
                    STANDALONE,
                  ).catch(choiceFailed)
              }}
            />
          )}
          {choices?.map((choice) => {
            const match = list.find((p) => rawId(p.id) === choice.projectId)
            const remote = others.targets.get(choice.projectId)
            if (!match && remote)
              return (
                <SheetOption
                  key={choice.projectId}
                  icon={Folder}
                  title={choiceLabels.get(choice.projectId)?.label ?? remote.name}
                  help={choice.reason || undefined}
                  onPress={() => {
                    const request = pending.current
                    if (!request) return
                    void agentDraft
                      .verify()
                      .then((verified) => startElsewhere(choice.projectId, request.text, verified))
                      .catch((error) => Alert.alert(String(error instanceof Error ? error.message : error)))
                  }}
                />
              )
            if (!match) return null
            const label = choiceLabels.get(choice.projectId)
            return (
              <SheetOption
                key={choice.projectId}
                icon={Folder}
                title={label?.label ?? match.name}
                help={choice.reason || (!label?.showsRoot ? match.root : undefined) || undefined}
                onPress={() => {
                  const request = pending.current
                  setPicker(null)
                  if (request)
                    void startInAuto(
                      request.text,
                      request.attachments as Send[2],
                      request.context as Send[3],
                      choice.projectId,
                    ).catch(choiceFailed)
                }}
              />
            )
          })}
        </SheetGroup>
        <SheetGroup>
          <SheetOption icon={Search} title={say('Choose another project')} onPress={() => setPicker('project')} />
        </SheetGroup>
      </Sheet>

      <Sheet open={picker === 'mode'} onClose={() => setPicker(null)} title={say('Workspace')}>
        {workspaceOptions?.configError ? <T tone="bad">{workspaceOptions.configError}</T> : null}
        {resolution.reason ? (
          <T
            tone={resolution.blocked ? 'bad' : 'text2'}
            style={{ paddingHorizontal: space.l + 4, paddingBottom: space.s }}
          >
            {resolution.reason}
          </T>
        ) : null}
        <SheetGroup>
          {(
            [
              ['current', 'Current checkout', 'Work directly in the folders on disk.', HardDrive],
              ['worktree', 'Isolated worktrees', 'A new branch and worktree per repository.', GitBranch],
            ] as const
          ).map(([value, label, hint, icon]) => {
            // A mode that cannot be used says why in place instead of silently doing nothing.
            const why =
              value !== 'worktree'
                ? null
                : projectId === STANDALONE
                  ? t.worktreeNeedsProject
                  : offline && !workspaceOptions
                    ? t.worktreeCheckOffline
                    : (workspaceOptions?.worktreeUnavailable ?? null)
            return (
              <SheetOption
                key={value}
                icon={icon}
                title={say(label)}
                help={why ?? say(hint)}
                disabled={Boolean(why) && manualMode !== value}
                selected={!workspaceId && manualMode === value}
                onPress={() => {
                  chooseWorkspace({ mode: value, branch: choice.branch })
                  setPicker(null)
                }}
              />
            )
          })}
        </SheetGroup>
        <SheetGroup>
          <SheetOption
            icon={RotateCcw}
            title={say('Use default')}
            help={
              defaultUnknown
                ? say("The host's setting once it is back")
                : (workspaceOptions?.defaultCheckoutMode ?? store.appPreferences[selected]?.defaultCheckoutMode) ===
                    'worktree'
                  ? say('Separate worktree')
                  : say('Current checkout')
            }
            selected={!workspaceId && manualMode === null}
            onPress={() => {
              chooseWorkspace({ mode: null, branch: choice.branch })
              setPicker(null)
            }}
          />
        </SheetGroup>
        {optionsError ? <T tone="text2">{t.workspaceSettingsFailed}</T> : null}
        {mode === 'worktree' && !workspaceId && reviewed?.key === reviewKey ? (
          <Row onPress={() => setReviewed(null)}>
            <T>{t.branchBasesKept}</T>
            <T tone="accent">{t.branchClearBases}</T>
          </Row>
        ) : null}
        {mode === 'worktree' && !workspaceId && picker === 'mode' && projectId ? (
          <BranchNameControls
            key={choiceKey}
            host={selected}
            projectId={projectId.slice(projectId.indexOf(':') + 1)}
            title={branchTitle}
            intent={namingIntent}
            branchPrefix={branchPrefix}
            choice={branchChoice}
            online={!offline}
            onReview={(plan) => setReviewed({ key: reviewKey, plan })}
            onChange={(candidate) =>
              chooseWorkspace({
                ...choice,
                branch: candidate ? { title: branchTitle, intent: namingIntent, choice: candidate } : undefined,
              })
            }
          />
        ) : null}
        {catalog.loading ? <T tone="text2">{t.loadingWorkspaces}</T> : null}
        {catalog.error ? <T tone="text2">{t.workspacesLoadFailed}</T> : null}
        {workspaces.map((workspace) => (
          <Row
            key={workspace.id}
            onPress={() => {
              chooseWorkspace({ mode: 'worktree', workspaceId: workspace.id, name: workspace.name })
              setPicker(null)
            }}
          >
            <GitBranch size={17} color={c.text2} />
            <View style={{ flex: 1 }}>
              <T weight="500">{workspace.name}</T>
              <T tone="text2" size={font.caption}>
                {workspace.branch ?? t.existingWorkspace}
              </T>
            </View>
            {workspaceId === workspace.id ? <Check size={16} color={c.accent} /> : null}
          </Row>
        ))}
        {existingWorkspace ? (
          <Row
            disabled={offline}
            accessibilityState={{ disabled: offline }}
            onPress={() => {
              if (offline) return
              setPicker(null)
              setRenamingWorkspace({ host: selected, project: projectId, workspace: existingWorkspace })
            }}
          >
            <Pencil size={17} color={c.text2} />
            <T>{t.renameWorkspace}</T>
          </Row>
        ) : null}
        {workspaceId && !offline && !catalog.loading && !existingWorkspace ? (
          <T tone="bad">{t.workspaceUnavailable}</T>
        ) : null}
      </Sheet>
      {renamingWorkspace?.host === selected && renamingWorkspace.project === projectId ? (
        <WorkspaceNameSheet
          key={`${selected}:${renamingWorkspace.workspace.id}`}
          workspace={renamingWorkspace.workspace}
          online={!offline}
          onSave={async (name, before) => {
            await store.invoke(
              renamingWorkspace.host,
              'workspaces.rename',
              renamingWorkspace.workspace.id,
              name,
              before,
            )
            if (
              activeScope.current.host === renamingWorkspace.host &&
              activeScope.current.project === renamingWorkspace.project
            )
              catalog.refresh()
          }}
          onClose={() => {
            setRenamingWorkspace((current) => (current === renamingWorkspace ? null : current))
            if (
              activeScope.current.host === renamingWorkspace.host &&
              activeScope.current.project === renamingWorkspace.project
            )
              setPicker('mode')
          }}
        />
      ) : null}
    </Screen>
  )
}
