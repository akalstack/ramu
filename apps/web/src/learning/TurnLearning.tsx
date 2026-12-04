import { useState } from 'react'
import { Sparkles } from '@/icons'
import { learningLine, reviewsForTurn } from '@ramu/shared/learningReviews'
import type { LearningJob } from '@ramu/shared/types'
import type { AgentEvent } from '@ramu/shared/types'
import type { ChatBlock } from '@ramu/shared/chat/chatFolding'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { useLearningSnapshot } from './learningQueries'
import { LearningReviewActions } from './LearningReviewActions'
import { learningLineText, undoKeptText } from './learningText'

/** The event seq of the result that ended a turn, which is what a learning review records as its turn. */
function endingResultSeq(items: ChatBlock[], sequences: Map<AgentEvent, number>): number | undefined {
  const result = items.findLast(
    (block) => block.kind === 'event' && block.event.kind === 'result' && !block.event.agentId,
  )
  return result?.kind === 'event' ? sequences.get(result.event) : undefined
}

/** The first event seq of a turn, where skill fixes made during it can start. */
function firstSeq(items: ChatBlock[], sequences: Map<AgentEvent, number>): number {
  for (const block of items) {
    const seq = block.kind === 'event' ? sequences.get(block.event) : undefined
    if (seq !== undefined) return seq
  }
  return 0
}

/**
 * Quiet lines under a turn: one for each fix an agent made to a skill while using it, then one for the review of the
 * whole turn, each saying what it saved or would save and what to do about it. Nothing shows for a turn nothing was
 * learned from, or while its review is still running.
 */
export function TurnLearning({
  sessionId,
  items,
  sequences,
  readOnly,
}: {
  sessionId: string
  items: ChatBlock[]
  sequences: Map<AgentEvent, number>
  readOnly?: boolean
}) {
  useLanguage()
  const { id: host } = useHost()
  const seq = endingResultSeq(items, sequences)
  const jobs = useLearningSnapshot(host, seq !== undefined)?.jobs
  const learned = jobs && seq !== undefined ? reviewsForTurn(jobs, sessionId, firstSeq(items, sequences), seq) : []
  return (
    <>
      {learned.map((job) => (
        <LearningLineRow key={job.id} host={host} job={job} readOnly={readOnly} />
      ))}
    </>
  )
}

function LearningLineRow({ host, job, readOnly }: { host: string; job: LearningJob; readOnly?: boolean }) {
  const [kept, setKept] = useState<number | null>(null)
  const line = learningLine(job)
  if (!line) return null
  return (
    <div
      role="group"
      className="turn-learning flex min-h-6 flex-wrap items-center gap-x-1.5 gap-y-1 text-caption text-muted-foreground"
      aria-label={job.inUse ? t('A skill fixed while in use') : t('What Ramu learned')}
    >
      <Sparkles size={12} className="flex-none" aria-hidden />
      <span className={line.state === 'undone' ? 'opacity-70' : undefined}>
        {job.inUse ? t('Skill fixed while in use: {0}', { 0: learningLineText(line) }) : learningLineText(line)}
      </span>
      {line.state === 'undone' && kept !== null && kept > 0 && <span role="status">{undoKeptText(kept)}</span>}
      {line.state !== 'undone' && (
        <LearningReviewActions
          host={host}
          job={job}
          line={line}
          readOnly={readOnly}
          className="text-caption text-muted-foreground hover:text-foreground"
          onUndone={setKept}
        />
      )}
    </div>
  )
}
