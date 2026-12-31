import { useState } from 'react'
import { Alert, View } from 'react-native'
import { VOICE_NOTES_HELP, VOICE_NOTE_LANGUAGES, voiceNotesLine, type VoiceNotesStatus } from '@ramu/shared/voiceNotes'
import { useSay } from '../i18n'
import { failed } from '../runtime/feedback'
import { useStore } from '../runtime/store'
import { space } from '../theme'
import { ChoiceRow, ToggleRow } from './SettingRows'
import { Button, Card, Divider, SectionLabel } from './ui'

/** Whether the host writes down voice notes, with what that needs: a download, its progress, and removing it. */
export function VoiceNotes({
  hostId,
  status,
  canAdminister,
}: {
  hostId: string
  status: VoiceNotesStatus
  canAdminister: boolean
}) {
  const say = useSay()
  const { invoke } = useStore()
  const [busy, setBusy] = useState(false)
  const line = voiceNotesLine(status)
  const disabled = busy || !canAdminister
  // The host says itself what became of it, as `channels:changed`.
  const run = (work: Promise<unknown>) => {
    setBusy(true)
    return work.catch(failed).finally(() => setBusy(false))
  }
  return (
    <>
      <SectionLabel>{say('Voice notes')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        <ToggleRow
          title={say('Write down voice notes')}
          help={`${say(VOICE_NOTES_HELP)} ${say(line.text, line.values)}`}
          value={status.on}
          disabled={disabled || status.state === 'unsupported'}
          onChange={(on) => run(invoke(hostId, 'channels.voiceNotes', { on }))}
        />
        {status.on ? (
          <>
            <Divider inset={space.l} />
            <ChoiceRow
              title={say('Language in voice notes')}
              help={say('Automatic hears it from each note. Choose one if it often guesses wrong.')}
              value={status.language}
              options={[
                { value: 'auto', label: say('Automatic') },
                ...VOICE_NOTE_LANGUAGES.map(({ id, name }) => ({ value: id, label: name })),
              ]}
              disabled={disabled}
              onChange={(language) => void run(invoke(hostId, 'channels.voiceNotes', { language: String(language) }))}
            />
          </>
        ) : null}
      </Card>
      {(status.on && status.state === 'missing') || status.state === 'ready' ? (
        <View style={{ flexDirection: 'row', paddingHorizontal: space.l, paddingTop: space.s }}>
          {status.state === 'ready' ? (
            <Button
              size="sm"
              kind="ghost"
              title={say('Remove')}
              accessibilityLabel={say('Remove what voice notes downloaded')}
              disabled={disabled}
              onPress={() =>
                Alert.alert(
                  say('Remove what voice notes downloaded'),
                  say('Voice notes turn off, and turning them on downloads it again.'),
                  [
                    { text: say('Cancel'), style: 'cancel' },
                    {
                      text: say('Remove'),
                      style: 'destructive',
                      onPress: () => void run(invoke(hostId, 'channels.voiceNotes.remove')),
                    },
                  ],
                )
              }
            />
          ) : (
            <Button
              size="sm"
              kind="secondary"
              title={status.error ? say('Try again') : say('Download')}
              disabled={disabled}
              onPress={() => void run(invoke(hostId, 'channels.voiceNotes', { on: true }))}
            />
          )}
        </View>
      ) : null}
    </>
  )
}
