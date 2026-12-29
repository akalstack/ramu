import { useState, type ReactNode } from 'react'
import { AccessibilityInfo, View } from 'react-native'
import { Sparkles } from '../icons'
import type { LearningJob } from '@ramu/shared/types'
import {
  fixesSkill,
  readLearningProposal,
  suggestionText,
  undoneText,
  writesScripts,
} from '@ramu/shared/learningReviews'
import { codeFence } from '@ramu/shared/review/lineDiff'
import { font, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { useBackgroundWork } from '../runtime/backgroundWork'
import type { TranscriptItem } from '../runtime/types'
import { useSay } from '../i18n'
import { showError, showToast } from '../runtime/toast'
import { useOpenThread } from './paneContext'
import { Markdown } from './Markdown'
import { TranscriptRow } from './TranscriptRow'
import { Button, SectionLabel, Sheet, T, tap } from './ui'
import { afterDismissals } from '../runtime/presentation'

type Action = 'apply' | 'dismiss' | 'undo'

/** Apply, Dismiss and Undo for one host's reviews: one at a time, and only where the host can take them. */
function useLearningActions(computerId: string) {
  const store = useStore()
  const auto = useBackgroundWork()
  const say = useSay()
  const [busy, setBusy] = useState(false)
  const viewer = store.computers.find((computer) => computer.id === computerId)?.access === 'viewer'
  const disabled = busy || viewer || !store.isOnline(computerId)
  const act = (action: Action, jobId: string, done?: (kept: number) => void) => {
    if (disabled) return
    tap()
    setBusy(true)
    void auto
      .actLearning(computerId, action, jobId)
      .then((kept) => {
        done?.(kept)
        AccessibilityInfo.announceForAccessibility(
          action === 'undo' ? undoneText(kept, say) : action === 'apply' ? say('Applied') : say('Dismissed'),
        )
        // The row only has room to say how many were kept.
        if (kept) showToast(undoneText(kept, say))
      })
      .catch(showError)
      .finally(() => setBusy(false))
  }
  return { act, disabled, viewer }
}

/** One note or skill: what it is and its name, its text as the model wrote it, and why. */
function LearnedItem({ label, name, text, reason }: { label: string; name: string; text?: string; reason?: string }) {
  return (
    <View style={{ gap: space.xs, paddingHorizontal: space.l, paddingBottom: space.m }}>
      <T size={font.cardTitle} weight="600">{`${label}: ${name}`}</T>
      {text ? <Markdown text={text} density="compact" /> : null}
      {reason ? (
        <T size={font.caption} tone="text2">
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
function LearningDetails({
  computerId,
  jobId,
  about,
  apply,
}: {
  computerId: string
  jobId: string
  /** Names the review for a screen reader, where several stand together. */
  about?: string
  /** Offered when the review writes a script, so it is applied from where the script is read. */
  apply?: () => void
}) {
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
      <Button
        kind={apply ? 'secondary' : 'ghost'}
        size="sm"
        title={apply ? say('Read script, then apply') : say('Details')}
        accessibilityLabel={about ? say('{0}: {1}', { 0: say('Details'), 1: about }) : undefined}
        onPress={() => {
          tap()
          setOpen(true)
        }}
      />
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
                  {skill.files?.map((file) => (
                    <LearnedItem key={file.path} label={say('File')} name={file.path} text={codeFence(file.content)} />
                  ))}
                  {skill.removeFiles?.length ? (
                    <LearnedItem label={say('Removed files')} name={skill.removeFiles.join(', ')} />
                  ) : null}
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
          <T tone="text2" style={{ padding: space.l }}>
            {say('Nothing to show.')}
          </T>
        ) : null}
        {apply ? (
          <Button
            title={say('Apply')}
            onPress={() => {
              setOpen(false)
              apply()
            }}
          />
        ) : null}
      </Sheet>
    </>
  )
}

/**
 * Actions for a learning review waiting for approval, shown in Needs you's sheet: Apply, Dismiss, Details and Open
 * thread. Taking Apply or Dismiss closes the sheet.
 */
export function LearningReviewActions({
  computerId,
  job,
  acted,
}: {
  computerId: string
  job: LearningJob
  acted: () => void
}) {
  const say = useSay()
  const store = useStore()
  const auto = useBackgroundWork()
  const openThread = useOpenThread()
  const [busy, setBusy] = useState(false)
  const viewer = store.computers.find((computer) => computer.id === computerId)?.access === 'viewer'
  const disabled = busy || viewer || !store.isOnline(computerId)
  const chat = store.chats.find((entry) => entry.computerId === computerId && entry.sessionId === job.sessionId)
  const run = (action: 'apply' | 'dismiss') => {
    if (disabled) return
    tap()
    setBusy(true)
    acted()
    void auto
      .actLearning(computerId, action, job.id)
      .catch(showError)
      .finally(() => setBusy(false))
  }
  return (
    <View style={{ gap: space.m }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
        {writesScripts(job.proposal) ? null : (
          <Button size="sm" title={say('Apply')} disabled={disabled} onPress={() => run('apply')} />
        )}
        <Button size="sm" kind="secondary" title={say('Dismiss')} disabled={disabled} onPress={() => run('dismiss')} />
        <LearningDetails
          computerId={computerId}
          jobId={job.id}
          apply={writesScripts(job.proposal) && !disabled ? () => run('apply') : undefined}
        />
      </View>
      {chat ? (
        <Button
          kind="ghost"
          size="sm"
          title={say('Open thread')}
          onPress={() => {
            tap()
            acted()
            afterDismissals(() => openThread(chat.id))
          }}
          style={{ alignSelf: 'center' }}
        />
      ) : null}
    </View>
  )
}

/** What can be done about a review that saved something: read its details and take it back. */
export function LearnedActions({
  computerId,
  job,
  title,
  undone,
  onUndone,
}: {
  computerId: string
  job: LearningJob
  title: string
  /** What Undo did, in the button's place. */
  undone: ReactNode
  onUndone: (kept: number) => void
}) {
  const say = useSay()
  const { act, disabled } = useLearningActions(computerId)
  return (
    <>
      <LearningDetails computerId={computerId} jobId={job.id} about={title} />
      {undone || (
        <Button
          kind="ghost"
          size="sm"
          title={say('Undo')}
          accessibilityLabel={say('{0}: {1}', { 0: say('Undo'), 1: title })}
          disabled={disabled}
          onPress={() => act('undo', job.id, onUndone)}
        />
      )}
    </>
  )
}

/** What a review would save, on the card of what waits for the person until they apply or dismiss it. */
export function LearningSuggestion({
  item,
  computerId,
}: {
  item: Extract<TranscriptItem, { kind: 'learning' }>
  computerId: string
}) {
  const { c } = useTheme()
  const say = useSay()
  const { act, disabled, viewer } = useLearningActions(computerId)
  const { line, jobId } = item
  const job = useBackgroundWork()
    .of(computerId)
    .learning?.jobs.find((entry) => entry.id === jobId)
  const scripts = writesScripts(job?.proposal ?? null)
  const suggestion = suggestionText(line, say)
  const words = job && fixesSkill(job) ? say('Skill fixed while in use: {0}', { 0: suggestion }) : suggestion
  return (
    <TranscriptRow
      label={words}
      icon={<Sparkles size={14} color={c.text2} />}
      title={words}
      titleLines={2}
      asks={!viewer}
      ongoing={!viewer}
      below={
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
          {scripts && !disabled ? null : <LearningDetails computerId={computerId} jobId={jobId} />}
          <Button
            kind="ghost"
            size="sm"
            title={say('Dismiss')}
            disabled={disabled}
            onPress={() => act('dismiss', jobId)}
          />
          {scripts ? (
            disabled ? null : (
              <LearningDetails computerId={computerId} jobId={jobId} apply={() => act('apply', jobId)} />
            )
          ) : (
            <Button
              kind="secondary"
              size="sm"
              title={say('Apply')}
              disabled={disabled}
              onPress={() => act('apply', jobId)}
            />
          )}
        </View>
      }
    />
  )
}
