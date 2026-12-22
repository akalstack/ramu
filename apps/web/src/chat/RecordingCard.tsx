import { Clapperboard } from '@/icons'
import { RECORDING_ENDED, type ThreadRecording } from '@ramu/shared/recording'
import { Attachments } from '../composer/Attachments'
import { CardBody, CardHeader, CardLine, TranscriptCard } from './TranscriptCard'
import { t, useLanguage } from '../i18n'

/** A finished recording: its video, how long and smooth it really was, and why it ended when the agent did not end it. */
export function RecordingCard({ recording }: { recording: ThreadRecording }) {
  useLanguage()
  const ended = RECORDING_ENDED[recording.endedBy]
  const facts = recording.frames
    ? [
        t('{0}s', { 0: String(recording.seconds) }),
        t(recording.frames === 1 ? '1 frame' : '{0} frames', { 0: recording.frames }),
        t('up to {0} frames a second', { 0: recording.peakFps }),
      ]
    : []
  return (
    <TranscriptCard label={t('Recording of {0}', { 0: recording.name })}>
      <CardHeader icon={<Clapperboard />} title={t('Recording of {0}', { 0: recording.name })} muted />
      <CardBody>
        <div className="flex min-w-0 flex-col gap-1.5 pl-6">
          {recording.video && <Attachments files={[recording.video]} />}
          {recording.error && <p className="m-0 text-caption text-bad break-words">{t(recording.error)}</p>}
        </div>
        {(facts.length > 0 || ended) && (
          <CardLine>{[...facts, ended && t(ended)].filter(Boolean).join(' · ')}</CardLine>
        )}
      </CardBody>
    </TranscriptCard>
  )
}
