import { useState } from 'react'
import { writesScripts, type LearningLine } from '@ramu/shared/learningReviews'
import type { LearningJob } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { notifyError } from '../chat/Notifications'
import { invokerFor } from '../ipc'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { LearningDetailsDialog } from './LearningDetails'
import { refreshLearning } from './learningQueries'

/**
 * What a person can do with one review, wherever it shows: Apply or Dismiss what waits, Undo what was saved, and read
 * the details. Every call goes to the host the review belongs to.
 */
export function LearningReviewActions({
  host,
  job,
  line,
  readOnly = false,
  about,
  onDone,
}: {
  host: string
  job: LearningJob
  line: LearningLine
  /** A viewer device or a read-only transcript: the details stay readable, nothing changes. */
  readOnly?: boolean
  /** Names what the buttons act on, for assistive tech, where several reviews stand together. */
  about?: string
  /** What was done, with how many saved items Undo left alone because they changed since. */
  onDone?: (action: 'apply' | 'dismiss' | 'undo', kept: number) => void
}) {
  useLanguage()
  const [busy, setBusy] = useState(false)
  const [details, setDetails] = useState(false)
  const invoke = invokerFor(host)
  const run = (work: () => Promise<unknown>) => {
    setBusy(true)
    void work()
      .then(
        () => refreshLearning(host),
        (error) => notifyError(errorText(error), 'Learning'),
      )
      .finally(() => setBusy(false))
  }
  const waiting = line.state === 'proposed'
  const undoable = line.state === 'saved'
  const disabled = readOnly || busy
  const scripts = waiting && writesScripts(job.proposal)
  const named = (label: string) => (about ? t('{0}: {1}', { 0: label, 1: about }) : undefined)
  const apply = () =>
    run(async () => {
      await invoke('learning.apply', job.id)
      onDone?.('apply', 0)
    })
  return (
    <>
      <Button
        size="xs"
        variant="ghost"
        aria-label={named(t('Details'))}
        aria-haspopup="dialog"
        onClick={() => setDetails(true)}
      >
        {t('Details')}
      </Button>
      {undoable && (
        <Button
          size="xs"
          variant="ghost"
          aria-label={named(t('Undo'))}
          disabled={disabled}
          onClick={() =>
            run(async () => {
              const { kept } = await invoke('learning.undo', job.id)
              onDone?.('undo', kept)
            })
          }
        >
          {t('Undo')}
        </Button>
      )}
      {waiting && (
        <Button
          size="xs"
          variant="ghost"
          aria-label={named(t('Dismiss'))}
          disabled={disabled}
          onClick={() =>
            run(async () => {
              await invoke('learning.dismiss', job.id)
              onDone?.('dismiss', 0)
            })
          }
        >
          {t('Dismiss')}
        </Button>
      )}
      {waiting && (
        <Button
          size="xs"
          variant="secondary"
          aria-label={named(scripts ? t('Read script, then apply') : t('Apply'))}
          disabled={disabled}
          aria-haspopup={scripts ? 'dialog' : undefined}
          onClick={scripts ? () => setDetails(true) : apply}
        >
          {scripts ? t('Read script, then apply') : t('Apply')}
        </Button>
      )}
      {details && (
        <LearningDetailsDialog
          host={host}
          job={job}
          onClose={() => setDetails(false)}
          onApply={scripts && !disabled ? apply : undefined}
        />
      )}
    </>
  )
}
