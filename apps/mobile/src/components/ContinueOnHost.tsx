import { ActionError } from './Screen'
import { RowAction, RowActions, TranscriptRow } from './TranscriptRow'
import { offerThreadUndo } from './ChatActions'
import { confirmArchive } from './threadRoutines'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { ArrowUpRight, X } from '../icons'
import {
  broughtBack,
  CHAT_BLOCKS,
  chatStays,
  losesInstructions,
  CONTINUE_HOSTS,
  latestReply,
  prepareTargets,
  startTargets,
  type ContinuationPackage,
  type ContinuedEvent,
  type TargetPlan,
  type TargetProblem,
} from '@ramu/shared/continuation'
import { isConversation } from '@ramu/shared/chat/conversations'
import type { PortableTool } from '@ramu/shared/toolSync'
import { ACCESS_LABELS } from '@ramu/shared/accessLabels'
import type { AgentEvent, AgentSessionInfo, AgentSettings } from '@ramu/shared/types'
import { correlationId } from '../runtime/correlationId'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { font, space, useTheme } from '../theme'
import { Button, IconButton, Segmented, Sheet, T, TextField } from './ui'
import { pickFolder } from '../runtime/folderPick'
import { ModelChip, pickFiles, type AttachmentSource } from './Composer'
import { uploadFile } from '../runtime/uploadFile'
import { choiceOf, withPickedModel } from '../runtime/modelPick'
import type { PickedFile } from '../runtime/pickedFiles'
import { afterDismissals } from '../runtime/presentation'

/** As many files as a message in the composer takes. */
const MAX_FILES = 10

const ACCESS_MODES = Object.keys(ACCESS_LABELS) as AgentSettings['access'][]

type Invoke = (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>

/** The skills and MCP servers the conversation used that the other host lacks, with one way to send them for review there. */
function MissingTools({
  used,
  targetId,
  targetName,
  from,
}: {
  used: PortableTool[]
  targetId: string
  targetName: string
  from: string
}) {
  const say = useSay()
  const { invoke } = useStore()
  const [missing, setMissing] = useState<PortableTool[]>([])
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!used.length) return
    let live = true
    void invoke(targetId, 'toolSync.compare', used).then(
      (states) => live && setMissing(used.filter((_tool, index) => states[index]?.state !== 'same')),
      () => {},
    )
    return () => {
      live = false
    }
  }, [used, targetId]) // eslint-disable-line react-hooks/exhaustive-deps -- `invoke` is stable per store
  if (!missing.length) return null
  const names = missing.map((tool) => tool.name).join(', ')
  const install = () =>
    void invoke(targetId, 'toolSync.receive', missing, from).then(
      () => setSent(true),
      (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)),
    )
  return (
    <>
      <T size={font.control} tone="need">
        {say(sent ? 'Waiting for review on {0}: {1}' : 'Not on {0}: {1}', { 0: targetName, 1: names })}
      </T>
      {sent ? null : <Button kind="secondary" title={say('Install there')} onPress={install} />}
      {error ? <ActionError size={font.caption}>{error}</ActionError> : null}
    </>
  )
}

/** The phone's Continue on another host: the same rows, hosts and one confirmation as the desktop. */
export function ContinueOnHostSheet({
  chat,
  targetId,
  onClose,
}: {
  chat: Chat
  targetId: string | null
  onClose: () => void
}) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  const invoke = store.invoke as unknown as Invoke
  // A chat has no project, so its sheet shows only what stays and what it runs on there.
  const inChat = isConversation(chat)
  const here = store.computers.find((pc) => pc.id === chat.computerId)
  const available = store.computers.filter((pc) => pc.id !== chat.computerId && pc.status === 'online')
  const [targets, setTargets] = useState<string[]>([])
  const [pack, setPack] = useState<ContinuationPackage | null>(null)
  const [plans, setPlans] = useState<Record<string, TargetPlan | TargetProblem>>({})
  const [named, setNamed] = useState<Record<string, boolean>>({})
  // A host that would commit as another email is chosen only after Continue anyway.
  const [acknowledged, setAcknowledged] = useState<Record<string, boolean>>({})
  const [outcomes, setOutcomes] = useState<Record<string, string | null>>({})
  const [keys] = useState(() => new Map<string, { key: string; cloneId: string }>())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  // Files stay on this phone until the thread starts; each host it starts on then gets its own copy.
  const [files, setFiles] = useState<PickedFile[]>([])
  // The host whose models the picker shows, and whether it is open.
  const [modelHost, setModelHost] = useState<string | null>(null)
  const [choosingModel, setChoosingModel] = useState(false)
  // The sheet steps aside while the folder browser, a file picker or the model picker is up, then comes back as it was.
  const [picking, setPicking] = useState(false)
  if (targetId && !targets.length) setTargets([targetId])
  const [used, setUsed] = useState<PortableTool[]>([])
  const open = !!targetId
  useEffect(() => {
    if (!open) return
    let live = true
    void store.invoke(chat.computerId, 'toolSync.usedBy', chat.taskId).then(
      (tools) => live && setUsed(tools),
      () => {},
    )
    return () => {
      live = false
    }
  }, [open, chat.computerId, chat.taskId]) // eslint-disable-line react-hooks/exhaustive-deps -- `invoke` is stable per store
  const key = targets.join(',')
  useEffect(() => {
    if (!key) return
    let live = true
    setError('')
    void prepareTargets(invoke, { hostId: chat.computerId, taskId: chat.taskId }, key.split(','), inChat).then(
      (result) => {
        if (!live) return
        setPack(result.pack)
        setPlans(result.plans)
      },
      (cause: unknown) => live && setError(cause instanceof Error ? cause.message : String(cause)),
    )
    return () => {
      live = false
    }
  }, [key, chat.computerId, chat.taskId, inChat]) // eslint-disable-line react-hooks/exhaustive-deps -- `invoke` is stable per store
  const close = () => {
    setTargets([])
    setPack(null)
    setPlans({})
    setOutcomes({})
    setFiles([])
    setNote('')
    onClose()
  }
  const name = (id: string) => available.find((pc) => pc.id === id)?.name ?? ''
  const repo = pack?.repo
  const pending = targets.filter((id) => outcomes[id] !== null)
  /** Hosts are compared by Git author email: the warning names both before anything crosses. */
  const warning = (id: string) => {
    const plan = plans[id]
    return plan &&
      !('error' in plan) &&
      pack?.gitEmail &&
      plan.gitEmail &&
      pack.gitEmail.toLowerCase() !== plan.gitEmail.toLowerCase()
      ? say('This thread is {0}. On {1} it would run as {2}.', { 0: pack.gitEmail, 1: name(id), 2: plan.gitEmail })
      : null
  }
  const ready = pending.every((id) => {
    const plan = plans[id]
    return plan && !('error' in plan) && (plan.match?.by !== 'name' || named[id]) && (!warning(id) || acknowledged[id])
  })
  const start = async () => {
    if (!pack || !here) return
    setBusy(true)
    setError('')
    try {
      const result = await startTargets(invoke, {
        pack,
        from: { hostId: here.id, hostName: here.name, taskId: chat.taskId, title: pack.title },
        note,
        attach: async (hostId) => {
          const ids: string[] = []
          for (const file of files) ids.push((await uploadFile(store, hostId, file)).id)
          return ids
        },
        targets: pending.map((id) => {
          if (!keys.has(id)) keys.set(id, { key: correlationId(), cloneId: correlationId() })
          return { id, name: name(id), plan: plans[id] as TargetPlan, useNamed: !!named[id], ...keys.get(id)! }
        }),
      })
      const next = { ...outcomes, ...result }
      setOutcomes(next)
      if (targets.every((id) => next[id] === null)) close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }
  const changeParent = (id: string, plan: TargetPlan) => {
    setPicking(true)
    afterDismissals(() => {
      void pickFolder(() =>
        router.push({ pathname: '/folders', params: { purpose: 'parent', start: plan.parent, computer: id } }),
      ).then((parent) => {
        if (parent) setPlans((current) => ({ ...current, [id]: { ...plan, parent } }))
        setPicking(false)
      })
    })
  }
  const attach = (kind: AttachmentSource) => {
    setPicking(true)
    afterDismissals(() => {
      void pickFiles(store, chat.computerId, kind, MAX_FILES - files.length)
        .then(
          (picked) => {
            if (picked.length + files.length > MAX_FILES) setError(say('Attach up to ten files per message.'))
            setFiles((current) => [...current, ...picked].slice(0, MAX_FILES))
          },
          (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)),
        )
        .finally(() => setPicking(false))
    })
  }
  const chooseModel = (id: string) => {
    setModelHost(id)
    setPicking(true)
    afterDismissals(() => setChoosingModel(true))
  }
  const modelPlan = modelHost ? plans[modelHost] : undefined
  const line = (text: string, tone?: 'bad' | 'need' | 'text2') => (
    <T key={text} size={font.control} tone={tone}>
      {text}
    </T>
  )
  const title =
    targets.length > 1
      ? say('Continue on {0} hosts', { 0: targets.length })
      : say('Continue on {0}', { 0: name(targets[0] ?? '') })
  return (
    <>
      <Sheet open={!!targetId && !picking} onClose={() => !busy && !picking && close()} title={title}>
        <View style={{ padding: space.l, gap: space.s }}>
          <T size={font.caption} tone="text2">
            {say(
              inChat
                ? 'The conversation travels with secrets removed and goes on there as a project. This project stays here, and that host may use a different provider account.'
                : 'The conversation travels with secrets removed, and can quote code and uncommitted content. Files stay here, and that host may use a different provider account.',
            )}
          </T>
          {!pack && !error ? line(say('Loading…')) : null}
          {pack?.problem === 'no-remote'
            ? line(
                say(
                  'This repository has no Git remote, so another host has nothing to start from. Add a remote and push first.',
                ),
                'bad',
              )
            : null}
          {pack?.problem === 'several-repositories'
            ? line(
                say('A multi-repository workspace must already exist on that host. This one has no match there yet.'),
                'bad',
              )
            : null}
          {pack?.problem === 'update-host'
            ? line(
                say('This host runs an older Ramu that cannot continue a project elsewhere. Update Ramu on it first.'),
                'bad',
              )
            : null}
          {pack?.problem === 'no-agent'
            ? line(
                say(
                  inChat
                    ? 'This project has no conversation to continue yet.'
                    : 'This thread has no conversation to continue yet.',
                ),
                'bad',
              )
            : null}
          {pack?.running
            ? line(
                say(
                  inChat
                    ? 'Stop this project first. A running agent cannot move.'
                    : 'Stop this thread first. A running agent cannot move.',
                ),
                'bad',
              )
            : null}
          {pack?.chat ? chatStays(pack.chat).map(({ text, values }) => line(say(text, values))) : null}
          {pack
            ? losesInstructions(
                pack,
                targets.map((id) => ({ id, plan: plans[id] })),
              ).map(({ id }) =>
                line(
                  say('Update Ramu on {0} to take this project’s instructions there. It continues without them.', {
                    0: name(id),
                  }),
                  'need',
                ),
              )
            : null}
          {repo
            ? line(
                repo.pushed
                  ? say('Starts from {0} at {1}', { 0: repo.branch, 1: repo.commit.slice(0, 7) })
                  : say('{0} is not pushed, so that host starts from its default branch', { 0: repo.branch }),
              )
            : null}
          {repo && (repo.dirtyFiles || repo.unpushed)
            ? line(
                say('Left behind: {0} changed files and {1} unpushed commits. Commit and push first to bring them.', {
                  0: repo.dirtyFiles,
                  1: repo.unpushed,
                }),
                'need',
              )
            : null}
          {pack?.queued ? line(say('{0} queued messages stay here', { 0: pack.queued })) : null}
          {repo || (pack?.chat && !pack.problem)
            ? targets.map((id) => {
                const plan = plans[id]
                const outcome = outcomes[id]
                return (
                  <View key={id} style={{ gap: space.xs, paddingTop: space.s }}>
                    <T weight="600">{name(id)}</T>
                    {outcome === null ? (
                      line(say('Started'), 'text2')
                    ) : !plan ? (
                      line(say('Loading…'), 'text2')
                    ) : 'error' in plan ? (
                      line(plan.blocked ? say(CHAT_BLOCKS[plan.blocked], { 0: name(id) }) : plan.error, 'bad')
                    ) : (
                      <>
                        {!repo ? null : plan.match?.by === 'name' && !named[id] ? (
                          <>
                            {line(say('{0} has the same name but a different remote.', { 0: plan.match.name }))}
                            <Button
                              kind="secondary"
                              title={say('Use {0}', { 0: plan.match.name })}
                              onPress={() => setNamed({ ...named, [id]: true })}
                            />
                          </>
                        ) : plan.match ? (
                          line(say('Repository: {0}', { 0: plan.match.name }))
                        ) : (
                          <>
                            {line(
                              say('Set up on {0}: clones {1} into {2}', {
                                0: name(id),
                                1: repo.repoName,
                                2: plan.parent,
                              }),
                            )}
                            <Button
                              kind="secondary"
                              title={say('Change…')}
                              accessibilityLabel={say('Change where the repository goes')}
                              disabled={busy}
                              onPress={() => changeParent(id, plan)}
                            />
                          </>
                        )}
                        {line(
                          say('Runs {0} with {1}', {
                            0: plan.settings.model || plan.settings.provider,
                            1: say(ACCESS_LABELS[plan.settings.access]),
                          }),
                          'text2',
                        )}
                        {/* That host's default access to start with; the person may choose another. */}
                        <Segmented
                          small
                          value={plan.settings.access}
                          onChange={(access) =>
                            !busy &&
                            setPlans((current) => ({
                              ...current,
                              [id]: { ...plan, settings: { ...plan.settings, access } },
                            }))
                          }
                          options={ACCESS_MODES.map((key) => ({ key, label: say(ACCESS_LABELS[key]) }))}
                        />
                        {/* That host's own models; the picker says when they could not be read and asks again. */}
                        <Button
                          kind="secondary"
                          title={say('Change model')}
                          disabled={busy}
                          onPress={() => chooseModel(id)}
                        />
                        <MissingTools used={used} targetId={id} targetName={name(id)} from={here?.name ?? ''} />
                        {warning(id) ? line(warning(id)!, 'need') : null}
                        {warning(id) && !acknowledged[id] ? (
                          <Button
                            kind="secondary"
                            title={say('Continue anyway')}
                            onPress={() => setAcknowledged({ ...acknowledged, [id]: true })}
                          />
                        ) : null}
                        {outcome ? line(outcome, 'bad') : null}
                      </>
                    )}
                  </View>
                )
              })
            : null}
          {available.length > 1 ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, alignItems: 'center' }}>
              <T size={font.caption} tone="text2">
                {say('Hosts')}
              </T>
              {/* Every other host, the one the menu suggested first among them: pick another, or add more. */}
              {[...available]
                .sort((a, b) => Number(b.id === targetId) - Number(a.id === targetId))
                .map((pc) => {
                  const on = targets.includes(pc.id)
                  return (
                    <Button
                      key={pc.id}
                      kind={on ? 'secondary' : 'ghost'}
                      title={pc.name}
                      disabled={busy || (!on && targets.length >= CONTINUE_HOSTS)}
                      onPress={() => setTargets(on ? targets.filter((other) => other !== pc.id) : [...targets, pc.id])}
                    />
                  )
                })}
            </View>
          ) : null}
          <TextField placeholder={say('Add a message')} value={note} onChangeText={setNote} />
          {files.map((file, index) => (
            <View key={`${file.uri}:${index}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
              <T size={font.control} numberOfLines={1} style={{ flex: 1 }}>
                {file.name}
              </T>
              <IconButton
                icon={X}
                label={say('Remove {0}', { 0: file.name })}
                onPress={() => setFiles((current) => current.filter((_, at) => at !== index))}
              />
            </View>
          ))}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
            <Button
              kind="ghost"
              title={say('Attach a file')}
              disabled={busy || files.length >= MAX_FILES}
              onPress={() => attach('document')}
            />
            <Button
              kind="ghost"
              title={say('Choose a photo')}
              disabled={busy || files.length >= MAX_FILES}
              onPress={() => attach('photos')}
            />
          </View>
          {error ? line(error, 'bad') : null}
          <Button
            title={busy ? say('Starting…') : title}
            disabled={!pack || !!pack.problem || pack.running || !ready || !pending.length || busy}
            onPress={() => void start()}
          />
          <Button kind="ghost" title={say('Cancel')} disabled={busy} onPress={close} />
        </View>
      </Sheet>
      {modelHost && modelPlan && !('error' in modelPlan) ? (
        <ModelChip
          value={choiceOf(modelPlan.settings)}
          computerId={modelHost}
          logins={false}
          open={choosingModel}
          onChange={(choice) =>
            setPlans((current) => {
              const plan = current[modelHost]
              return plan && !('error' in plan)
                ? { ...current, [modelHost]: { ...plan, settings: withPickedModel(plan.settings, choice) } }
                : current
            })
          }
          onClose={() => {
            setChoosingModel(false)
            afterDismissals(() => setPicking(false))
          }}
        />
      ) : null}
    </>
  )
}

/** Links the original to its continuation; nothing comes back or gets archived unless the person asks. */
export function ContinuedCard({ event, chat }: { event: ContinuedEvent; chat: Chat }) {
  const { c } = useTheme()
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const inChat = isConversation(chat)
  const invoke = store.invoke as unknown as Invoke
  // A host that took the thread over names itself by its durable id, which this phone knows its own way.
  const target = store.computers.find((pc) => pc.id === event.hostId || pc.hostId === event.hostId)?.id ?? event.hostId
  const [error, setError] = useState('')
  const bringBack = async () => {
    setError('')
    try {
      const sessions = (await invoke(target, 'agent.list', event.taskId)) as AgentSessionInfo[]
      const session = sessions.at(-1)
      if (!session) throw new Error(say(inChat ? 'That project has no agent.' : 'That thread has no agent.'))
      if (['starting', 'running', 'needs-input'].includes(session.state))
        throw new Error(say(inChat ? 'That project is still working.' : 'That thread is still working.'))
      const tail = (await invoke(target, 'agent.tail', session.id)) as { events: { event: AgentEvent }[] }
      const reply = latestReply(tail.events)
      if (!reply) throw new Error(say(inChat ? 'That project has no reply yet.' : 'That thread has no reply yet.'))
      await store.send(chat.id, broughtBack(event.host, reply, inChat), 'queue')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }
  const viewOnly = store.computers.some((pc) => pc.id === chat.computerId && pc.access === 'viewer')
  // The original thread, as on the desktop: archived only when asked, with Undo.
  const archive = () => {
    setError('')
    void confirmArchive(() => store, [chat])
      .then(async (archiving) => {
        if (!archiving) return
        await archiving.archive(chat)
        offerThreadUndo(store, chat, 'archived', { archiving })
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
  }
  const words = say('Continued on {0}', { 0: event.host })
  return (
    <TranscriptRow
      label={words}
      icon={<ArrowUpRight size={14} color={c.text2} />}
      title={words}
      card
      meta={[say('Thread')]}
      hint={say('Open thread')}
      onPress={() => router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(target, event.taskId) } })}
      below={
        <>
          <RowActions>
            <RowAction label={say('Bring back result')} onPress={() => void bringBack()} />
            <RowAction label={say('Archive')} busy={viewOnly} onPress={archive} />
          </RowActions>
          {error ? <ActionError size={font.caption}>{error}</ActionError> : null}
        </>
      }
    />
  )
}
