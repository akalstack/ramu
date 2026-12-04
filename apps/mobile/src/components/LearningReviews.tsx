import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { Sparkles } from '../icons'
import type { LearningJob } from '@ramu/shared/types'
import { learningLine, readLearningProposal } from '@ramu/shared/learningReviews'
import { font, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { learningCounts, learningLineText, undoneText } from '../runtime/learningLines'
import type { TranscriptItem } from '../runtime/types'
import { ago, useSay } from '../i18n'
import { showError, showToast } from '../runtime/toast'
import { useOpenThread } from './paneContext'
import { Markdown } from './Markdown'
import { Divider, ROW_INSET, Row, SectionLabel, Sheet, T, tap } from './ui'

type Action = 'apply' | 'dismiss' | 'undo'

/** Apply, Dismiss and Undo for one host's reviews: one at a time, and only where the host can take them. */
function useLearningActions(computerId: string) {
  const store = useStore()
  const auto = useBackgroundWork()
  const say = useSay()
  const [busy, setBusy] = useState(false)
  const viewer = store.computers.find((computer) => computer.id === computerId)?.access === 'viewer'
  const disabled = busy || viewer || !store.isOnline(computerId)
  const act = (action: Action, jobId: string) => {
    if (disabled) return
    tap()
    setBusy(true)
    void auto
      .actLearning(computerId, action, jobId)
      .then((kept) => (action === 'undo' ? showToast(undoneText(kept, say)) : undefined))
      .catch(showError)
      .finally(() => setBusy(false))
  }
  const button = (action: Action, jobId: string) => (
    <Pressable
      key={action}
      accessibilityRole="button"
      disabled={disabled}
      hitSlop={8}
      onPress={() => act(action, jobId)}
    >
      <T size={font.caption} weight="600" tone={disabled ? 'muted' : action === 'apply' ? 'accent' : 'soft'}>
        {action === 'apply' ? say('Apply') : action === 'dismiss' ? say('Dismiss') : say('Undo')}
      </T>
    </Pressable>
  )
  return button
}

/** One note or skill: what it is and its name, its text as the model wrote it, and why. */
function LearnedItem({ label, name, text, reason }: { label: string; name: string; text?: string; reason?: string }) {
  return (
    <View style={{ gap: space.xs, paddingHorizontal: space.l, paddingBottom: space.m }}>
      <T weight="600">{`${label}: ${name}`}</T>
      {text ? <Markdown text={text} density="compact" /> : null}
      {reason ? (
        <T size={font.caption} tone="muted">
          {reason}
        </T>
      ) : null}
    </View>
  )
}

/**
 * Details for one review, as on the desktop: what it saved by name, since the notes and skills may have changed since,
 * then each note and skill as it was written, or as it would be saved. A changed skill shows its current text too.
 */
function LearningDetails({ computerId, jobId }: { computerId: string; jobId: string }) {
  const say = useSay()
  const learning = useBackgroundWork().of(computerId).learning
  const [open, setOpen] = useState(false)
  const job = learning?.jobs.find((entry) => entry.id === jobId)
  if (!job) return null
  const skills = learning?.skills ?? []
  const skillName = (id: string) => skills.find((entry) => entry.id === id)?.name ?? id
  const proposal = readLearningProposal(job.proposal)
  const written = proposal ? proposal.memories.length + proposal.skills.length + proposal.archive.length : 0
  const saved = job.changes ? job.changes.memories.length + job.changes.skills.length : 0
  return (
    <>
      <Pressable
        accessibilityRole="button"
        hitSlop={8}
        onPress={() => {
          tap()
          setOpen(true)
        }}
      >
        <T size={font.caption} weight="600" tone="soft">
          {say('Details')}
        </T>
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={job.sessionTitle ?? say('What Ramu learned')}>
        {job.changes && saved ? (
          <>
            <SectionLabel>{job.status === 'undone' ? say('Saved, then undone') : say('Saved')}</SectionLabel>
            {job.changes.memories.map((note) => (
              <LearnedItem
                key={`memory-${note.id}`}
                label={say('Memory')}
                name={note.title}
                reason={note.action === 'added' ? say('Added') : say('Updated')}
              />
            ))}
            {job.changes.skills.map((skill) => (
              <LearnedItem
                key={`skill-${skill.id}`}
                label={say('Skill')}
                name={skill.name}
                reason={skill.before === null ? say('Added') : say('Updated')}
              />
            ))}
          </>
        ) : null}
        {proposal && written ? (
          <>
            <SectionLabel>{job.status === 'pending' ? say('Waiting for you') : say('What it wrote')}</SectionLabel>
            {proposal.memories.map((note, index) => (
              <LearnedItem
                key={`memory-${index}`}
                label={say('Memory')}
                name={note.title}
                text={note.content}
                reason={note.reason}
              />
            ))}
            {proposal.skills.map((skill, index) => {
              // Only before it is saved is the skill's text now the one this would replace.
              const before =
                job.status === 'pending' ? skills.find((entry) => entry.id === skill.id)?.content : undefined
              return (
                <View key={`skill-${index}`}>
                  {before ? <LearnedItem label={say('Earlier revision')} name={skill.name} text={before} /> : null}
                  <LearnedItem
                    label={before ? say('Proposed revision') : say('Skill')}
                    name={skill.name}
                    text={skill.content}
                    reason={skill.reason}
                  />
                </View>
              )
            })}
            {proposal.archive.map((item) => (
              <LearnedItem
                key={item.id}
                label={say('Archive')}
                name={`${skillName(item.id)} → ${skillName(item.absorbedInto)}`}
                reason={item.reason}
              />
            ))}
          </>
        ) : null}
        {!saved && !written ? (
          <T tone="muted" style={{ padding: space.l }}>
            {say('Nothing to show.')}
          </T>
        ) : null}
      </Sheet>
    </>
  )
}

/**
 * One review waiting in Needs you → Learned: the thread it learned from, what it would save, Apply and Dismiss. The row
 * opens the thread; its actions sit beside it rather than inside it.
 */
export function WaitingReviewRow({
  computerId,
  job,
  host,
  divider,
}: {
  computerId: string
  job: LearningJob
  /** The host's name, when more than one is paired. */
  host?: string
  divider: boolean
}) {
  const { c } = useTheme()
  const say = useSay()
  const store = useStore()
  const openThread = useOpenThread()
  const button = useLearningActions(computerId)
  const line = learningLine(job)
  if (!line) return null
  const chat = store.chats.find((entry) => entry.computerId === computerId && entry.sessionId === job.sessionId)
  return (
    <View>
      {divider ? <Divider inset={ROW_INSET} /> : null}
      <Row
        accessibilityLabel={chat ? say('Open thread') : undefined}
        disabled={!chat}
        onPress={
          chat
            ? () => {
                tap()
                openThread(chat.id)
              }
            : undefined
        }
        style={{ paddingTop: 11, paddingBottom: space.xs }}
      >
        <Sparkles size={16} color={c.accent} />
        <View style={{ flex: 1 }}>
          <T weight="500" numberOfLines={1}>
            {job.sessionTitle ?? chat?.title ?? say('Thread')}
          </T>
          <T size={font.caption} tone="muted" numberOfLines={2}>
            {[learningCounts(line.waiting, say), host, ago(job.createdAt)].filter(Boolean).join(' · ')}
          </T>
        </View>
      </Row>
      <View style={{ flexDirection: 'row', gap: space.l, paddingLeft: ROW_INSET, paddingBottom: 11 }}>
        {button('apply', job.id)}
        {button('dismiss', job.id)}
        <LearningDetails computerId={computerId} jobId={job.id} />
      </View>
    </View>
  )
}

/** The quiet line under a turn a review learned from: what it saved or would save, and what can be done about it. */
export function LearningTurnLine({
  item,
  computerId,
}: {
  item: Extract<TranscriptItem, { kind: 'learning' }>
  computerId: string
}) {
  const { c } = useTheme()
  const say = useSay()
  const button = useLearningActions(computerId)
  const { line, jobId } = item
  const actions: Action[] = line.state === 'saved' ? ['undo'] : line.state === 'proposed' ? ['apply', 'dismiss'] : []
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, marginVertical: space.s }}>
      <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: c.lineStrong }} />
      <View style={{ maxWidth: '78%', alignItems: 'center', gap: 2 }}>
        <View accessible accessibilityRole="text" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Sparkles size={12} color={c.muted} />
          <T size={font.caption} tone={line.state === 'undone' ? 'placeholder' : 'muted'} style={{ flexShrink: 1 }}>
            {learningLineText(line, say)}
          </T>
        </View>
        <View style={{ flexDirection: 'row', gap: space.l, marginTop: 2 }}>
          {actions.map((action) => button(action, jobId))}
          <LearningDetails computerId={computerId} jobId={jobId} />
        </View>
      </View>
      <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: c.lineStrong }} />
    </View>
  )
}
