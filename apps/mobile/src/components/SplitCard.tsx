import { ActionError } from './Screen'
import { useCallback, useEffect, useState } from 'react'
import { Linking, View } from 'react-native'
import { ACCESS_LABELS } from '@ramu/shared/accessLabels'
import { roomActionLabel } from '@ramu/shared/chat/threadStatus'
import { pullRequestRowDetail } from '@ramu/shared/pullRequests'
import { splitPartChip, type WorkSplit, type WorkSplitAction, type WorkSplitPart } from '@ramu/shared/workCards'
import { CircleAlert, CircleCheck, GitPullRequest, Play, Workflow } from '../icons'
import { useSay } from '../i18n'
import { useAccountLabel } from '../runtime/accountNames'
import { useStore, useStoreValue } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, radius, space, useTheme } from '../theme'
import { SheetGroup, SheetOption } from './SheetOptions'
import { useOpenThread } from './paneContext'
import { Button, Card, Sheet, T, TextField } from './ui'
import { CardHeader, TranscriptCard } from './TranscriptCard'

const SPLIT_STATE: Record<WorkSplit['state'], string> = {
  proposed: 'Not started',
  running: 'Working',
  done: 'Done',
  stopped: 'Stopped',
}
const CHIP_TONE = { neutral: 'text2', accent: 'accent', ok: 'ok', warn: 'need', bad: 'bad' } as const

/** A part's state in the desktop's words: Held, Starting, Running, Done, Failed and the rest. */
/** The part's chip, read with its thread as this phone knows it, so a wait for room says so and offers Start now. */
function usePartChip(part: WorkSplitPart, computerId: string) {
  const live = useStoreValue((store) =>
    part.taskId && !part.host
      ? store.chats.find((chat) => chat.computerId === computerId && chat.taskId === part.taskId)
      : undefined,
  )
  return splitPartChip(part, live)
}

function PartChip({ part, computerId }: { part: WorkSplitPart; computerId: string }) {
  const say = useSay()
  const chip = usePartChip(part, computerId)
  return (
    <T
      size={font.caption}
      tone={CHIP_TONE[chip.tone]}
      accessibilityLabel={chip.title ? say(chip.title.text, chip.title.values) : undefined}
    >
      {say(chip.label, chip.values)}
    </T>
  )
}

/** Start now for a part whose thread waits for room, as on the desktop. */
function PartStartNow({ part, computerId }: { part: WorkSplitPart; computerId: string }) {
  const say = useSay()
  const store = useStore()
  const how = usePartChip(part, computerId).startNow
  if (!how || !part.taskId) return null
  return (
    <Button
      size="sm"
      kind="secondary"
      icon={Play}
      title={say(roomActionLabel(how))}
      onPress={() =>
        void store
          .invoke(computerId, 'threads.startNow', part.taskId!)
          .catch((reason: unknown) => showError(errorText(reason)))
      }
    />
  )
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
  const openThread = useOpenThread()
  const [split, setSplit] = useState<WorkSplit | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<WorkSplitPart | null>(null)
  // A withdrawn card folds to its title and reason, as on the desktop.
  const [unfolded, setUnfolded] = useState(false)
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
  if (!split)
    return (
      <Card style={{ padding: space.m }}>
        <T size={font.caption} tone="text2">
          {error ?? say('Loading…')}
        </T>
      </Card>
    )
  const loginOf = ({ namedLogin }: WorkSplitPart) => {
    const login = namedLogin && labelAccount(namedLogin.provider, namedLogin.accountId)
    return login ? say('Login: {0}', { 0: login }) : ''
  }
  const jobOf = (id: string) => split.parts.find((part) => part.id === id)?.job ?? id
  const folded = !!split.withdrawn && !unfolded
  // A card with one part shows that thread once, as on the desktop: its job names the card, its actions end it.
  const single = split.parts.length === 1 ? split.parts[0] : undefined
  const unresolved = split.parts.some((part) => part.match && part.state === 'proposed')
  const working = split.parts.some((part) => part.state === 'running')
  const pulls = (split.mergeOrder ?? [])
    .map((id) => split.parts.find((part) => part.id === id))
    .filter((part): part is WorkSplitPart => !!part?.pullRequest)
  return (
    <TranscriptCard label={single ? single.job : split.request}>
      <CardHeader
        icon={<Workflow size={16} color={c.text2} />}
        title={single ? single.job : split.request}
        trailing={
          single && !split.withdrawn ? (
            <PartChip part={single} computerId={computerId} />
          ) : (
            <T size={font.caption} tone="text2">
              {say(split.withdrawn ? 'Withdrawn' : SPLIT_STATE[split.state])}
            </T>
          )
        }
      />
      <View
        style={{
          paddingHorizontal: space.m,
          paddingLeft: space.m + 16 + space.s,
          paddingBottom: space.s,
          gap: space.s,
        }}
      >
        {split.withdrawn ? (
          <View style={{ gap: space.xs }}>
            <T size={font.caption} tone="text2">
              {say('Withdrawn: {0}', { 0: split.withdrawn })}
            </T>
            <Button
              size="sm"
              kind="ghost"
              title={unfolded ? say('Hide parts') : say('Show parts')}
              onPress={() => setUnfolded((value) => !value)}
            />
          </View>
        ) : null}
        {(folded ? [] : split.parts).map((part) => (
          <View
            key={part.id}
            style={
              single
                ? { gap: space.xs }
                : { gap: space.xs, borderRadius: radius.m, backgroundColor: c.raised2, padding: space.s }
            }
          >
            {single ? null : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                <T numberOfLines={2} style={{ flex: 1 }}>
                  {part.job}
                </T>
                <PartChip part={part} computerId={computerId} />
              </View>
            )}
            <T size={font.caption} tone="text2">
              {[
                part.host ? say('{0} on {1}', { 0: part.project.name, 1: part.host }) : part.project.name,
                part.needs.length ? say('After {0}', { 0: part.needs.map(jobOf).join(', ') }) : '',
                part.branch ?? '',
                [part.model, part.effort].filter(Boolean).join(' · '),
                loginOf(part),
                part.access ? say(ACCESS_LABELS[part.access]) : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </T>
            {part.goal ? (
              <T size={font.caption} tone="text2" numberOfLines={3}>
                {say('Goal: {0}', { 0: part.goal })}
              </T>
            ) : null}
            {part.error ? <ActionError size={font.caption}>{part.error}</ActionError> : null}
            {part.match && part.state === 'proposed' ? (
              <View style={{ gap: space.xs }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                  <CircleAlert size={14} color={c.need} />
                  <T size={font.caption} tone="need" style={{ flex: 1 }}>
                    {part.match.files.length
                      ? say('Changes the same files as "{0}":', { 0: part.match.job })
                      : say('A running thread may already do this: {0}', { 0: part.match.job })}
                    {part.match.files.length ? (
                      <T size={font.caption} tone="need" mono>
                        {` ${part.match.files.join(', ')}`}
                      </T>
                    ) : null}
                  </T>
                </View>
                {writable ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
                    <Button
                      size="sm"
                      kind="secondary"
                      title={say('Open')}
                      onPress={() => openThread(store.resolveChat(computerId, part.match!.taskId))}
                    />
                    <Button
                      size="sm"
                      kind="secondary"
                      title={say('Start anyway')}
                      disabled={busy}
                      onPress={() => act({ kind: 'start-anyway', partId: part.id })}
                    />
                    <Button
                      size="sm"
                      title={say('Wait for it')}
                      disabled={busy}
                      onPress={() => act({ kind: 'wait-for', partId: part.id })}
                    />
                  </View>
                ) : null}
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
              {part.pullRequest ? (
                <Button
                  size="sm"
                  kind="ghost"
                  icon={GitPullRequest}
                  title={pullRequestRowDetail(part.pullRequest, say)}
                  onPress={() => void Linking.openURL(part.pullRequest!.url).catch(showError)}
                />
              ) : null}
              {writable && part.state === 'proposed' ? (
                <Button
                  size="sm"
                  kind="secondary"
                  title={say('Edit')}
                  disabled={busy}
                  onPress={() => setEditing(part)}
                />
              ) : null}
              {writable && part.state === 'running' ? (
                <Button
                  size="sm"
                  kind="secondary"
                  title={say('Stop')}
                  disabled={busy}
                  // The only part's Stop stops the whole card.
                  onPress={() => act(single ? { kind: 'stop' } : { kind: 'stop', partId: part.id })}
                />
              ) : null}
              {writable ? <PartStartNow part={part} computerId={computerId} /> : null}
              {/* A part on another linked host opens from that host. */}
              {part.taskId && !part.host ? (
                <Button
                  size="sm"
                  kind="secondary"
                  title={say('Open')}
                  onPress={() => openThread(store.resolveChat(computerId, part.taskId!))}
                />
              ) : null}
              {writable && single && part.state === 'proposed' && !part.match && split.state === 'proposed' ? (
                <Button
                  size="sm"
                  icon={Play}
                  title={say('Start')}
                  disabled={busy}
                  onPress={() => act({ kind: 'start' })}
                />
              ) : null}
            </View>
          </View>
        ))}
        {(folded ? [] : split.conflicts).map((conflict) => (
          <View key={conflict.parts.join(':')} style={{ gap: space.xs }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
              <CircleAlert size={14} color={c.bad} />
              <T size={font.caption} tone="bad" style={{ flex: 1 }}>
                {say('{0} and {1} conflict in {2}: {3}', {
                  0: jobOf(conflict.parts[0]),
                  1: jobOf(conflict.parts[1]),
                  2: conflict.project,
                  3: conflict.files.join(', '),
                })}
              </T>
            </View>
            {conflict.choice ? (
              <T size={font.caption} tone="text2">
                {conflict.choice === 'rebase'
                  ? say('{0} rebases on {1}', { 0: jobOf(conflict.parts[1]), 1: jobOf(conflict.parts[0]) })
                  : say('Kept as separate pull requests')}
              </T>
            ) : writable ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
                <Button
                  size="sm"
                  kind="secondary"
                  title={say('Rebase on the other')}
                  disabled={busy}
                  onPress={() => act({ kind: 'rebase', parts: conflict.parts })}
                />
                <Button
                  size="sm"
                  kind="secondary"
                  title={say('Keep both as separate pull requests')}
                  disabled={busy}
                  onPress={() => act({ kind: 'keep-both', parts: conflict.parts })}
                />
              </View>
            ) : null}
          </View>
        ))}
        {(folded ? [] : split.clean).map((project) => (
          <View key={project} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <CircleCheck size={14} color={c.ok} />
            <T size={font.caption} tone="text2">
              {say('Parallel parts in {0} merge without conflicts', { 0: project })}
            </T>
          </View>
        ))}
        {pulls.length > 1 ? (
          <View style={{ gap: space.xs }}>
            <T size={font.caption} tone="text2">
              {say('Merge in this order')}
            </T>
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
          </View>
        ) : null}
        {writable && !single && split.state === 'proposed' ? (
          <View style={{ gap: space.xs }}>
            {unresolved ? (
              <T size={font.caption} tone="text2">
                {say('Choose Start anyway or Wait for it first.')}
              </T>
            ) : null}
            <Button
              size="sm"
              title={say('Start all')}
              disabled={busy || unresolved}
              onPress={() => act({ kind: 'start' })}
            />
          </View>
        ) : null}
        {writable && !single && split.state === 'running' && working ? (
          <Button
            size="sm"
            kind="secondary"
            title={say('Stop all')}
            disabled={busy}
            onPress={() => act({ kind: 'stop' })}
          />
        ) : null}
        <EditSheet
          part={editing}
          computerId={computerId}
          busy={busy}
          onClose={() => setEditing(null)}
          onSave={(action) => act(action, () => setEditing(null))}
        />
      </View>
    </TranscriptCard>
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
          <SheetGroup title={say('Project')}>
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
          </SheetGroup>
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
