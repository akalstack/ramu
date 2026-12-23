import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, AppState, Image, Pressable, Text, TextInput, View, useWindowDimensions } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { MoreHorizontal, RefreshCw } from '../../../icons'
import { docBlocks, withDocBlocks, type DocBlock } from '@ramu/shared/docBlocks'
import { inlineRuns } from '@ramu/shared/inlineMarks'
import { openLink, shareContent } from '../../../runtime/feedback'
import { showError, showToast } from '../../../runtime/toast'
import {
  interactiveHtml,
  readInteractiveState,
  type InteractiveDocument,
  type InteractiveState,
} from '@ramu/shared/interactive'
import { interactiveThemeVariables } from '@ramu/shared/interactiveTheme'
import {
  artifactLink,
  editableSource,
  declaredCapabilities,
  type ArtifactAccount,
  type ArtifactCapability,
  type ArtifactInfo,
  type ArtifactStat,
  type ArtifactRun,
  type ArtifactVersion,
} from '@ramu/shared/artifacts'
import { font, radius, space, useTheme } from '../../../theme'
import { useStore } from '../../../runtime/store'
import { ago, useSay } from '../../../i18n'
import { plainErrorText } from '../../../runtime/plainError'
import { contentStorage } from '../../../storage'
import { Header, HeaderButton, Screen } from '../../../components/Screen'
import { Button, Card, Row, Sheet, SheetScrollView, T, TextField } from '../../../components/ui'
import { SheetSlot } from '../../../components/SheetSlot'
import InteractiveFrame from '../../../components/InteractiveFrame'
import { ArtifactSettings } from '../../../components/ArtifactSettings'
import { MakeProjectSheet } from '../../../components/MakeProjectSheet'
import { PublishSheet } from '../../../components/ArtifactPublish'
import { HOST_SHARE_LABELS, SHARE_LABELS } from '../../../components/ArtifactKindMark'
import { shareFile } from '../../../components/interactiveShare'
import { hostExportFormats, kindExports } from '@ramu/shared/interactiveExport'
import { pageRunActivity } from '../../../runtime/pageRunActivity'
import {
  QUEUEABLE,
  pageCopy,
  publishChoice,
  queueCall,
  queuedCalls,
  savePageCopy,
  syncCalls,
  type QueuedCall,
} from '../../../runtime/artifacts'
import { afterDismissals } from '../../../runtime/presentation'

type FrameMessage = { ramuInteractive?: number; instance?: string; type?: string; value?: unknown; requestId?: string }
/** A share link this screen opened: whether it adds records, and the person it lets edit the text, by name. */
type Shared = { token: string; canAdd: boolean; editor?: string }

const reason = (error: unknown) =>
  error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : String(error)
/** A failure that means the host was not reached, so the call can wait; anything else is the host's answer. */
const unreachable = (error: unknown) =>
  /offline|not connected|unreachable|timed out|network|socket/i.test(reason(error))

/**
 * One artifact, full screen: the same frame and bridge as the desktop, loaded from the host by id so it works without
 * its thread. Records added without a connection wait on the phone and sync when the host answers.
 */
export default function PageScreen() {
  const params = useLocalSearchParams<{ computer: string; id: string; share?: string }>()
  const computerId = String(params.computer ?? '')
  const artifactId = String(params.id ?? '')
  const shareToken = params.share ? String(params.share) : undefined
  const store = useStore()
  // Stable across store changes, so loads and subscriptions run once rather than on every streamed update.
  const { invoke, subscribe, language } = store
  const say = useSay()
  const router = useRouter()
  const { c, scheme } = useTheme()
  const { height: screenHeight } = useWindowDimensions()
  const online = store.isOnline(computerId)
  const viewer = store.computers.find((x) => x.id === computerId)?.access === 'viewer'
  const [page, setPage] = useState<ArtifactInfo | null>(null)
  const [shared, setShared] = useState<Shared | null>(null)
  const [document, setDocument] = useState<InteractiveDocument | null>(() =>
    pageCopy(contentStorage, computerId, artifactId),
  )
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [messages, setMessages] = useState<{ id: number; data: object }[]>([])
  const [menu, setMenu] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [makingProject, setMakingProject] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [duplicating, setDuplicating] = useState(false)
  const [versions, setVersions] = useState<ArtifactVersion[] | null>(null)
  const [running, setRunning] = useState<ArtifactRun | null>(null)
  const [confirm, setConfirm] = useState<{ id: string; text: string } | null>(null)
  const [picked, setPicked] = useState<{ selector: string; text: string; html: string } | null>(null)
  const [change, setChange] = useState('')
  const [about, setAbout] = useState<string | null>(null)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState<ArtifactRun | null>(null)
  const [conflicts, setConflicts] = useState<string[]>([])
  // The page's refresh, once it set one: when it last read its data, how often, and whether it is reading now.
  const [refresh, setRefresh] = useState<{ at: number; every: number; running: boolean } | null>(null)
  const [, setTick] = useState(0)
  const [accounts, setAccounts] = useState<ArtifactAccount[]>([])
  // A Doc's Markdown while the person edits it, its blocks when edited as formatted text, and the version it started
  // from: the host merges a save with edits made since then, or refuses it when they overlap.
  const [editing, setEditing] = useState<{ base: number; text: string; blocks?: DocBlock[] } | null>(null)
  const [savingEdit, setSavingEdit] = useState(false)
  // A row that opens a sheet or the share sheet waits for the menu to leave the screen: on iOS a sheet presented while
  // another is still closing never appears.
  const cancelNext = useRef<() => void>(undefined)
  useEffect(() => () => cancelNext.current?.(), [])
  const afterMenu = (run: () => void) => {
    setMenu(false)
    cancelNext.current?.()
    cancelNext.current = afterDismissals(run)
  }
  const [frameError, setFrameError] = useState('')
  const [generation, setGeneration] = useState(0)
  const state = useRef<InteractiveState | null>(null)
  const revision = useRef(0)
  const functions = useRef<{ name: string; description: string; input: Record<string, string> }[]>([])
  const follow = useRef(new Map<string, { requestId: string; stepRequestId?: string; shown: number }>())
  const waiting = useRef(new Map<string, string>())
  const nextMessage = useRef(0)
  const activity = useRef(pageRunActivity('', language))
  useEffect(() => {
    const current = activity.current
    return () => current.stop()
  }, [])
  const post = useCallback((data: object) => {
    nextMessage.current += 1
    const id = nextMessage.current
    setMessages((all) => [...all.slice(-40), { id, data }])
  }, [])
  const reply = useCallback(
    (requestId: string, value: unknown, failure?: string) =>
      post(failure ? { type: 'reply', requestId, error: failure } : { type: 'reply', requestId, value: value ?? null }),
    [post],
  )
  const load = useCallback(async () => {
    try {
      if (shareToken) {
        const opened = await invoke(computerId, 'artifacts.openShare', shareToken)
        setShared({
          token: opened.share.token,
          canAdd: opened.share.canAdd,
          ...(opened.share.editor ? { editor: opened.share.editor } : {}),
        })
        setPage({
          ...opened.artifact,
          pinned: false,
          projectId: null,
          createdAt: 0,
          changedAt: 0,
          sessionId: '',
          grants: {},
          pendingGrants: [],
        } as ArtifactInfo)
        setDocument(opened.document)
        state.current = opened.state.state
        revision.current = opened.state.revision
      } else {
        const [info, current, values] = await Promise.all([
          invoke(computerId, 'artifacts.get', artifactId),
          invoke(computerId, 'artifacts.document', artifactId),
          invoke(computerId, 'artifacts.state', artifactId),
        ])
        setPage(info)
        activity.current =
          activity.current.page === `${info.icon} ${info.title}`
            ? activity.current
            : pageRunActivity(`${info.icon} ${info.title}`, language)
        setDocument((before) => (before?.reference.version === current.reference.version && !saved ? before : current))
        savePageCopy(contentStorage, computerId, artifactId, current)
        if (values.revision !== revision.current) {
          revision.current = values.revision
          state.current = values.state
        }
      }
      setSaved(false)
      setError('')
    } catch (failure) {
      if (pageCopy(contentStorage, computerId, artifactId)) setSaved(true)
      setError(
        unreachable(failure) || !online
          ? say('Host unavailable. Reconnect to load content.')
          : plainErrorText(reason(failure), say),
      )
    }
  }, [invoke, language, computerId, artifactId, shareToken, say, online, saved])
  useEffect(() => {
    void load()
  }, [load])
  // Calls queued offline go to the host as soon as it answers, in order; refused ones are shown, not dropped.
  useEffect(() => {
    if (!online || shareToken || !queuedCalls(contentStorage, computerId, artifactId).length) return
    void syncCalls(
      contentStorage,
      computerId,
      artifactId,
      (call) => invoke(computerId, 'artifacts.call', artifactId, call.method, call.args),
      (failure) => !unreachable(failure),
    ).then(({ conflicts: refused, results }) => {
      if (refused.length) setConflicts(refused.map((entry) => entry.error))
      for (const [id, value] of results) {
        const requestId = waiting.current.get(id)
        if (requestId) reply(requestId, value)
        waiting.current.delete(id)
      }
      void load()
    })
  }, [online, shareToken, computerId, artifactId, invoke, reply, load])
  useEffect(() => {
    if (!online) return
    return subscribe(computerId, (...[channel, payload]) => {
      if (channel === 'background:connection') return void load()
      if (channel !== 'artifacts:changed') return
      const event = payload as { artifactId: string; run?: ArtifactRun }
      if (event.artifactId !== artifactId) return
      const run = event.run
      if (!run) return void load()
      const followed = follow.current.get(run.id)
      if (!followed) return
      setRunning(run.status === 'running' ? run : null)
      activity.current.update(run)
      for (const step of run.steps.slice(followed.shown))
        if (followed.stepRequestId) post({ type: 'run-step', value: step, requestId: followed.stepRequestId })
      followed.shown = run.steps.length
      if (run.call) post({ type: 'tool-call', value: run.call })
      setConfirm(run.confirm ?? null)
      if (run.status !== 'running') {
        follow.current.delete(run.id)
        setConfirm(null)
        reply(followed.requestId, {
          status: run.status,
          answer: run.answer ?? null,
          error: run.error ?? null,
          steps: run.steps,
          changes: run.changes,
          id: run.id,
        })
      }
    })
  }, [online, subscribe, computerId, artifactId, load, post, reply])
  const theme = useMemo(
    () =>
      interactiveThemeVariables({
        scheme,
        background: c.window,
        foreground: c.text,
        muted: c.text2,
        primary: c.accent,
        surface: c.raised2,
        surfaceRaised: c.sunken,
        codeBackground: c.code,
        button: c.primary,
        buttonForeground: c.primaryInk,
        success: c.ok,
        warning: c.need,
        danger: c.bad,
      }),
    [c, scheme],
  )
  const instance = `page:${artifactId}:${document?.reference.version ?? 0}:${generation}`
  const html = useMemo(
    () => (document ? interactiveHtml(document.html, instance, state.current, theme, document.reference.network) : ''),
    // The frame keeps its own state once loaded; a theme change reaches it as a message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [document, instance],
  )
  // A page out of sight (another screen on top, or the app in the background) pauses its refresh and onActive.
  const [focused, setFocused] = useState(true)
  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      return () => setFocused(false)
    }, []),
  )
  const [foreground, setForeground] = useState(AppState.currentState === 'active')
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => setForeground(next === 'active'))
    return () => subscription.remove()
  }, [])
  const visible = focused && foreground
  useEffect(() => post({ type: 'active', value: visible }), [visible, instance, post])
  useEffect(() => setRefresh(null), [instance])
  // "Updated 2m ago" keeps telling the truth while the page stays open.
  useEffect(() => {
    if (!refresh || !visible) return
    const timer = setInterval(() => setTick((n) => n + 1), 30_000)
    return () => clearInterval(timer)
  }, [refresh, visible])
  const asksAccounts = !!page?.pendingGrants.some((name) => name === 'mail' || name === 'calendar')
  useEffect(() => {
    if (!asksAccounts || !online) return
    void invoke(computerId, 'artifacts.accounts').then(setAccounts, () => {})
  }, [asksAccounts, online, invoke, computerId])
  // Opening a page is seeing what it raised in Needs you.
  useEffect(() => {
    if (online && !shareToken && !viewer) void invoke(computerId, 'artifacts.dismissNotice', artifactId).catch(() => {})
  }, [online, shareToken, viewer, invoke, computerId, artifactId])
  const startThread = async (prompt: string, selector?: string) => {
    try {
      const started = await invoke(computerId, 'artifacts.startThread', artifactId, prompt, selector)
      await store.refresh(computerId, new Set([started.taskId])).catch(() => {})
      afterDismissals(() =>
        router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(computerId, started.taskId) } }),
      )
    } catch (failure) {
      Alert.alert(say('That didn’t work'), reason(failure))
    }
  }
  const call = (requestId: string, method: string, args: unknown[]) => {
    const send = () =>
      shared
        ? invoke(computerId, 'artifacts.shareCall', shared.token, method, args)
        : invoke(computerId, 'artifacts.call', artifactId, method, args)
    const queue = () => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      const entry: QueuedCall = { id, method, args, at: Date.now() }
      if (!queueCall(contentStorage, computerId, artifactId, entry))
        return reply(requestId, null, say('The offline queue is full. Reconnect to the host.'))
      // A record shows at once as queued; a question waits for the host while this page stays open.
      if (method === 'ai.ask') waiting.current.set(id, requestId)
      else reply(requestId, { id: `queued-${id}`, collection: args[0], data: args[args.length - 1], queued: true })
    }
    if (!shared && QUEUEABLE.has(method) && !online) return queue()
    void send().then(
      (value) => reply(requestId, value),
      (failure) => {
        if (!shared && QUEUEABLE.has(method) && unreachable(failure)) queue()
        else reply(requestId, null, reason(failure))
      },
    )
  }
  const receive = (raw: unknown) => {
    const m = raw as FrameMessage
    if (!m || m.ramuInteractive !== 1 || m.instance !== instance) return
    if (m.type === 'tools' && Array.isArray(m.value)) functions.current = m.value.slice(0, 16)
    if (m.type === 'tool-result' && m.value && typeof m.value === 'object') {
      const result = m.value as { id: string; value?: unknown; error?: string }
      void invoke(computerId, 'artifacts.runReply', result.id, result.value ?? null, result.error).catch(() => {})
    }
    if (m.type === 'picked' && m.value && typeof m.value === 'object') setPicked(m.value as never)
    if (m.type === 'refresh' && m.value && typeof m.value === 'object') {
      const value = m.value as { at?: unknown; every?: unknown; running?: unknown }
      if (typeof value.at === 'number' && typeof value.every === 'number')
        setRefresh({ at: value.at, every: value.every, running: !!value.running })
    }
    // A pinned page's stat tiles are its card in Work, on every device.
    if (m.type === 'summary' && Array.isArray(m.value) && page?.pinned && !shared && online && !viewer)
      void invoke(computerId, 'artifacts.saveSummary', artifactId, (m.value as ArtifactStat[]).slice(0, 8)).catch(
        () => {},
      )
    if (m.type === 'error') {
      const value = (typeof m.value === 'string' ? { message: m.value } : (m.value ?? {})) as {
        message?: string
        steps?: string[]
      }
      setFrameError(String(value.message ?? say('An interaction failed.')))
      if (!shared && online && document)
        void invoke(computerId, 'artifacts.reportError', artifactId, {
          message: String(value.message ?? ''),
          version: document.reference.version,
          device: 'phone',
          steps: Array.isArray(value.steps) ? value.steps.map(String).slice(-20) : undefined,
        }).catch(() => {})
    }
    if (m.type === 'state' && !shared && online) {
      const next = readInteractiveState(m.value)
      if (next)
        void invoke(computerId, 'artifacts.saveState', artifactId, next, revision.current).then(
          (result) => {
            revision.current = result.revision
            if (!result.accepted) post({ type: 'restore', value: result.state })
          },
          () => {},
        )
    }
    if (m.type !== 'call' || !m.requestId || !m.value || typeof m.value !== 'object') return
    const { method, args } = m.value as { method: string; args: unknown[] }
    const requestId = m.requestId
    if (method === 'ai.run' || method === 'ai.flow') {
      if (shared || !online) return reply(requestId, null, say('Runs need the host. Reconnect and try again.'))
      const options = (args[1] ?? {}) as { shape?: unknown; maxSteps?: number; runId?: string; name?: string }
      const start =
        method === 'ai.flow'
          ? invoke(computerId, 'artifacts.runFlow', artifactId, String(args[0]), functions.current)
          : invoke(computerId, 'artifacts.runStart', artifactId, String(args[0]), {
              shape: options.shape,
              maxSteps: options.maxSteps,
              name: options.name,
              functions: functions.current,
            })
      void start.then(
        (runId) =>
          runId
            ? follow.current.set(runId, { requestId, stepRequestId: options.runId, shown: 0 })
            : reply(requestId, null, say('The run did not start.')),
        (failure) => reply(requestId, null, reason(failure)),
      )
      return
    }
    if (method === 'thread.start') {
      if (shared) return reply(requestId, null, say('Threads cannot be started through a share link.'))
      const prompt = String(args[0] ?? '')
      Alert.alert(say('The artifact asks to start a thread'), prompt, [
        { text: say('Cancel'), style: 'cancel', onPress: () => reply(requestId, null) },
        { text: say('Start thread'), onPress: () => void startThread(prompt).then(() => reply(requestId, null)) },
      ])
      return
    }
    call(requestId, method, args)
  }
  const run = (name: string) =>
    void invoke(computerId, 'artifacts.runFlow', artifactId, name, functions.current).then(
      (runId) => runId && follow.current.set(runId, { requestId: `toolbar-${runId}`, shown: 0 }),
      (failure) => Alert.alert(say('That didn’t work'), reason(failure)),
    )
  const ask = () =>
    void invoke(computerId, 'artifacts.ask', artifactId, question.trim()).then(setAnswer, (failure) =>
      Alert.alert(say('That didn’t work'), reason(failure)),
    )
  const pending = !shared && !viewer && page ? page.pendingGrants : []
  const runs = Object.entries(page?.capabilities.runs ?? {})
  const records = !!page?.capabilities.records && !!page.grants.records && !!page.grants.ai
  const answerValue = (answer?.answer ?? {}) as { text?: string; rows?: { label?: unknown; value?: unknown }[] }
  return (
    <Screen>
      <Header
        title={page ? `${page.icon} ${page.title}` : say('Artifacts')}
        subtitle={
          saved
            ? say('Saved copy · reconnect to see the current version')
            : refresh
              ? refresh.running
                ? say('Updating…')
                : Date.now() - refresh.at < 60_000
                  ? say('Updated just now')
                  : say('Updated {time} ago', { time: ago(refresh.at) })
              : document
                ? `v${document.reference.version}`
                : undefined
        }
        right={
          <View style={{ flexDirection: 'row' }}>
            {refresh ? (
              <HeaderButton
                icon={RefreshCw}
                label={say('Refresh now')}
                disabled={refresh.running}
                onPress={() => post({ type: 'refresh-now', value: null })}
              />
            ) : null}
            <HeaderButton icon={MoreHorizontal} label={say('Artifact actions')} onPress={() => setMenu(true)} />
          </View>
        }
      />
      <View style={{ flex: 1 }}>
        {error && !document ? (
          <T tone="text2" style={{ padding: space.l }}>
            {error}
          </T>
        ) : null}
        {page?.lastError && !shared ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.s,
              paddingHorizontal: space.l,
              paddingVertical: space.s,
              backgroundColor: c.fill,
            }}
          >
            <T size={font.caption} style={{ flex: 1 }} numberOfLines={2}>
              {say('This artifact hit an error: {message}', { message: page.lastError.message })}
            </T>
            {!viewer ? (
              <Button
                kind="secondary"
                title={say('Fix this')}
                onPress={() => {
                  const failure = page.lastError!
                  void startThread(
                    `Fix this error in my artifact. Reproduce it with artifact_preview, then show the fixed version with artifact_show {artifact: "${page.id}", changes}.\nError on ${failure.device ?? 'a device'} in v${failure.version}: ${failure.message}${failure.steps?.length ? `\nWhat the person did before it: ${failure.steps.join(' → ')}` : ''}`,
                  ).then(() => invoke(computerId, 'artifacts.clearError', artifactId))
                }}
              />
            ) : null}
          </View>
        ) : null}
        {conflicts.length ? (
          <View style={{ paddingHorizontal: space.l, paddingVertical: space.s, backgroundColor: c.badWash }}>
            <T size={font.caption}>{say('Some changes made offline were not saved:')}</T>
            {conflicts.map((conflict, index) => (
              <T key={index} size={font.caption} tone="text2">
                {conflict}
              </T>
            ))}
            <Button kind="ghost" title={say('Dismiss')} onPress={() => setConflicts([])} />
          </View>
        ) : null}
        {running ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.s,
              paddingHorizontal: space.l,
              paddingVertical: space.s,
            }}
          >
            <T size={font.caption} tone="text2" style={{ flex: 1 }} numberOfLines={2}>
              {running.steps.at(-1)?.text ?? running.task}
            </T>
            <Button
              kind="secondary"
              title={say('Stop')}
              onPress={() => void invoke(computerId, 'artifacts.runStop', running.id)}
            />
          </View>
        ) : null}
        {confirm ? (
          <View style={{ gap: space.s, paddingHorizontal: space.l, paddingVertical: space.s, backgroundColor: c.fill }}>
            <T>{confirm.text}</T>
            <View style={{ flexDirection: 'row', gap: space.s }}>
              <Button
                kind="secondary"
                title={say('Keep them')}
                onPress={() => {
                  setConfirm(null)
                  void invoke(computerId, 'artifacts.runConfirm', confirm.id, false)
                }}
              />
              <Button
                kind="destructive"
                title={say('Allow')}
                onPress={() => {
                  setConfirm(null)
                  void invoke(computerId, 'artifacts.runConfirm', confirm.id, true)
                }}
              />
            </View>
          </View>
        ) : null}
        {picked ? (
          <View style={{ gap: space.s, paddingHorizontal: space.l, paddingVertical: space.s }}>
            <T size={font.caption} tone="text2" numberOfLines={1}>
              {picked.text || picked.selector}
            </T>
            <TextField
              autoFocus
              accessibilityLabel={say('What should change here?')}
              placeholder={say('What should change here?')}
              value={change}
              onChangeText={setChange}
            />
            <View style={{ flexDirection: 'row', gap: space.s }}>
              <Button kind="ghost" title={say('Cancel')} onPress={() => setPicked(null)} />
              <Button
                title={say('Ask')}
                disabled={!change.trim()}
                onPress={() => {
                  void startThread(
                    `${change.trim()}\nChange only this element of the artifact (the person pointed at it): ${picked.selector}\nIts text: ${JSON.stringify(picked.text)}\nIts HTML: ${picked.html}`,
                    picked.selector,
                  )
                  setPicked(null)
                  setChange('')
                }}
              />
            </View>
          </View>
        ) : null}
        {about !== null ? (
          <View style={{ gap: space.s, paddingHorizontal: space.l, paddingVertical: space.s }}>
            <TextField
              autoFocus
              multiline
              accessibilityLabel={say('Ask about this artifact')}
              placeholder={say('Ask about this artifact')}
              value={about}
              onChangeText={setAbout}
              style={{ minHeight: 64 }}
            />
            <T size={font.caption} tone="text2">
              {say('A new thread starts with this artifact attached. It works with its usual access and approvals.')}
            </T>
            <View style={{ flexDirection: 'row', gap: space.s }}>
              <Button kind="ghost" title={say('Cancel')} onPress={() => setAbout(null)} />
              <Button
                title={say('Start thread')}
                disabled={!about.trim()}
                onPress={() => {
                  void startThread(about.trim())
                  setAbout(null)
                }}
              />
            </View>
          </View>
        ) : null}
        {records && online ? (
          <View style={{ flexDirection: 'row', gap: space.s, paddingHorizontal: space.l, paddingVertical: space.s }}>
            <TextField
              accessibilityLabel={say('Ask this artifact')}
              placeholder={say('Ask this artifact, such as “how much on food in March?”')}
              value={question}
              onChangeText={setQuestion}
              onSubmitEditing={ask}
              returnKeyType="send"
              style={{ flex: 1 }}
            />
          </View>
        ) : null}
        {answer ? (
          <View style={{ gap: 4, paddingHorizontal: space.l, paddingBottom: space.s }}>
            <T>{answer.status === 'done' ? (answerValue.text ?? '') : (answer.error ?? say('No answer.'))}</T>
            {(Array.isArray(answerValue.rows) ? answerValue.rows : []).slice(0, 8).map((row, index) =>
              typeof row?.value === 'number' ? (
                <T key={index} size={font.caption} tone="text2">
                  {String(row.label ?? '')}: {row.value.toLocaleString()}
                </T>
              ) : null,
            )}
            <View style={{ flexDirection: 'row', gap: space.s }}>
              {answer.status === 'done' ? (
                <Button
                  kind="secondary"
                  title={say('Keep as a panel')}
                  onPress={() =>
                    void startThread(
                      `Add a panel to my artifact that always shows the answer to "${question}" from its records (today it is: ${answerValue.text ?? ''}). Compute it with ramuContent.records, not a model call, and show the new version with artifact_show.`,
                    )
                  }
                />
              ) : null}
              <Button kind="ghost" title={say('Close')} onPress={() => setAnswer(null)} />
            </View>
          </View>
        ) : null}
        {frameError ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.l }}>
            <T size={font.caption} tone="text2" style={{ flex: 1 }}>
              {frameError}
            </T>
            <Button
              kind="ghost"
              title={say('Reload')}
              onPress={() => {
                setFrameError('')
                setGeneration((n) => n + 1)
              }}
            />
          </View>
        ) : null}
        {document ? (
          <InteractiveFrame
            html={html}
            title={page?.title ?? document.reference.title}
            origin={document.reference.id}
            instance={instance}
            height={Math.max(320, screenHeight - 140)}
            theme={theme}
            messages={messages}
            maxMessage={3_500_000}
            onMessage={receive}
            onStop={() => setFrameError(say('Content stopped. Reload to try again.'))}
          />
        ) : null}
      </View>
      <Sheet open={menu} onClose={() => setMenu(false)} title={page?.title ?? say('Artifacts')}>
        <View style={{ padding: space.l, gap: space.m }}>
          {runs.length && !shared ? (
            <Card>
              {runs.map(([name, declared]) => (
                <Row
                  key={name}
                  disabled={!online || !!running}
                  onPress={() =>
                    afterMenu(() => {
                      run(name)
                    })
                  }
                >
                  <T>{declared.label}</T>
                </Row>
              ))}
            </Card>
          ) : null}
          <Card>
            {!shared && !viewer ? (
              <Row
                onPress={() =>
                  afterMenu(() => {
                    post({ type: 'pick', value: true })
                  })
                }
              >
                <T>{say('Edit')}</T>
              </Row>
            ) : null}
            {!shared && !viewer ? (
              <Row
                onPress={() =>
                  afterMenu(() => {
                    setAbout('')
                  })
                }
              >
                <T>{say('Ask about this')}</T>
              </Row>
            ) : null}
            {page && online && !shared && !viewer ? (
              <Row
                onPress={() => {
                  setMenu(false)
                  void invoke(computerId, 'artifacts.update', artifactId, { pinned: !page.pinned }).then(
                    (next) => setPage(next),
                    (failure) => Alert.alert(say('That didn’t work'), reason(failure)),
                  )
                }}
              >
                <T>{page.pinned ? say('Unpin') : say('Pin to top')}</T>
              </Row>
            ) : null}
            {online && !shared ? (
              <Row
                onPress={() =>
                  void invoke(computerId, 'artifacts.versions', artifactId).then(setVersions, () => setVersions([]))
                }
              >
                <T>{say('Versions')}</T>
              </Row>
            ) : null}
            {page && !shared && !viewer ? (
              <Row
                onPress={() =>
                  afterMenu(() => {
                    setSettingsOpen(true)
                  })
                }
              >
                <T>{say('Artifact settings')}</T>
              </Row>
            ) : null}
            {page && online && !shared && !viewer ? (
              <Row
                onPress={() =>
                  afterMenu(() => {
                    setMakingProject(true)
                  })
                }
              >
                <T>{say('Make it a project…')}</T>
              </Row>
            ) : null}
            {page && online && !shared && !viewer ? (
              <Row
                accessibilityHint={say('The site is public: anyone with its address can open it, without Ramu.')}
                onPress={() =>
                  afterMenu(() => {
                    // One that keeps records or uses a model needs a server of its own, so it becomes a project.
                    if (publishChoice(page).kind === 'project') setMakingProject(true)
                    else setPublishing(true)
                  })
                }
              >
                <T>{publishLabel(page, say)}</T>
              </Row>
            ) : null}
            {page?.published && !shared ? (
              <Row
                onPress={() => {
                  setMenu(false)
                  void openLink(page.published!.url)
                }}
              >
                <T>{say('Open live site')}</T>
              </Row>
            ) : null}
            {page && online && !shared && !viewer ? (
              <Row
                disabled={duplicating}
                onPress={() => {
                  setMenu(false)
                  setDuplicating(true)
                  invoke(computerId, 'artifacts.duplicate', artifactId)
                    .then((copy) => {
                      showToast(say('Duplicated as {0}', { 0: copy.title }), undefined, { success: true })
                      afterDismissals(() =>
                        router.push({
                          pathname: '/artifact/[computer]/[id]',
                          params: { computer: computerId, id: copy.id },
                        }),
                      )
                    })
                    .catch((failure: unknown) => showError(reason(failure), { again: true }))
                    .finally(() => setDuplicating(false))
                }}
              >
                <T>{duplicating ? say('Duplicating…') : say('Duplicate')}</T>
              </Row>
            ) : null}
            <Row
              onPress={() =>
                afterMenu(() => {
                  void shareContent({
                    title: page?.title,
                    message: `${page?.title ?? ''} ${artifactLink({ computerId, artifactId, ...(shared ? { share: shared.token } : {}) })}`,
                    url: artifactLink({ computerId, artifactId, ...(shared ? { share: shared.token } : {}) }),
                  })
                })
              }
            >
              <T>{say('Add to Home Screen or share')}</T>
            </Row>
            {document && editableSource(document) !== null && online && (shared ? !!shared.editor : !viewer) ? (
              <Row
                onPress={() =>
                  afterMenu(() => {
                    const text = editableSource(document)
                    if (text !== null)
                      setEditing({
                        base: document.reference.version,
                        text,
                        ...(page?.kind === 'doc' ? { blocks: docBlocks(text) } : {}),
                      })
                  })
                }
              >
                <T>{say('Edit text')}</T>
              </Row>
            ) : null}
            {(document ? kindExports(document, theme) : []).map(({ format, file }) => (
              <Row
                key={format}
                onPress={() =>
                  afterMenu(() => {
                    void shareFile(file).catch(() => setError(say('Could not share this content. Try again.')))
                  })
                }
              >
                <T>{say(SHARE_LABELS[format])}</T>
              </Row>
            ))}
            {page && online && !shared && !viewer
              ? hostExportFormats(page.kind).map((format) => (
                  <Row
                    key={format}
                    onPress={() =>
                      afterMenu(() => {
                        void invoke(computerId, 'artifacts.export', artifactId, document?.reference.version, format)
                          .then(shareFile)
                          .catch(() => setError(say('Could not share this content. Try again.')))
                      })
                    }
                  >
                    <T>{say(HOST_SHARE_LABELS[format])}</T>
                  </Row>
                ))
              : null}
          </Card>
          {page && !shared && declaredCapabilities(page.capabilities).length ? (
            <T size={font.caption} tone="text2">
              {say('Change what this artifact may use in Artifact settings on the desktop.')}
            </T>
          ) : null}
          {versions?.map((version) => (
            <Card key={version.reference.version} style={{ padding: space.m, gap: space.s }}>
              {version.preview ? (
                <Image source={{ uri: version.preview }} resizeMode="contain" style={{ height: 160, width: '100%' }} />
              ) : null}
              <T weight="600">v{version.reference.version}</T>
              <T tone="text2">{version.reference.changes ?? version.reference.summary}</T>
              {version.reference.version !== page?.version && !viewer ? (
                <Button
                  kind="secondary"
                  title={say('Restore v{version}', { version: version.reference.version })}
                  onPress={() => {
                    setVersions(null)
                    setMenu(false)
                    void invoke(computerId, 'artifacts.restoreVersion', artifactId, version.reference.version).then(
                      () => load(),
                    )
                  }}
                />
              ) : null}
            </Card>
          ))}
        </View>
      </Sheet>
      <Sheet
        presentation="screen"
        scroll={false}
        open={!!editing}
        onClose={() => setEditing(null)}
        title={say('Edit text')}
      >
        {editing ? (
          <SheetScrollView contentContainerStyle={{ padding: space.l, gap: space.m }}>
            {page?.kind === 'doc' ? (
              <Button
                title={editing.blocks ? say('Edit Markdown') : say('Edit as formatted text')}
                kind="secondary"
                onPress={() =>
                  setEditing(
                    editing.blocks
                      ? { base: editing.base, text: withDocBlocks(editing.text, editing.blocks) }
                      : { ...editing, blocks: docBlocks(editing.text) },
                  )
                }
              />
            ) : null}
            {editing.blocks ? (
              editing.blocks.map((block, index) => {
                const change = (patch: Partial<DocBlock>) =>
                  setEditing({
                    ...editing,
                    blocks: editing.blocks!.map((entry, at) => (at === index ? { ...entry, ...patch } : entry)),
                  })
                return (
                  <View
                    key={index}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'flex-start',
                      gap: space.s,
                      paddingLeft: block.level * 16,
                      ...(block.kind === 'quote'
                        ? { borderLeftWidth: 3, borderLeftColor: c.line, paddingLeft: space.s }
                        : {}),
                    }}
                  >
                    {block.kind === 'item' ? <T style={{ paddingTop: 10 }}>•</T> : null}
                    {block.kind === 'task' ? (
                      <Pressable
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: !!block.done }}
                        accessibilityLabel={block.text}
                        onPress={() => change({ done: !block.done })}
                        hitSlop={8}
                        style={{ paddingTop: 8 }}
                      >
                        <T>{block.done ? '☑' : '☐'}</T>
                      </Pressable>
                    ) : null}
                    <TextInput
                      accessibilityLabel={say('Block {number}', { number: index + 1 })}
                      multiline
                      onChangeText={(text) => change({ text })}
                      style={{
                        flex: 1,
                        color: c.text,
                        paddingVertical: 6,
                        fontSize: block.kind === 'heading' ? Math.max(font.body, 26 - block.level * 2) : font.body,
                        fontWeight: block.kind === 'heading' ? '700' : '400',
                        fontStyle: block.kind === 'quote' ? 'italic' : 'normal',
                        textDecorationLine: block.kind === 'task' && block.done ? 'line-through' : 'none',
                      }}
                    >
                      {inlineRuns(block.text).map((run, at) => (
                        <Text
                          key={at}
                          style={
                            run.style === 'marker'
                              ? { color: c.text2 }
                              : run.style === 'bold'
                                ? { fontWeight: '700' }
                                : run.style === 'italic'
                                  ? { fontStyle: 'italic' }
                                  : run.style === 'code'
                                    ? { fontFamily: 'Menlo', backgroundColor: c.fill }
                                    : run.style === 'link'
                                      ? { color: c.accent, textDecorationLine: 'underline' }
                                      : undefined
                          }
                        >
                          {run.text}
                        </Text>
                      ))}
                    </TextInput>
                  </View>
                )
              })
            ) : (
              <TextInput
                accessibilityLabel={say('Markdown')}
                multiline
                autoFocus
                textAlignVertical="top"
                value={editing.text}
                onChangeText={(text) => setEditing({ ...editing, text })}
                style={{
                  minHeight: 320,
                  flex: 1,
                  color: c.text,
                  fontSize: font.control,
                  fontFamily: 'Menlo',
                  backgroundColor: c.fill,
                  borderRadius: radius.s,
                  padding: space.m,
                }}
              />
            )}
            <T size={font.caption} tone="text2">
              {say('Saving makes v{version}, marked Edited by you.', { version: editing.base + 1 })}
            </T>
            <Button
              title={say('Save')}
              disabled={savingEdit}
              onPress={() => {
                setSavingEdit(true)
                Promise.resolve()
                  .then(() => (editing.blocks ? withDocBlocks(editing.text, editing.blocks) : editing.text))
                  // Through an editing share link, the save names the link's editor.
                  .then((text) =>
                    shared?.editor
                      ? invoke(computerId, 'artifacts.shareEditSource', shared.token, editing.base, text)
                      : invoke(computerId, 'artifacts.editSource', artifactId, editing.base, text),
                  )
                  .then(() => {
                    setEditing(null)
                    void load()
                  })
                  // A newer version or a problem in the text keeps the edit open, so nothing typed is lost.
                  .catch((failure) => Alert.alert(say('That didn’t work'), reason(failure)))
                  .finally(() => setSavingEdit(false))
              }}
            />
          </SheetScrollView>
        ) : null}
      </Sheet>
      <SheetSlot>
        {page && pending.length ? (
          <Sheet
            open
            onClose={() => void invoke(computerId, 'artifacts.grant', artifactId, denyAll(page)).then(() => load())}
            title={say('{title} asks to', { title: page.title })}
          >
            <View style={{ padding: space.l, gap: space.m }}>
              {pending.map((name) => (
                <View key={name} style={{ gap: 2 }}>
                  <T>• {grantText(say, name, page)}</T>
                  {name === 'mail' || name === 'calendar' ? (
                    <T size={font.caption} tone="text2" style={{ paddingLeft: space.m }}>
                      {accounts.filter((account) => account[name]).length
                        ? accounts
                            .filter((account) => account[name])
                            .map((account) => account.label)
                            .join(', ')
                        : say(
                            'No Google or Microsoft account is signed in with this on. Add one in Customize → Connectors.',
                          )}
                    </T>
                  ) : null}
                </View>
              ))}
              <T size={font.caption} tone="text2">
                {say('The artifact never sees your keys or other artifacts. Change this later in Artifact settings.')}
              </T>
              <Button
                title={say('Allow')}
                onPress={() =>
                  void invoke(computerId, 'artifacts.grant', artifactId, allowAll(page, accounts)).then(() => load())
                }
              />
              <Button
                kind="ghost"
                title={say('Not now')}
                onPress={() => void invoke(computerId, 'artifacts.grant', artifactId, denyAll(page)).then(() => load())}
              />
            </View>
          </Sheet>
        ) : null}
      </SheetSlot>
      {page && publishing ? (
        <PublishSheet
          open={publishing}
          onClose={() => setPublishing(false)}
          page={page}
          computerId={computerId}
          onPublished={setPage}
        />
      ) : null}
      {page && makingProject ? (
        <MakeProjectSheet
          open={makingProject}
          onClose={() => setMakingProject(false)}
          page={page}
          computerId={computerId}
        />
      ) : null}
      {page && settingsOpen ? (
        <ArtifactSettings
          computerId={computerId}
          page={page}
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          onChanged={() => void load()}
          onDeleted={() => {
            setSettingsOpen(false)
            router.back()
          }}
        />
      ) : null}
    </Screen>
  )
}

function grantText(say: ReturnType<typeof useSay>, name: ArtifactCapability, page: ArtifactInfo): string {
  const c = page.capabilities
  switch (name) {
    case 'records':
      return say('Keeps records on this host: {list}', { list: Object.keys(c.records ?? {}).join(', ') })
    case 'ai':
      return say('Uses a model on this host: {purpose}. The model sees only what the artifact sends it.', {
        purpose: c.ai?.purpose ?? '',
      })
    case 'camera':
      return say('Uses photos you choose: {purpose}', { purpose: c.camera?.purpose ?? '' })
    case 'notify':
      return say('Sends notifications: {purpose}. Their text reaches your phone through its push service.', {
        purpose: c.notify?.purpose ?? '',
      })
    case 'folder':
      return say('Reads one project folder: {path}', { path: c.folder?.path ?? '' })
    case 'ramu':
      return say('Reads what you see in Ramu, read-only: {purpose}', { purpose: c.ramu?.purpose ?? '' })
    case 'mail':
      return say(
        'Reads your mail, read-only: {purpose}. It sees senders, subjects and snippets, and a message’s text when it opens one; it never sends.',
        { purpose: c.mail?.purpose ?? '' },
      )
    case 'calendar':
      return say('Reads your calendar events, read-only: {purpose}', { purpose: c.calendar?.purpose ?? '' })
  }
}

function allowAll(page: ArtifactInfo, accounts: ArtifactAccount[]) {
  const allowed = (kind: 'mail' | 'calendar') => {
    const ids = accounts.filter((account) => account[kind]).map((account) => account.id)
    return ids.length ? ids : false
  }
  const declared = declaredCapabilities(page.capabilities)
  // An older host may still ask about a capability this phone no longer knows; that one stays unanswered.
  return Object.fromEntries(
    page.pendingGrants
      .filter((name) => declared.includes(name))
      .map((name) => [
        name,
        name === 'ai'
          ? {
              model: page.capabilities.ai?.quality ?? 'fast',
              daily: page.capabilities.ai?.daily ?? 200,
              // MCP connectors are granted one by one in Artifact settings on the desktop.
              ...(page.capabilities.ai?.web ? { web: true } : {}),
            }
          : name === 'ramu'
            ? (page.capabilities.ramu?.sources ?? [])
            : name === 'mail' || name === 'calendar'
              ? allowed(name)
              : true,
      ]),
  )
}

function denyAll(page: ArtifactInfo) {
  return Object.fromEntries(page.pendingGrants.map((name) => [name, false]))
}

/** The menu's publish row: Update live site while the live copy is behind, Publish to the web otherwise. */
function publishLabel(page: ArtifactInfo, say: ReturnType<typeof useSay>): string {
  const choice = publishChoice(page)
  return choice.kind === 'publish' && choice.outdated ? say('Update live site') : say('Publish to the web…')
}
