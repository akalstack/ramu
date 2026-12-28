import { cardTask } from '../runtime/chatSettings'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Linking, View } from 'react-native'
import { ACCESS_LABELS } from '@ramu/shared/accessLabels'
import { partRunsOn, sharedRunsOn, type RunsOn } from '@ramu/shared/chat/threadCard'
import { roomActionLabel } from '@ramu/shared/chat/threadStatus'
import { pullRequestRowDetail } from '@ramu/shared/pullRequests'
import {
  canDoHere,
  splitPartChip,
  type WorkSplit,
  type WorkSplitAction,
  type WorkSplitPart,
} from '@ramu/shared/workCards'
import { NO_PROJECT } from '@ramu/shared/types'
import { CircleAlert, CircleCheck, GitPullRequest, Lightbulb, Workflow } from '../icons'
import { useSay } from '../i18n'
import { useAccountLabel } from '../runtime/accountNames'
import { useStore, useStoreValue } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space, useTheme } from '../theme'
import { EventIcon } from './EventIcon'
import { SheetOption } from './SheetOptions'
import { useOpenThread } from './paneContext'
import { Button, Sheet, T, TextField } from './ui'
import { RowAction, RowActions, RowText, TranscriptRow, TranscriptRowGroup } from './TranscriptRow'
import { PickGroup } from './PickSheet'

const SPLIT_STATE: Record<WorkSplit['state'], string> = {
  proposed: 'Not started',
  running: 'Working',
  done: 'Done',
  stopped: 'Stopped',
}
const CHIP_TONE = { neutral: 'muted', accent: 'accent', ok: 'good', warn: 'warn', bad: 'bad' } as const

/** The part's chip, read with its thread as this phone knows it, so a wait for room says so and offers Start now. */
function usePartChip(part: WorkSplitPart, computerId: string) {
  const live = useStoreValue((store) =>
    part.taskId && !part.host
      ? store.chats.find((chat) => chat.computerId === computerId && chat.taskId === part.taskId)
      : undefined,
  )
  return splitPartChip(part, live)
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * A request a thread split across projects, as the desktop draws it: a row per part with its project, what it needs
 * and its state, Start all and Edit, Reply or Start anyway for work a running thread already does, conflicts, and the
 * pull requests in their merge order.
 */
export function SplitCard({ splitId, computerId }: { splitId: string; computerId: string }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const [split, setSplit] = useState<WorkSplit | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<WorkSplitPart | null>(null)
  const online = store.isOnline(computerId)
  const writable = online && store.computers.find((pc) => pc.id === computerId)?.access !== 'viewer'
  const load = useCallback(() => {
    if (!online) return
    void store
      .invoke(computerId, 'threads.split', splitId)
      .then((next) => {
        setSplit(next)
        setError(null)
      })
      .catch((reason: unknown) => setError(errorText(reason)))
  }, [store, computerId, splitId, online])
  const labelAccount = useAccountLabel(computerId, 'mention')
  const running = split?.state === 'running'
  useEffect(() => {
    load()
    const timer = setInterval(load, running ? 4_000 : 30_000)
    return () => clearInterval(timer)
  }, [load, running])
  const act = (action: WorkSplitAction, after?: () => void) => {
    if (!writable || busy) return
    setBusy(true)
    void store
      .invoke(computerId, 'threads.splitAction', splitId, action)
      .then((next) => {
        setSplit(next)
        after?.()
      })
      .catch((reason: unknown) => showError(errorText(reason)))
      .finally(() => setBusy(false))
  }
  if (!split) {
    const words = error ?? say('Loading…')
    return <TranscriptRow label={words} icon={<Workflow size={14} color={c.text2} />} title={words} />
  }
  if (split.suggested)
    return <SuggestedCard split={split} computerId={computerId} writable={writable} busy={busy} act={act} />
  const loginOf = ({ namedLogin }: WorkSplitPart) => {
    const login = namedLogin && labelAccount(namedLogin.provider, namedLogin.accountId)
    return login ? say('Login: {0}', { 0: login }) : ''
  }
  const jobOf = (id: string) => split.parts.find((part) => part.id === id)?.job ?? id
  // One part is that part's row alone, as on the desktop: its actions end the whole request.
  const single = split.parts.length === 1
  const unresolved = split.parts.some((part) => part.match && part.state === 'proposed')
  const working = split.parts.some((part) => part.state === 'running')
  const pulls = (split.mergeOrder ?? [])
    .map((id) => split.parts.find((part) => part.id === id))
    .filter((part): part is WorkSplitPart => !!part?.pullRequest)
  const withdrawn = !!split.withdrawn
  const proposed = split.state === 'proposed' && !withdrawn
  // Said once above the parts when it is the same for all of them.
  const places = new Set(split.parts.map((part) => partPlace(part, say)))
  const place = places.size === 1 ? [...places][0] : undefined
  const runs = split.parts.map((part) =>
    partRunsOn(
      part,
      cardTask(
        part.taskId && !part.host
          ? store.chats.find((chat) => chat.computerId === computerId && chat.taskId === part.taskId)
          : undefined,
      ),
      say,
    ),
  )
  const shared = withdrawn ? null : sharedRunsOn(runs)
  const parts = split.parts.map((part, index) => (
    <PartRow
      key={part.id}
      runs={shared ? null : runs[index]!}
      part={part}
      splitId={split.id}
      computerId={computerId}
      single={single}
      place={single || !place}
      starts={split.state === 'proposed'}
      withdrawn={withdrawn}
      writable={writable && !withdrawn}
      busy={busy}
      login={loginOf(part)}
      jobOf={jobOf}
      onEdit={() => setEditing(part)}
      act={act}
    />
  ))
  if (withdrawn) {
    const title = single ? split.parts[0]!.job : split.request
    return (
      <TranscriptRow
        label={`${say('Withdrawn')} · ${title}`}
        icon={<Workflow size={14} color={c.text2} />}
        state={{ text: say('Withdrawn'), tone: 'muted' }}
        title={title}
        line={{ text: split.withdrawn!, tone: 'muted' }}
        memoryKey={`split:${split.id}`}
      >
        {parts}
      </TranscriptRow>
    )
  }
  const rest = (
    <>
      {split.conflicts.map((conflict) => {
        const words = say('{0} and {1} conflict in {2}: {3}', {
          0: jobOf(conflict.parts[0]),
          1: jobOf(conflict.parts[1]),
          2: conflict.project,
          3: conflict.files.join(', '),
        })
        return (
          <TranscriptRow
            key={conflict.parts.join(':')}
            label={words}
            icon={<CircleAlert size={14} color={c.bad} />}
            title={words}
            titleLines={4}
            ongoing={!conflict.choice}
            asks={!conflict.choice && writable}
            line={
              conflict.choice
                ? {
                    text:
                      conflict.choice === 'rebase'
                        ? say('{0} rebases on {1}', { 0: jobOf(conflict.parts[1]), 1: jobOf(conflict.parts[0]) })
                        : say('Kept as separate pull requests'),
                    tone: 'muted',
                  }
                : undefined
            }
            below={
              !conflict.choice && writable ? (
                <RowActions>
                  <RowAction
                    label={say('Rebase on the other')}
                    busy={busy}
                    onPress={() => act({ kind: 'rebase', parts: conflict.parts })}
                  />
                  <RowAction
                    label={say('Keep both as separate pull requests')}
                    busy={busy}
                    onPress={() => act({ kind: 'keep-both', parts: conflict.parts })}
                  />
                </RowActions>
              ) : undefined
            }
          />
        )
      })}
      {split.clean.map((project) => {
        const words = say('Parallel parts in {0} merge without conflicts', { 0: project })
        return (
          <TranscriptRow
            key={project}
            label={words}
            icon={<CircleCheck size={14} color={c.ok} />}
            title={words}
            titleLines={2}
          />
        )
      })}
      {pulls.length > 1 ? (
        <TranscriptRow
          label={say('Merge in this order')}
          icon={<GitPullRequest size={14} color={c.text2} />}
          title={say('Merge in this order')}
          ongoing
          memoryKey={`split:${split.id}:order`}
          startsOpen
        >
          {pulls.map((part, index) => (
            <Button
              size="sm"
              key={part.id}
              kind="ghost"
              icon={GitPullRequest}
              title={`${index + 1}. ${part.project.name} #${part.pullRequest!.number}`}
              onPress={() => void Linking.openURL(part.pullRequest!.url).catch(showError)}
            />
          ))}
        </TranscriptRow>
      ) : null}
      <EditSheet
        part={editing}
        computerId={computerId}
        busy={busy}
        onClose={() => setEditing(null)}
        onSave={(action) => act(action, () => setEditing(null))}
      />
    </>
  )
  if (single)
    return (
      <>
        {parts}
        {rest}
      </>
    )
  return (
    <TranscriptRowGroup
      title={split.request}
      icon={<Workflow size={14} color={c.text2} />}
      note={[
        writable && proposed && unresolved
          ? say('Choose Start anyway or Wait for it first.')
          : say(SPLIT_STATE[split.state]),
        place,
      ]
        .filter(Boolean)
        .join(' · ')}
      runs={shared}
      cards={!proposed}
      asks={writable && split.state === 'proposed'}
      actions={
        writable && split.state === 'proposed' ? (
          <RowAction
            label={say('Start all')}
            primary
            busy={busy || unresolved}
            onPress={() => act({ kind: 'start' })}
          />
        ) : writable && split.state === 'running' && working ? (
          <RowAction label={say('Stop all')} busy={busy} onPress={() => act({ kind: 'stop' })} />
        ) : null
      }
    >
      {parts}
      {rest}
    </TranscriptRowGroup>
  )
}

/**
 * One part, with its thread's words as this phone knows it. A running thread that may already do it, and the choice
 * that asks for, show without opening the row; where and how it runs is folded once it has started.
 */
function PartRow({
  part,
  runs,
  splitId,
  computerId,
  single,
  place,
  starts,
  withdrawn,
  writable,
  busy,
  login,
  jobOf,
  onEdit,
  act,
}: {
  part: WorkSplitPart
  /** What it runs on, unless the line above says it for every part. */
  runs: RunsOn | null
  splitId: string
  computerId: string
  single: boolean
  /** Whether the row names its project, which the line above says when every part shares it. */
  place: boolean
  /** Nothing of the request has started yet. */
  starts: boolean
  withdrawn: boolean
  writable: boolean
  busy: boolean
  login: string
  jobOf: (id: string) => string
  onEdit: () => void
  act: (action: WorkSplitAction) => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const openThread = useOpenThread()
  const chip = usePartChip(part, computerId)
  const proposed = part.state === 'proposed'
  const match = proposed ? part.match : null
  const project = partPlace(part, say)
  const waiting = proposed && !withdrawn
  const open = part.taskId && !part.host ? () => openThread(store.resolveChat(computerId, part.taskId!)) : undefined
  const after = part.needs.length ? say('After {0}', { 0: part.needs.map(jobOf).join(', ') }) : ''
  const notes = [waiting ? after : '', place ? project : ''].filter(Boolean)
  const state = say(chip.label, chip.values)
  const choices: ReactNode[] = []
  if (match && writable)
    choices.push(
      <RowAction
        key="match"
        label={say('Open')}
        onPress={() => openThread(store.resolveChat(computerId, match.taskId))}
      />,
      <RowAction
        key="anyway"
        label={say('Start anyway')}
        busy={busy}
        onPress={() => act({ kind: 'start-anyway', partId: part.id })}
      />,
      <RowAction
        key="wait"
        label={say('Wait for it')}
        primary
        busy={busy}
        onPress={() => act({ kind: 'wait-for', partId: part.id })}
      />,
    )
  if (part.pullRequest)
    choices.push(
      <RowAction
        key="pull"
        label={pullRequestRowDetail(part.pullRequest, say)}
        onPress={() => void Linking.openURL(part.pullRequest!.url).catch(showError)}
      />,
    )
  if (writable && part.state === 'running')
    choices.push(
      <RowAction
        key="stop"
        label={say('Stop')}
        busy={busy}
        // The only part's Stop stops the whole request.
        onPress={() => act(single ? { kind: 'stop' } : { kind: 'stop', partId: part.id })}
      />,
    )
  if (writable && chip.startNow && part.taskId)
    choices.push(
      <RowAction
        key="now"
        label={say(roomActionLabel(chip.startNow))}
        onPress={() =>
          void store
            .invoke(computerId, 'threads.startNow', part.taskId!)
            .catch((reason: unknown) => showError(errorText(reason)))
        }
      />,
    )
  return (
    <TranscriptRow
      label={[part.job, chip.title ? say(chip.title.text, chip.title.values) : state, project].join(', ')}
      icon={<Workflow size={14} color={c.text2} />}
      // The card's own line says that nothing on it has started.
      state={waiting && !match ? undefined : { text: state, tone: CHIP_TONE[chip.tone] }}
      card={!waiting}
      meta={[say(waiting ? 'Not started' : 'Thread')]}
      runs={runs}
      onPress={waiting ? undefined : open}
      hint={!waiting && open ? say('Open thread') : undefined}
      title={part.job}
      titleLines={proposed ? 2 : 1}
      note={notes.length ? notes.join(' · ') : undefined}
      asks={single && writable && proposed}
      ongoing={!withdrawn && (proposed || part.state === 'running' || part.state === 'waiting')}
      line={part.error ? { text: part.error, tone: 'bad', preview: true } : undefined}
      memoryKey={`split:${splitId}:${part.id}`}
      actions={
        <>
          {writable && proposed ? <RowAction label={say('Edit')} busy={busy} onPress={onEdit} /> : null}
          {writable && single && proposed && !match && starts ? (
            <RowAction label={say('Start')} primary busy={busy} onPress={() => act({ kind: 'start' })} />
          ) : null}
        </>
      }
      below={
        match || choices.length ? (
          <>
            {match ? (
              <RowText tone="need">
                {match.files.length
                  ? `${say('Changes the same files as "{0}":', { 0: match.job })} ${match.files.join(', ')}`
                  : say('A running thread may already do this: {0}', { 0: match.job })}
              </RowText>
            ) : null}
            {choices.length ? <RowActions>{choices}</RowActions> : null}
          </>
        ) : undefined
      }
    >
      <RowText>
        {[waiting ? '' : after, part.branch ?? '', login, part.access ? say(ACCESS_LABELS[part.access]) : '']
          .filter(Boolean)
          .join(' · ')}
      </RowText>
      {part.goal ? <RowText>{say('Goal: {0}', { 0: part.goal })}</RowText> : null}
      <RowText>{part.prompt}</RowText>
      {part.error ? <RowText tone="bad">{part.error}</RowText> : null}
    </TranscriptRow>
  )
}

/** The project a part runs in, and its host when that is another one. */
const partPlace = (part: WorkSplitPart, say: ReturnType<typeof useSay>) =>
  part.host ? say('{0} on {1}', { 0: part.project.name, 1: part.host }) : part.project.name

/**
 * Work the agent suggests, as on the desktop: each with why, and Start thread, Do it here or a dismissal of its own. A
 * started one is a small line here, since its thread's card is in the conversation.
 */
function SuggestedCard({
  split,
  computerId,
  writable,
  busy,
  act,
}: {
  split: WorkSplit
  computerId: string
  writable: boolean
  busy: boolean
  act: (action: WorkSplitAction) => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const openThread = useOpenThread()
  const threadOf = (taskId: string | null | undefined) =>
    taskId ? store.chats.find((chat) => chat.computerId === computerId && chat.taskId === taskId) : undefined
  const here = threadOf(split.taskId)
  const open = split.withdrawn ? [] : split.parts.filter((part) => !part.taskId)
  const started = split.parts.filter((part) => part.taskId)
  const single = open.length === 1
  const icon = <Lightbulb size={14} color={c.text2} />
  const rows = open.map((part) => (
    <TranscriptRow
      key={part.id}
      label={part.job}
      icon={icon}
      title={part.job}
      titleLines={2}
      asks={single && writable}
      card={single}
      meta={[say('Suggested')]}
      note={part.project.id === NO_PROJECT ? undefined : part.project.name}
      ongoing
      memoryKey={`suggestion:${split.id}:${part.id}`}
      line={
        part.error
          ? { text: part.error, tone: 'bad' }
          : part.busyHere
            ? { text: say('“{0}” is working in this repository', { 0: part.busyHere }), tone: 'muted' }
            : undefined
      }
      below={
        part.why || writable ? (
          <>
            {part.why ? (
              <T size={font.caption} tone="text2" numberOfLines={3}>
                {part.why}
              </T>
            ) : null}
            {writable ? (
              <RowActions>
                <RowAction
                  label={say('Start thread')}
                  spoken={`${say('Start thread')}: ${part.job}`}
                  primary={single}
                  busy={busy}
                  onPress={() => act({ kind: 'start-part', partId: part.id })}
                />
                {canDoHere(part, here?.projectId) ? (
                  <RowAction
                    label={say('Do it here')}
                    hint={say('Sends it to this conversation as your message')}
                    busy={busy}
                    onPress={() => act({ kind: 'do-here', partId: part.id })}
                  />
                ) : null}
                <RowAction
                  label={say('Dismiss')}
                  spoken={say('Dismiss {0}', { 0: part.job })}
                  quiet
                  busy={busy}
                  onPress={() => act({ kind: 'dismiss', partId: part.id })}
                />
              </RowActions>
            ) : null}
          </>
        ) : undefined
      }
    >
      <RowText>{part.prompt}</RowText>
    </TranscriptRow>
  ))
  return (
    <>
      {single ? (
        rows
      ) : rows.length ? (
        <TranscriptRowGroup
          title={say('Suggested')}
          icon={icon}
          asks={writable}
          actions={
            writable ? (
              <RowAction label={say('Start all')} primary busy={busy} onPress={() => act({ kind: 'start' })} />
            ) : null
          }
        >
          {rows}
        </TranscriptRowGroup>
      ) : null}
      {started.map((part) => {
        const thread = threadOf(part.taskId)
        return (
          <TranscriptRow
            key={part.id}
            label={`${say('Started')}: ${part.job}`}
            icon={<EventIcon mark="started" />}
            lead={say('Started')}
            title={thread?.title || part.job}
            hint={thread ? say('Open thread') : undefined}
            onPress={thread ? () => openThread(thread.id) : undefined}
          />
        )
      })}
    </>
  )
}

function EditSheet({
  part,
  computerId,
  busy,
  onClose,
  onSave,
}: {
  part: WorkSplitPart | null
  computerId: string
  busy: boolean
  onClose: () => void
  onSave: (action: WorkSplitAction) => void
}) {
  const say = useSay()
  const store = useStore()
  const [job, setJob] = useState('')
  useEffect(() => setJob(part?.job ?? ''), [part])
  const projects = store.projects.filter((project) => project.computerId === computerId)
  return (
    <Sheet open={!!part} onClose={onClose} title={say('Edit')}>
      {part ? (
        <>
          <PickGroup title={say('Repository')}>
            {projects.map((project) => (
              <SheetOption
                key={project.id}
                title={project.name}
                selected={project.id === part.project.id}
                disabled={busy}
                onPress={() =>
                  project.id !== part.project.id && onSave({ kind: 'edit', partId: part.id, projectId: project.id })
                }
              />
            ))}
          </PickGroup>
          <View style={{ paddingHorizontal: space.l, gap: space.m }}>
            <TextField value={job} accessibilityLabel={say('Job')} placeholder={say('Job')} onChangeText={setJob} />
            <Button
              title={say('Save')}
              disabled={busy || !job.trim() || job.trim() === part.job}
              onPress={() => onSave({ kind: 'edit', partId: part.id, job: job.trim() })}
            />
            <Button
              kind="destructive"
              title={say('Remove')}
              disabled={busy}
              onPress={() => onSave({ kind: 'remove', partId: part.id })}
            />
          </View>
        </>
      ) : null}
    </Sheet>
  )
}
