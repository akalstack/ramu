import { useEffect, useState } from 'react'
import { StyleSheet, TextInput, View } from 'react-native'
import { Eye, EyeOff, KeyRound, ShieldAlert } from '../icons'
import { useSay } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
import { Button, IconButton, Sheet, SheetScrollView, T } from './ui'

const NOTE = 'The agent gets a private file with the value, never the value itself. The file is deleted after a day.'

/**
 * `/secret` on the phone: a name and a masked value in a sheet, saved on the host as the desktop's entry is. The draft
 * gets a reference to the file; the value never enters the message. Keeping it as a variable for later threads is
 * offered only on the host itself, as on an agent's request card.
 */
export function SecretSheet({
  open,
  onClose,
  onSave,
}: {
  open: boolean
  onClose: () => void
  /** Stores the value on the host and puts its reference in the draft; rejects with the host's reason. */
  onSave: (label: string, secret: string) => Promise<void>
}) {
  const say = useSay()
  const { c } = useTheme()
  const [label, setLabel] = useState('')
  const [secret, setSecret] = useState('')
  const [shown, setShown] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Each opening starts empty: a value typed and abandoned is not kept on screen.
  useEffect(() => {
    if (!open) return
    setLabel('')
    setSecret('')
    setShown(false)
    setError(null)
  }, [open])
  const ready = !!label.trim() && !!secret.trim() && !saving
  const save = async () => {
    if (!ready) return
    setSaving(true)
    setError(null)
    try {
      await onSave(label.trim(), secret)
      setSecret('')
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }
  const field = {
    color: c.text,
    backgroundColor: c.fill,
    borderRadius: radius.m,
    paddingHorizontal: space.m,
    paddingVertical: space.m,
    fontSize: font.body,
  }
  return (
    <Sheet open={open} onClose={onClose} title={say('Add a secret')} scroll={false}>
      <SheetScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }}>
        <View style={{ paddingHorizontal: space.l, gap: space.m }}>
          <View style={{ gap: space.xs }}>
            <T size={font.caption} tone="soft">
              {say('Name')}
            </T>
            <TextInput
              accessibilityLabel={say('Name')}
              placeholder={say('Vercel token')}
              placeholderTextColor={c.placeholder}
              value={label}
              maxLength={100}
              autoFocus
              autoCorrect={false}
              editable={!saving}
              returnKeyType="next"
              onChangeText={setLabel}
              style={field}
            />
          </View>
          <View style={{ gap: space.xs }}>
            <T size={font.caption} tone="soft">
              {say('Value')}
            </T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
              <TextInput
                accessibilityLabel={say('Value')}
                value={secret}
                maxLength={64 * 1024}
                secureTextEntry={!shown}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                textContentType="password"
                editable={!saving}
                returnKeyType="done"
                onSubmitEditing={() => void save()}
                onChangeText={setSecret}
                style={{ ...field, flex: 1 }}
              />
              <IconButton
                icon={shown ? EyeOff : Eye}
                label={shown ? say('Hide value') : say('Show value')}
                tone="muted"
                onPress={() => setShown(!shown)}
              />
            </View>
          </View>
          <T size={font.caption} tone={error ? 'bad' : 'muted'} accessibilityRole={error ? 'alert' : undefined}>
            {error ?? say(NOTE)}
          </T>
          <View style={{ flexDirection: 'row', gap: space.m, justifyContent: 'flex-end' }}>
            <Button title={say('Cancel')} kind="ghost" onPress={onClose} />
            <Button title={say('Add to message')} icon={KeyRound} disabled={!ready} onPress={() => void save()} />
          </View>
        </View>
      </SheetScrollView>
    </Sheet>
  )
}

/**
 * Above the message box instead of sending, when the draft looks like it holds a credential: save each one securely and
 * put a reference in its place, send as it is, or go back to the text.
 */
export function SecretGuardNotice({
  kinds,
  busy,
  onSave,
  onSendAnyway,
  onEdit,
}: {
  /** What each match looks like, in English (`GitHub token`). */
  kinds: string[]
  busy: boolean
  onSave: () => void
  onSendAnyway: () => void
  onEdit: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const named = [...new Set(kinds)].map((kind) => say(kind)).join(', ')
  return (
    <View
      accessibilityRole="alert"
      style={{
        gap: space.s,
        padding: space.m,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: c.lineStrong,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <ShieldAlert size={15} color={c.warn} strokeWidth={1.9} />
        <T size={font.control} weight="600" tone="warn" style={{ flexShrink: 1 }}>
          {kinds.length === 1
            ? say('{0} in your message', { 0: named })
            : say('{0} possible secrets in your message: {1}', { 0: kinds.length, 1: named })}
        </T>
      </View>
      <T size={font.caption} tone="muted">
        {say('Agents and the AI provider would see it. Save it securely and the message names a private file instead.')}
      </T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
        <Button title={say('Save securely')} icon={KeyRound} disabled={busy} onPress={onSave} />
        <Button title={say('Send anyway')} kind="secondary" disabled={busy} onPress={onSendAnyway} />
        <Button title={say('Edit')} kind="ghost" disabled={busy} onPress={onEdit} />
      </View>
    </View>
  )
}
