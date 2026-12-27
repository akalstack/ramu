import { useEffect } from 'react'
import { BackHandler, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { PICK_CHANGE_LIMIT, pickWord, type ArtifactPick } from '@ramu/shared/artifactPicker'
import { ChevronDown, ChevronUp, X } from '../icons'
import { useSay } from '../i18n'
import { font, space, useTheme } from '../theme'
import { KeyboardPadding } from './Keyboard'
import { Button, IconButton, T, TextField } from './ui'

/**
 * Under the artifact while the person chooses what to change: how to start, then what is chosen with larger, smaller
 * and remove, and the request. It is under the frame rather than over it, so it never covers the element.
 */
export function ArtifactPickPanel({
  picked,
  change,
  sending,
  onChange,
  onStep,
  onClear,
  onStop,
  onSend,
}: {
  picked: ArtifactPick | null
  change: string
  sending: boolean
  onChange: (text: string) => void
  onStep: (to: 'wider' | 'narrower') => void
  onClear: () => void
  onStop: () => void
  onSend: () => void
}) {
  const { c } = useTheme()
  const say = useSay()
  const insets = useSafeAreaInsets()
  // Android's Back lets go of the element first, then ends choosing, before it leaves the artifact.
  const back = picked ? onClear : onStop
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      back()
      return true
    })
    return () => subscription.remove()
  }, [back])
  const kind = picked && pickWord(picked.kind, say)
  return (
    // The keyboard pushes this up and takes its room from the frame above, which then keeps the element in view.
    <KeyboardPadding>
      <View
        style={{
          gap: space.s,
          paddingHorizontal: space.l,
          paddingTop: space.s,
          paddingBottom: Math.max(insets.bottom, space.s),
          borderTopWidth: 1,
          borderTopColor: c.line,
          backgroundColor: c.page,
        }}
      >
        {picked && kind ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View
                accessible
                accessibilityLiveRegion="polite"
                accessibilityLabel={`${say('Selected: {0}', { 0: kind })}. ${picked.text}`}
                style={{ flex: 1, minWidth: 0 }}
              >
                <T weight="600" numberOfLines={1}>
                  {kind}
                </T>
                {picked.text ? (
                  <T size={font.caption} tone="text2" numberOfLines={1}>
                    {picked.text}
                  </T>
                ) : null}
              </View>
              <IconButton
                icon={ChevronUp}
                label={say('Select the larger part around it')}
                disabled={!picked.wider}
                onPress={() => onStep('wider')}
              />
              <IconButton
                icon={ChevronDown}
                label={say('Select a smaller part inside it')}
                disabled={!picked.narrower}
                onPress={() => onStep('narrower')}
              />
              <IconButton icon={X} label={say('Clear selection')} onPress={onClear} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
              <TextField
                accessibilityLabel={say('What should change here?')}
                placeholder={say('What should change here?')}
                maxLength={PICK_CHANGE_LIMIT}
                value={change}
                onChangeText={onChange}
                style={{ flex: 1 }}
              />
              <Button title={say('Send')} disabled={sending || !change.trim()} onPress={onSend} />
            </View>
          </>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44 }}>
            <T accessibilityLiveRegion="polite" style={{ flex: 1 }}>
              {say('Tap what you want to change')}
            </T>
            <Button kind="ghost" title={say('Cancel')} onPress={onStop} />
          </View>
        )}
      </View>
    </KeyboardPadding>
  )
}
