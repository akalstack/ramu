import { useState } from 'react'
import { Circle, Square } from 'lucide-react'
import type { ActiveRecording } from '@ramu/shared/recording'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'
import { notifyError } from './Notifications'

/** Says the agent is recording and what, with its Stop in reach above the message box until it ends. */
export function RecordingNote({
  taskId,
  recording,
  readOnly,
}: {
  taskId: string
  recording: ActiveRecording
  readOnly: boolean
}) {
  useLanguage()
  const { invoke } = useHost()
  const [stopping, setStopping] = useState(false)
  return (
    <div className="flex min-h-7 items-center gap-2 px-1 text-caption" role="status">
      <Circle size={10} className="flex-none fill-current text-bad" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{t('Recording {0}', { 0: recording.name })}</span>
      {!readOnly && (
        <Button
          variant="ghost"
          size="sm"
          className="flex-none text-bad"
          disabled={stopping}
          onClick={() => {
            setStopping(true)
            void invoke('recordings.stop', taskId, recording.id)
              .catch((error) => notifyError(errorText(error)))
              .finally(() => setStopping(false))
          }}
        >
          <Square size={11} className="fill-current" aria-hidden="true" />
          {t('Stop recording')}
        </Button>
      )}
    </div>
  )
}
