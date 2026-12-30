import { LoadingLine } from '../components/LoadingLine'
import { WorktreePlace } from '../components/WorktreePlace'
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
import {
  messageElsewhere,
  NOT_TOGETHER_TEXT,
  notTogether,
  type ChosenRepository,
  type Invoke,
  type NotTogether,
} from '@ramu/shared/workspace/startAcrossRepositories'
import { arrivedIds } from '../runtime/messageUploads'
import { startChat } from '../runtime/startChat'
import { routingStartId, routingStarts, useRoutingStart } from '../runtime/routingStarts'
import type { RamuMethods } from '@ramu/shared/api'
import {
  checkoutBusyForDefault,
  checkoutBusyNote,
  branchNamingFor,
  currentBranchChoice,
  validBranchName,
  resolveCheckoutMode,
  type BranchDefaults,
} from '@ramu/shared/workspaceDefaults'
import { projectWorkspaces } from '@ramu/shared/workspace/explorer'
import { readWorkspaceChoice, type WorkspaceChoice } from '../runtime/workspaces'
import { useWorkspaces } from '../runtime/useWorkspaces'
import { useAgentDraft } from '../runtime/useAgentDraft'
import { draftNewChat } from '../runtime/newChat'
import { useInAppChat } from '../components/ChatsSection'
import { newComposerKey } from '../runtime/composerDrafts'
import { routingChoiceLabels } from '../runtime/routingChoices'
import { openingHost } from '../runtime/newChatHost'
import { choiceSettings, draftChoice } from '../runtime/modelPick'
import type { IssueToLink } from '@ramu/shared/issues'
import { planFirstPrompt } from '@ramu/shared/issueStart'
import { prefillPrompt, promptLinkFrom, promptLinkProject } from '@ramu/shared/promptLink'
import {
  encodeRouteChoice,
  boxSnapshot,
  readRouteChoice,
  type PendingRouteChoice,
  opensOnComposer,
  readRoutingSelection,
  routingSelectionKey,
  routingSnapshot,
} from '../runtime/routingDraft'
import { useEffect, useRef, useState } from 'react'
import { Alert, Keyboard, Platform, Pressable, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useIsFocused, useLocalSearchParams, useNavigation, useRouter } from 'expo-router'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import { prepareRunOn } from '@ramu/shared/runOnHost'
import {
  Check,
  ChevronDown,
  ChevronLeft,
  CircleDot,
  Ellipsis,
  Folder,
  FolderPlus,
  GitBranch,
  HardDrive,
  Monitor,
  Pencil,
  ProjectGlyph,
  RepositoryGlyph,
  RotateCcw,
  Search,
  Sparkles,
  ThreadGlyph,
  X,
} from '../icons'
import { font, space, useTheme } from '../theme'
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
import { formatChatDay } from '@ramu/shared/chat/chatDates'
import { hostAwayNow } from '@ramu/shared/offlineHosts'
import { Composer, type ModelChoice } from '../components/Composer'
import { IconButton, Row, Sheet, T, tap } from '../components/ui'
import { SheetSlot } from '../components/SheetSlot'
import { ProjectActionsSheet } from '../components/ChatActions'
import { SheetGroup, SheetOption } from '../components/SheetOptions'
import { otherHostTargets } from '../runtime/otherHostTargets'
import { BranchNameControls } from '../components/BranchNameControls'
import { WorkspaceNameSheet } from '../components/WorkspaceNameSheet'
import { TrayButton } from '../components/TrayButton'
import { saysChanged } from '../runtime/hostSubscription'
import { afterDismissals } from '../runtime/presentation'
import { PickSheet } from '../components/PickSheet'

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
    /** The host that lists the issue, when the thread starts on another. */
    issueHost?: string
    /** What that other host tells about it (`IssueToLink`), so the thread is linked to it all the same. */
    issueLink?: string
    /** Whether its brief asks for a plan before any change. */
    plan?: string
    /** A `ramu://new` link's prompt: it goes into the box and is never sent by itself. */
    prompt?: string
    /** A message on its way that this page shows (`routingStarts`), opened from its row. */
    start?: string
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
  // "Quote in new thread" hands the passage over once: it goes into the box, then leaves the route, so removing it there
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
  // A project added from the picker's folder browser arrives as a new routing selection while this screen stays mounted.
  const appliedSelection = useRef(store.drafts[routingSelectionKey(selected)])
  const selectionDraft = store.drafts[routingSelectionKey(selected)]
  useEffect(() => {
    if (selectionDraft === appliedSelection.current) return
    const next = readRoutingSelection(
      store.drafts,
      selected,
      list.map((project) => project.id),
    )
    if (!next.projectId || next.projectId === 'no-project') return
    appliedSelection.current = selectionDraft
    setProjectId(next.projectId)
    setAuto(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the saved selection or the project list changes
  }, [selectionDraft, list.length])
  // Auto picks the project from the first message; an explicit choice always wins for this draft.
  const [auto, setAuto] = useState(!openedProject && initialSelection().auto)
  const [choices, setChoices] = useState<PendingRouteChoice['candidates'] | null>(null)
  // The router thought the request starts something new, so No project is the suggestion.
  const [suggestNew, setSuggestNew] = useState(false)
  /** Why a request that needs several repositories did not start as a project by itself. */
  const [apart, setApart] = useState<NotTogether | null>(null)
  const pending = useRef<PendingRouteChoice | null>(null)
  const routeRevision = useRef(0)
  const routingStart = useRef(false)
  // The message on its way, drawn as the thread it starts. Held outside this page, so its row in the list brings it back.
  const [ownStart, setOwnStart] = useState<string | null>(null)
  const startId = ownStart ?? params.start
  const start = useRoutingStart(startId)
  const routing = start ?? null
  const navigation = useNavigation()
  const focused = useIsFocused()
  const setStatus = (id: string, status: string) => routingStarts.update(id, { status })
  // The thread takes this page's place, now or when the person comes back to it; whatever they opened since stays.
  const opened = start?.opened
  useEffect(() => {
    if (!opened || !focused || !startId) return
    router.replace({ pathname: '/chat/[id]', params: { id: opened.chatId, started: opened.arrival } })
    const gone = setTimeout(() => routingStarts.delete(startId), 1000)
    return () => clearTimeout(gone)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it is there and this page is in front
  }, [opened, focused])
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
      if (saysChanged(channel, 'workspace:changed', 'settings:changed')) read()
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
  const pickWorktree = () => chooseWorkspace({ mode: 'worktree', branch: choice.branch, kind: choice.kind })
  const draftText = store.drafts[composerKey] ?? ''
  const inAppOn = useInAppChat()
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
        ? readRouteChoice(store.drafts[routeChoiceKey], routeSnapshot, [
            ...list.map((project) => rawId(project.id)),
            ...others.targets.keys(),
          ])
        : null
    pending.current = restored
    setChoices(restored?.candidates ?? null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [routeSnapshot, projectId, auto, selected] by design; the values it reads beyond these are current as of that run
  }, [routeSnapshot, projectId, auto, selected])
  const branchTitle = draftText.split('\n')[0]!.slice(0, 60) || 'Discuss attachments'
  const branchDefaults: BranchDefaults = {
    strategy: workspaceOptions?.branchNaming ?? workspaceDefaults?.worktreeBranchNaming ?? 'fixed',
    prefix: workspaceOptions?.branchPrefix ?? workspaceDefaults?.worktreeBranchPrefix ?? 'ramu/',
    types: workspaceOptions?.branchTypes,
  }
  const naming = branchNamingFor(branchDefaults, choice.kind)
  const namingIntent = {
    strategy: naming.strategy,
    instructions: workspaceOptions?.branchInstructions ?? workspaceDefaults?.worktreeBranchInstructions ?? '',
    prompt: draftText.slice(0, 6000),
  }
  const branchPrefix = naming.prefix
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
  const model = draftChoice(agentDraft.settings)
  const chooseModel = (next: ModelChoice) => agentDraft.change(choiceSettings(agentDraft.settings, next))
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
  const [issueToLink, setIssueToLink] = useState<IssueToLink | null>(null)
  useEffect(() => {
    const asked = params.issue
    if (!asked) return
    const planFirst = params.plan === '1'
    router.setParams({ issue: undefined, issueHost: undefined, issueLink: undefined, plan: undefined })
    const link = params.issueLink ? (JSON.parse(params.issueLink) as IssueToLink) : null
    void storeRef.current
      .invoke(params.issueHost ?? selected, 'issues.brief', asked)
      .then((brief) => {
        setIssue(null)
        setTrackedIssue(asked)
        setIssueToLink(link)
        setQuoted((current) => ({
          text: planFirst ? planFirstPrompt(brief.prompt) : brief.prompt,
          n: (current?.n ?? 0) + 1,
        }))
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
  type Send = Parameters<NonNullable<React.ComponentProps<typeof Composer>['onSend']>>
  type OutgoingMessage = { text: string; attachments?: Send[2]; context?: Send[3] }
  /** What the message was started from goes along to whatever repository is chosen for it. */
  const issueLinks = {
    ...(issue ? { issue } : {}),
    ...(trackedIssue ? { trackedIssue } : {}),
    ...(trackedIssue && issueToLink ? { issueToLink } : {}),
  }
  /**
   * A message that waited on 'Choose a repository' went back into the box while the sheet was open. Once the thread has
   * started from the sheet it leaves the box, so it is not there to be sent a second time.
   */
  const clearChosen = () => {
    const asked = pending.current?.draft
    pending.current = null
    const drafts = storeRef.current.drafts
    if (asked === undefined || routingSnapshot(drafts, composerKey) !== asked) return
    storeRef.current.clearComposerDraft(composerKey, {
      text: drafts[composerKey] ?? '',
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
  /** Takes the message to a new chat on this host, with anything already waiting there; the person sends it. */
  const askInChat = () => {
    const text = pending.current?.text ?? ''
    draftNewChat(storeRef.current, selected, text)
    clearChosen()
    setPicker(null)
    setChoices(null)
    storeRef.current.setDraft(routeChoiceKey, '')
    afterDismissals(() => router.replace({ pathname: '/new-chat', params: { host: selected } }))
  }
  /** A repository of the choice or the router's answer, on this host or another one. */
  const placeOf = (id: string): ChosenRepository | null => {
    const remote = others.targets.get(id)
    if (remote) return { host: remote.computerId, id: remote.projectId, name: remote.name }
    const local = list.find((p) => rawId(p.id) === id)
    return local ? { host: selected, id, name: local.name } : null
  }
  const placesOf = (ids: readonly string[]) =>
    ids.map((id) => {
      const place = placeOf(id)
      if (!place) throw new Error(say('That repository is no longer available. Choose a repository.'))
      return place
    })
  const invokeOn =
    (host: string): Invoke =>
    (method, ...args) =>
      storeRef.current.invoke(host, method, ...args)
  const whyApart = (places: readonly ChosenRepository[]) =>
    notTogether(
      places,
      (host) => inAppOn(host) === true,
      (host) => storeRef.current.invoke(host, 'identities.get'),
    )
  /** The message as `host` takes it: files that are on this one are copied there. */
  const messageOn = async (host: string, message: OutgoingMessage): Promise<OutgoingMessage> => {
    if (host === selected) return message
    const names = new Map(attachmentsOf(message.attachments).map((file) => [file.id, file.name]))
    const ids = message.attachments ?? []
    const arrived = await arrivedIds(ids)
    return messageElsewhere(invokeOn(selected), invokeOn(host), {
      text: message.text,
      attachments: arrived.map((id, index) => ({ id, name: names.get(ids[index]!) ?? 'file' })),
      context: message.context ?? [],
    })
  }
  /** The start went through, so nothing of it waits here any more. */
  const startedAuto = (text: string) => {
    setChoices(null)
    clearChosen()
    storeRef.current.setDraft(routeChoiceKey, '')
    setIssue(null)
    setTrackedIssue(null)
    if (storeRef.current.drafts[composerKey] === text) agentDraft.consume()
  }
  /**
   * A request that needs changes in several repositories: a new project, begun as New project begins one, with them in
   * its Context and this message as its first, on the host that has them.
   */
  const startTogether = async (
    from: string,
    places: readonly ChosenRepository[],
    message: OutgoingMessage,
    settings: AgentSettings,
  ) => {
    setStatus(from, say('Starting a project…'))
    const at = places[0]!.host
    const moved = await messageOn(at, message)
    const id = await startChat(storeRef.current, at, {
      ...moved,
      works: places.map((place) => ({ kind: 'repository', id: place.id })),
      chosen: places.map((place) => ({ id: place.id, name: place.name })),
      model: draftChoice(settings),
      ...(trackedIssue ? { trackedIssue, issueToLink: issueToLink ?? undefined } : {}),
    })
    setPicker(null)
    startedAuto(message.text)
    openThread(from, id, 'rise')
  }
  /** Opens the thread just started in the place of the page showing it; with none in front its row stands for it. */
  const openThread = (from: string, id: string, arrival: ThreadArrival) =>
    routingStarts.update(from, { opened: { chatId: id, arrival } })
  /** Shows the message as the thread it starts and lists it, from the tap on. */
  const beginStart = (text: string, attachments: Send[2], status: string) => {
    const id = routingStartId()
    routingStarts.add({
      id,
      computerId: selected,
      text,
      status,
      sentAt: Date.now(),
      attachments,
      fallbackTitle: say('Discuss attachments'),
    })
    setOwnStart(id)
    return id
  }
  /** Ends a start that opened nothing; one that did goes once its page, or nobody, needs it. */
  const endStart = (id: string) => {
    if (!routingStarts.get(id)?.opened) return routingStarts.delete(id)
    setTimeout(() => routingStarts.delete(id), 60_000)
  }
  /** Routes the first message, then starts the thread in the chosen project, or asks when no single project fits. */
  const startInAuto = async (
    text: string,
    attachments: Send[2],
    context: Send[3],
    /** Where the person chose to start, or the repositories they chose to start a project with. */
    destination?: string | readonly string[],
    box?: Send[5],
  ): Promise<void | false> => {
    if (routingStart.current) return false
    routingStart.current = true
    const from = beginStart(text, attachments, say('Choosing a repository…'))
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
          ...draftChoice(verified),
        })
        if (storeRef.current.drafts[composerKey] === text) agentDraft.consume()
        openThread(from, id, 'shown')
        return
      }
      const revision = ++routeRevision.current
      const verified = await agentDraft.verify()
      if (revision !== routeRevision.current)
        throw new Error(say('The message changed while choosing a repository. Send again.'))
      const message = { text, attachments, context }
      if (destination && typeof destination !== 'string') {
        await startTogether(from, placesOf(destination), message, verified)
        return
      }
      const ask = (candidates: PendingRouteChoice['candidates'], why: NotTogether | null = null, asNew = false) => {
        setApart(why)
        setSuggestNew(asNew)
        // Kept for the message as it comes back into the box, which is what the choices are shown again for.
        const draft = box ? boxSnapshot(box) : routingSnapshot(storeRef.current.drafts, composerKey)
        pending.current = { draft, text, attachments: attachments ?? [], context: context ?? [], candidates }
        setChoices(candidates)
        storeRef.current.setDraft(routeChoiceKey, encodeRouteChoice(pending.current))
        setPicker('choice')
        // Its message is back in the box, which the person may have left.
        if (!navigation.isFocused())
          Alert.alert(say('Choose a repository'), text.split('\n')[0]!.slice(0, 120), [
            { text: say('Not now'), style: 'cancel' },
            {
              text: say('Show message'),
              onPress: () => router.push({ pathname: '/new', params: { computer: selected } }),
            },
          ])
      }
      let raw = destination
      if (!raw) {
        const outcome = await storeRef.current.invoke(selected, 'projects.route', text, verified, {
          others: others.candidates,
          localHost: computers.find((x) => x.id === selected)?.name,
        })
        if (revision !== routeRevision.current)
          throw new Error(say('The message changed while choosing a repository. Send again.'))
        if (outcome.kind === 'several') {
          const places = placesOf(outcome.parts.map((part) => part.projectId))
          const why = await whyApart(places)
          if (!why) {
            await startTogether(from, places, message, verified)
            return
          }
          // One project with repositories of several identities is the person's to choose, never Ramu's.
          ask(
            outcome.parts.map((part) => ({ ...part, ...(why === 'identities' ? { together: true } : {}) })),
            why,
          )
          return false
        }
        if (outcome.kind === 'new') {
          // The agent makes a project itself when the work needs one, so a misread request leaves no empty folder.
          raw = STANDALONE
        } else if (outcome.kind === 'resolved') {
          raw = outcome.projectId
          const name = placeOf(raw)?.name ?? ''
          setStatus(from, say('Starting in {0}…', { 0: name }))
        } else {
          if (outcome.kind === 'ambiguous') {
            const together = outcome.together ?? []
            const why = together.length > 1 ? await whyApart(placesOf(together)) : 'hosts'
            const offered = !why || why === 'identities'
            ask(
              outcome.candidates.map((candidate) =>
                offered && together.includes(candidate.projectId) ? { ...candidate, together: true } : candidate,
              ),
            )
            return false
          }
          // With no projects yet there is nothing to weigh; No project is offered first and the person decides.
          ask(
            list.filter((p) => rawId(p.id) !== STANDALONE).map((p) => ({ projectId: rawId(p.id), reason: '' })),
            null,
            outcome.kind === 'unavailable' && outcome.reason === 'no-projects',
          )
          return false
        }
      }
      if (raw === STANDALONE) {
        // No project: nothing to check out and no project defaults, as when No project is picked by hand.
        const id = await createChat({
          computerId: selected,
          projectId: STANDALONE,
          text,
          mode: 'current',
          workspaceId: undefined,
          attachments,
          context,
          ...issueLinks,
          ...draftChoice(verified),
        })
        startedAuto(text)
        openThread(from, id, 'shown')
        return
      }
      const place = placeOf(raw)
      if (!place) throw new Error(say('That repository is no longer available. Choose a repository.'))
      // The destination's repository model defaults apply as if the project had been picked by hand.
      const base = preset ?? DEFAULT_AGENT_SETTINGS
      const destinationDefaults = agentDraft.choice.selection
        ? undefined
        : await storeRef.current.invoke(place.host, 'tasks.agentDefaults', place.id, base.provider)
      const routed = routedAgentSettings(base, destinationDefaults, agentDraft.choice)
      if (!routed) {
        // Stay in Auto so the draft remains visible; a model chosen here then wins over the project default.
        throw new Error(say("{0}'s model default can't be used. Choose a model, then send again.", { 0: place.name }))
      }
      const sendModel = draftChoice(routed)
      const options = await storeRef.current.invoke(place.host, 'tasks.workspaceOptions', place.id)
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
        throw new Error(say('The message changed while choosing a repository. Send again.'))
      const id = await createChat({
        computerId: place.host,
        projectId: `${place.host}:${place.id}`,
        mode: checkout.mode,
        // The project-free draft's workspace belongs to another scope; routed threads use the destination default.
        workspaceId: undefined,
        branchNaming: intent,
        branchChoice: branch,
        branchPrefix: options.branchPrefix ?? 'ramu/',
        ...(await messageOn(place.host, message)),
        ...issueLinks,
        ...sendModel,
      })
      startedAuto(text)
      openThread(from, id, 'shown')
    } finally {
      routingStart.current = false
      endStart(from)
    }
  }
  const pc = computers.find((x) => x.id === selected)
  const together = (choices ?? []).filter((choice) => choice.together && placeOf(choice.projectId))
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
          store.setDraft(routingSelectionKey(selected), JSON.stringify({ version: 1, auto: true, projectId: null }))
          setPicker(null)
        }}
      >
        {/* Choose for me is a choice, not a folder: the same sparkle as the project menu's names for it. */}
        <Sparkles size={17} color={c.text2} />
        <View style={{ flex: 1 }}>
          <T weight="500">{translate(store.language, 'Choose for me')}</T>
          <T size={font.caption} tone="text2">
            {translate(
              store.language,
              'Ramu picks the repository from your message. If it needs several, it starts a project.',
            )}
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
          setPicker(null)
          store.select(selected)
          router.push({ pathname: '/folders', params: { select: 'thread' } })
        }}
      >
        <FolderPlus size={17} color={c.text2} />
        <View style={{ flex: 1 }}>
          <T weight="500">{say('Add repository…')}</T>
          <T size={font.caption} tone="text2">
            {say('Use a folder on {0}', { 0: pc?.name ?? '' })}
          </T>
        </View>
      </Row>
      {/* Work outside every project is the rare case, so it comes last. */}
      <Row
        onPress={() => {
          setProjectId(STANDALONE)
          setAuto(false)
          store.setDraft(
            routingSelectionKey(selected),
            JSON.stringify({ version: 1, auto: false, projectId: STANDALONE }),
          )
          setPicker(null)
        }}
      >
        <ThreadGlyph size={17} color={c.text2} />
        <View style={{ flex: 1 }}>
          <T weight="500">{say('Standalone')}</T>
          <T size={font.caption} tone="text2">
            {say('No folder of its own')}
          </T>
        </View>
        {projectId === STANDALONE ? <Check size={16} color={c.accent} /> : null}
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
              label={say('Back to repositories')}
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
        title={
          picker === 'project'
            ? say('Choose a repository')
            : routing
              ? routing.text.split('\n')[0]!.slice(0, 60) || say('Starting…')
              : t.newChat
        }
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
              <ChatDateLabel date={formatChatDay(routing.sentAt, Date.now(), store.language).day} />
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
          // Scrolls only when the keyboard leaves too little room, so the greeting stays reachable.
          <ScrollView
            style={{ flex: 1 }}
            contentInsetAdjustmentBehavior="automatic"
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: space.l }}
          >
            {/* The desktop's start screen: who you talk to (Ramu, or the project's mark) over the same question, centred. One size with the
                keyboard up or down: only its place moves, with the space the keyboard leaves, so nothing flickers. */}
            <View style={{ alignItems: 'center', gap: space.s }}>
              <View style={{ marginBottom: space.s }}>
                {project ? (
                  <ProjectIcon project={project} size={48} />
                ) : (
                  <StartMark mark={startMark({ kind: 'thread', project: null })} />
                )}
              </View>
              <T size={font.hero} weight="600" style={{ letterSpacing: -0.5, textAlign: 'center' }}>
                {project ? say('What needs doing in {0}?', { 0: project.name }) : say('What needs doing?')}
              </T>
              {busyNote ? (
                <Pressable accessibilityRole="button" onPress={pickWorktree} style={{ paddingTop: space.xs }}>
                  <T tone="text2" style={{ textAlign: 'center' }}>
                    {busyNote} <T tone="accent">{say('Use a new worktree')}</T>
                  </T>
                </Pressable>
              ) : null}
            </View>
          </ScrollView>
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
                        : RepositoryGlyph
                      : projectId === STANDALONE
                        ? ThreadGlyph
                        : Folder
                  }
                  label={
                    project?.name ??
                    (projectId === STANDALONE
                      ? say('Standalone')
                      : auto
                        ? say('Choose for me')
                        : say('Choose a repository'))
                  }
                  onPress={() => setPicker(choices?.length ? 'choice' : 'project')}
                />
                {project ? (
                  <TrayButton
                    icon={GitBranch}
                    label={
                      workspaceId
                        ? (existingWorkspace?.folder ?? existingWorkspace?.name ?? choice.name ?? t.existingWorkspace)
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
              offline && (!pc || hostAwayNow(pc))
                ? pc?.name
                  ? say('What should the agent do? Sends when {0} is back', { 0: pc.name })
                  : say('What should the agent do? Sends when the host is back')
                : t.newPlaceholder
            }
            model={model}
            onModel={chooseModel}
            onSend={async (text, _mode, attachments, context, _files, box) => {
              if (projectId === null && auto) return startInAuto(text, attachments, context, undefined, box)
              if (projectId === null) {
                setPicker('project')
                throw new Error(say('Choose a repository first.'))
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
              const from = beginStart(text, attachments, say('Starting the agent…'))
              try {
                const sendModel = draftChoice(await agentDraft.verify())
                const id = await createChat({
                  computerId: selected,
                  projectId,
                  ...(defaultUnknown ? { later: 'checkout' as const } : {}),
                  // The agent reads this as the request to make a project; the person sees the same words in the thread.
                  text,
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
                  ...issueLinks,
                  ...sendModel,
                })
                // The compose tab keeps this screen: the issue belongs to the thread just started, not the next one.
                setIssue(null)
                setTrackedIssue(null)
                if (storeRef.current.drafts[composerKey] === text) agentDraft.consume()
                openThread(from, id, 'shown')
              } finally {
                endStart(from)
              }
            }}
          />
        </ReadableColumn>
      </KeyboardPadding>

      <PickSheet open={picker === 'issue'} onClose={() => setPicker(null)} title={say('Start from an issue')}>
        <SheetGroup>
          <SheetOption icon={X} title={say('No issue')} selected={!issue} onPress={() => void pickIssue(null)} />
          {issues === null ? <LoadingLine /> : null}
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
      </PickSheet>
      <PickSheet open={picker === 'host'} onClose={() => setPicker(null)} title={t.computers}>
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
                  // The same work on the other host: Auto means the same everywhere, and a project is
                  // the one there with the same repository or name. Without one, that host's own last choice stands.
                  const same = auto
                    ? undefined
                    : sameProjectOn(
                        projects.find((project) => project.computerId === selected && project.id === projectId),
                        projects.filter((project) => project.computerId === computer.id),
                      )
                  // A connected host without the project gets a clone of it, so the thread runs there; one with no remote can't.
                  const current = auto || same ? undefined : project
                  let brought: string | null = null
                  if (current?.repository && computer.status === 'online') {
                    brought = await bringProjectHere(computer, current)
                    if (!brought) return
                  }
                  setHost(computer.id)
                  if (auto) {
                    setProjectId(null)
                  } else {
                    setProjectId(same?.id ?? brought ?? choice.projectId)
                    setAuto(same || brought ? false : choice.auto)
                  }
                }
                setPicker('project')
              }}
            />
          ))}
        </SheetGroup>
      </PickSheet>
      <Sheet open={picker === 'choice'} onClose={() => setPicker(null)} title={say('Choose a repository')}>
        <SheetGroup
          footer={say(
            apart
              ? NOT_TOGETHER_TEXT[apart]
              : choices?.some((choice) => choice.reason)
                ? 'More than one repository could fit. Choose where to start.'
                : suggestNew
                  ? 'This looks like something new. Choose where to start.'
                  : 'No repository matched. Choose where to start.',
          )}
        >
          {choices?.some((choice) => choice.reason) ? null : (
            <SheetOption
              icon={ThreadGlyph}
              title={say('Standalone')}
              help={
                suggestNew
                  ? say('Suggested · something new that needs no repository yet')
                  : say('Something new that needs no repository yet')
              }
              onPress={() => {
                const request = pending.current
                setPicker(null)
                if (request)
                  void startInAuto(request.text, request.attachments, request.context, STANDALONE).catch(choiceFailed)
              }}
            />
          )}
          {/* A chat's first message carries only its words over, so a message with files or an issue stays here. */}
          {choices?.some((choice) => choice.reason) ||
          inAppOn(selected) !== true ||
          issue ||
          trackedIssue ||
          (store.drafts[`${composerKey}:attachments`] ?? '[]') !== '[]' ? null : (
            <SheetOption
              icon={ProjectGlyph}
              title={say('Ask in a project')}
              help={say('Talk it through with Ramu first; it can start the threads')}
              onPress={askInChat}
            />
          )}
          {choices?.map((choice) => {
            const match = list.find((p) => rawId(p.id) === choice.projectId)
            const remote = others.targets.get(choice.projectId)
            if (!match && !remote) return null
            const label = choiceLabels.get(choice.projectId)
            return (
              <SheetOption
                key={choice.projectId}
                icon={RepositoryGlyph}
                title={label?.label ?? match?.name ?? remote?.name ?? ''}
                help={choice.reason || (!label?.showsRoot ? match?.root : undefined) || undefined}
                onPress={() => {
                  const request = pending.current
                  setPicker(null)
                  if (request)
                    void startInAuto(request.text, request.attachments, request.context, choice.projectId).catch(
                      choiceFailed,
                    )
                }}
              />
            )
          })}
        </SheetGroup>
        {together.length > 1 ? (
          <SheetGroup>
            <SheetOption
              icon={ProjectGlyph}
              title={say('Start a project with {0}', {
                0: together.map((choice) => placeOf(choice.projectId)?.name).join(', '),
              })}
              help={say('One project that plans the work and starts a thread in each')}
              onPress={() => {
                const request = pending.current
                setPicker(null)
                if (request)
                  void startInAuto(
                    request.text,
                    request.attachments,
                    request.context,
                    together.map((choice) => choice.projectId),
                  ).catch(choiceFailed)
              }}
            />
          </SheetGroup>
        ) : null}
        <SheetGroup>
          <SheetOption icon={Search} title={say('Choose another repository')} onPress={() => setPicker('project')} />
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
                  chooseWorkspace({ mode: value, branch: choice.branch, kind: choice.kind })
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
              chooseWorkspace({ mode: null, branch: choice.branch, kind: choice.kind })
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
            defaults={branchDefaults}
            kind={choice.kind}
            onKindChange={(kind, candidate) =>
              chooseWorkspace({
                ...choice,
                kind,
                branch: candidate
                  ? {
                      title: branchTitle,
                      intent: { ...namingIntent, strategy: branchNamingFor(branchDefaults, kind).strategy },
                      choice: candidate,
                    }
                  : undefined,
              })
            }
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
              <WorktreePlace worktree={workspace} />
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
      <SheetSlot>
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
      </SheetSlot>
    </Screen>
  )
}
