import { useRef } from 'react'
import { Clapperboard } from '@/icons'
import { RECORDING_ENDED, type ThreadRecording } from '@ramu/shared/recording'
import { Attachments } from '../composer/Attachments'
import { TranscriptRow } from './TranscriptRow'
import { t, useLanguage } from '../i18n'

/** A finished recording: its video, how long and smooth it really was, and why it ended when the agent did not end it. */
export function RecordingCard({ recording }: { recording: ThreadRecording }) {
  useLanguage()
  // The card opens the same viewer its file does.
  const video = useRef<HTMLDivElement>(null)
  const ended = RECORDING_ENDED[recording.endedBy]
  const facts = recording.frames
    ? [
        t('Recording · {0}', { 0: t('{0}s', { 0: String(recording.seconds) }) }),
        t(recording.frames === 1 ? '1 frame' : '{0} frames', { 0: recording.frames }),
        t('up to {0} frames a second', { 0: recording.peakFps }),
      ]
    : [t('Recording')]
  const title = t('Recording of {0}', { 0: recording.name })
  return (
    <TranscriptRow
      label={title}
      icon={<Clapperboard />}
      title={title}
      card
      meta={[...facts, ended && t(ended)]}
      onPress={
        recording.video ? () => video.current?.querySelector<HTMLElement>('button, [role=button]')?.click() : undefined
      }
      line={recording.error ? { text: t(recording.error), tone: 'bad' } : undefined}
      below={
        recording.video && (
          <div ref={video}>
            <Attachments files={[recording.video]} />
          </div>
        )
      }
    />
  )
}
