import { Clapperboard } from '@/icons'
import { RECORDING_ENDED, type ThreadRecording } from '@ramu/shared/recording'
import { Attachments } from '../composer/Attachments'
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
    <section
      className="my-1 grid gap-2 rounded-(--radius-m) bg-fill p-[10px_12px] text-control"
      aria-label={t('Recording of {0}', { 0: recording.name })}
    >
      <header className="flex min-w-0 items-center gap-2">
        <Clapperboard size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 truncate font-medium text-muted-foreground">
          {t('Recording of {0}', { 0: recording.name })}
        </span>
      </header>
      {recording.video && <Attachments files={[recording.video]} />}
      {recording.error && <p className="m-0 text-caption text-bad break-words">{t(recording.error)}</p>}
      {(facts.length > 0 || ended) && (
        <p className="m-0 text-caption text-muted-foreground">
          {[...facts, ended && t(ended)].filter(Boolean).join(' · ')}
        </p>
      )}
    </section>
  )
}
