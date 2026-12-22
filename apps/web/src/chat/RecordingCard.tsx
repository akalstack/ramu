import { Clapperboard } from '@/icons'
import { RECORDING_ENDED, type ThreadRecording } from '@ramu/shared/recording'
import { Attachments } from '../composer/Attachments'
import { TranscriptRow } from './TranscriptRow'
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
  const title = t('Recording of {0}', { 0: recording.name })
  return (
    <TranscriptRow
      label={title}
      icon={<Clapperboard />}
      title={title}
      note={[...facts, ended && t(ended)].filter(Boolean).join(' · ')}
      line={recording.error ? { text: t(recording.error), tone: 'bad' } : undefined}
      below={recording.video && <Attachments files={[recording.video]} />}
    />
  )
}
