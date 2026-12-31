import { useState } from 'react'
import { VOICE_NOTES_HELP, VOICE_NOTE_LANGUAGES, voiceNotesLine, type VoiceNotesStatus } from '@ramu/shared/voiceNotes'
import { Button } from '@/components/desktop-button'
import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Switch } from '@/components/ui/switch'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { Dropdown } from '../Menu'
import { useSettingsInvoke } from '../settings/SettingsScope'

/** Whether this host writes down voice notes, with what that needs: a download, its progress, and removing it. */
export function VoiceNotes({ status, canAdminister }: { status: VoiceNotesStatus; canAdminister: boolean }) {
  const invoke = useSettingsInvoke()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const line = voiceNotesLine(status)
  const disabled = busy || !canAdminister
  // The host says itself what became of it, as `channels:changed`.
  const run = (work: Promise<unknown>) => {
    setBusy(true)
    setError(null)
    work.catch((reason: unknown) => setError(errorText(reason))).finally(() => setBusy(false))
  }
  return (
    <>
      <SettingsGroupTitle>{t('Voice notes')}</SettingsGroupTitle>
      <SettingsRow>
        <SettingsLabel
          title={t('Write down voice notes')}
          help={`${t(VOICE_NOTES_HELP)} ${t(line.text, line.values)}`}
        />
        <span className="flex flex-none items-center gap-1.5">
          {status.on && status.state === 'missing' && (
            <Button
              variant="secondary"
              size="sm"
              disabled={disabled}
              onClick={() => run(invoke('channels.voiceNotes', { on: true }))}
            >
              {status.error ? t('Try again') : t('Download')}
            </Button>
          )}
          {status.state === 'ready' && (
            <Button
              variant="ghost"
              size="sm"
              disabled={disabled}
              aria-label={t('Remove what voice notes downloaded')}
              onClick={() => run(invoke('channels.voiceNotes.remove'))}
            >
              {t('Remove')}
            </Button>
          )}
          <Switch
            aria-label={t('Write down voice notes')}
            checked={status.on}
            disabled={disabled || status.state === 'unsupported'}
            onCheckedChange={(on) => run(invoke('channels.voiceNotes', { on }))}
          />
        </span>
      </SettingsRow>
      {status.on && (
        <SettingsRow>
          <SettingsLabel
            title={t('Language in voice notes')}
            help={t('Automatic hears it from each note. Choose one if it often guesses wrong.')}
          />
          <Dropdown
            label={t('Language in voice notes')}
            value={status.language}
            disabled={disabled}
            options={[
              { value: 'auto', label: t('Automatic') },
              ...VOICE_NOTE_LANGUAGES.map(({ id, name }) => ({ value: id, label: name })),
            ]}
            onChange={(language) => run(invoke('channels.voiceNotes', { language }))}
          />
        </SettingsRow>
      )}
      {error && (
        <p role="alert" className="m-0 text-caption text-destructive">
          {error}
        </p>
      )}
    </>
  )
}
