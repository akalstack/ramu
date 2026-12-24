import { useSyncExternalStore } from 'react'
import { Alert, Modal, Pressable, ScrollView, View, type AlertButton, type AlertOptions } from 'react-native'
import { font, radius, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { Button, T } from './ui'

interface Shown {
  title: string
  message: string
  buttons: readonly AlertButton[]
  options?: AlertOptions
}

let waiting: readonly Shown[] = []
const listeners = new Set<() => void>()
const set = (next: readonly Shown[]) => {
  waiting = next
  listeners.forEach((listener) => listener())
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

// react-native-web's own does nothing, so every question and message in the app would be lost, removing a host included.
Alert.alert = (title, message, buttons, options) =>
  set([...waiting, { title: title ?? '', message: message ?? '', buttons: buttons?.length ? buttons : [{}], options }])

/** Shows what the app says through `Alert.alert` in a browser, one at a time. */
export function Alerts() {
  const { c } = useTheme()
  const say = useSay()
  const shown = useSyncExternalStore(subscribe, () => waiting)[0]
  if (!shown) return null
  const { title, message, buttons, options } = shown
  const press = (button: AlertButton | undefined) => {
    set(waiting.slice(1))
    if (button) (button.onPress as (() => void) | undefined)?.()
    else options?.onDismiss?.()
  }
  // Escape and a press outside answer as Cancel does; a question with no way out waits for a choice.
  const cancel = buttons.find((button) => button.style === 'cancel') ?? (buttons.length === 1 ? buttons[0] : undefined)
  const leave = () => {
    if (cancel || options?.cancelable) press(cancel)
  }
  const ordered = [...buttons.filter((button) => button !== cancel), ...(cancel ? [cancel] : [])]
  return (
    <Modal visible transparent animationType="none" onRequestClose={leave}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.l }}>
        <Pressable
          accessible={false}
          tabIndex={-1}
          onPress={leave}
          style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.4)' }}
        />
        <View
          role="alertdialog"
          aria-label={title}
          style={{
            width: '100%',
            maxWidth: 360,
            maxHeight: '90%',
            backgroundColor: c.raised,
            borderRadius: radius.card,
            padding: space.l,
            gap: space.m,
          }}
        >
          <T weight="600" size={font.body}>
            {title}
          </T>
          {message ? (
            <ScrollView style={{ flexGrow: 0 }}>
              <T tone="text2" size={font.control}>
                {message}
              </T>
            </ScrollView>
          ) : null}
          <View style={{ gap: space.s }}>
            {ordered.map((button, index) => (
              <Button
                key={index}
                title={button.text ?? say('OK')}
                kind={button.style === 'destructive' ? 'destructive' : button === cancel ? 'secondary' : 'primary'}
                onPress={() => press(button)}
              />
            ))}
          </View>
        </View>
      </View>
    </Modal>
  )
}
