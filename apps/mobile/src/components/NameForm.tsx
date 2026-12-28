import { useEffect, useRef, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { Sparkles } from '../icons'
import { useSay, useT } from '../i18n'
import { nameToSave, type NameSuggestion } from '../runtime/renameDraft'
import { font, space } from '../theme'
import { ActionError } from './Screen'
import { Button, T, TextField } from './ui'

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * The phone's one form for a name: a field, an optional suggestion, Cancel and Save. Nothing is stored until Save:
 * a suggestion is offered as a button that fills the field, and the person can still edit it. Save is off while the
 * name is empty or unchanged, shows progress while `onSave` runs, and on failure keeps the text and says why. Done on
 * the keyboard saves too. Leaving the form unsaved discards the draft (`onCancel`) and, if an older host already stored a
 * suggestion, puts the earlier title back.
 */
export function NameForm({
  current,
  placeholder,
  label,
  maxLength = 200,
  allowEmpty,
  disabled,
  note,
  suggest,
  allowSame,
  blocked,
  onDraft,
  onSave,
  onCancel,
  children,
}: {
  current: string
  placeholder: string
  label: string
  maxLength?: number
  /** An empty name is saved too, where it restores a default name. */
  allowEmpty?: boolean
  /** View-only or offline: the field and Save are off. */
  disabled?: boolean
  note?: string | null
  /** Asks the host for a name to offer; its failure is shown with a retry. Omitted when there is nothing to suggest from. */
  suggest?: () => Promise<NameSuggestion>
  /** The name as it is can be saved, where Save changes something else too. */
  allowSame?: boolean
  /** Save waits, though the name itself is fine. */
  blocked?: boolean
  /** The name as it is typed. */
  onDraft?: (name: string) => void
  /** Stores the name; a rejection keeps the form open with its reason. */
  onSave: (name: string) => Promise<unknown>
  onCancel: () => void
  children?: ReactNode
}) {
  const t = useT()
  const say = useSay()
  const [draft, setDraft] = useState(current)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [asking, setAsking] = useState(false)
  const [offered, setOffered] = useState<string | null>(null)
  const [suggestError, setSuggestError] = useState('')
  const live = useRef(true)
  useEffect(() => onDraft?.(draft), [draft, onDraft])
  const undo = useRef<NameSuggestion['undo']>(undefined)
  const saved = useRef(false)
  const asked = useRef(false)
  const discard = () => {
    const back = undo.current
    undo.current = undefined
    if (back && !saved.current) void back().catch(() => {})
  }
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      discard()
    }
  }, [])
  const next = nameToSave(draft, current, maxLength, allowEmpty) ?? (allowSame ? current : null)
  const save = async () => {
    if (next === null || saving || disabled || blocked) return
    setSaving(true)
    setError('')
    saved.current = true
    try {
      await onSave(next)
    } catch (failure) {
      saved.current = false
      if (live.current) setError(say('Could not save the name: {0}', { 0: reason(failure) }))
    } finally {
      if (live.current) setSaving(false)
    }
  }
  const ask = async () => {
    if (!suggest || asked.current || disabled) return
    asked.current = true
    setAsking(true)
    setSuggestError('')
    try {
      const got = await suggest()
      if (!live.current) return void got.undo?.().catch(() => {})
      undo.current = got.undo
      setOffered(got.title)
    } catch (failure) {
      if (live.current) setSuggestError(say('Could not suggest a name: {0}', { 0: reason(failure) }))
    } finally {
      asked.current = false
      if (live.current) setAsking(false)
    }
  }
  return (
    <View style={{ paddingHorizontal: space.l, paddingBottom: space.s, gap: space.m }}>
      <TextField
        autoFocus
        selectTextOnFocus
        disabled={disabled || saving}
        value={draft}
        onChangeText={setDraft}
        maxLength={maxLength}
        accessibilityLabel={label}
        placeholder={placeholder}
        returnKeyType="done"
        submitBehavior="blurAndSubmit"
        onSubmitEditing={() => void save()}
      />
      {note ? (
        <T size={font.caption} tone="text2">
          {note}
        </T>
      ) : null}
      {suggest ? (
        <View style={{ gap: space.s, alignItems: 'flex-start' }}>
          <Button
            kind="secondary"
            icon={Sparkles}
            title={asking ? say('Suggesting…') : suggestError ? say('Try again') : say('Suggest a name')}
            disabled={disabled || saving}
            busy={asking}
            onPress={() => void ask()}
          />
          {offered && offered !== draft.trim() ? (
            <Button
              kind="link"
              title={say('Use “{0}”', { 0: offered })}
              accessibilityHint={say('The name is only saved when you tap Save.')}
              onPress={() => setDraft(offered)}
            />
          ) : null}
          {suggestError ? <ActionError>{suggestError}</ActionError> : null}
        </View>
      ) : null}
      {error ? <ActionError>{error}</ActionError> : null}
      {children}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.m }}>
        <Button kind="ghost" title={t.cancel} disabled={saving} onPress={onCancel} />
        <Button
          title={saving ? say('Saving…') : t.save}
          accessibilityLabel={t.save}
          busy={saving}
          disabled={disabled || blocked || next === null}
          onPress={() => void save()}
        />
      </View>
    </View>
  )
}
