import { Alert } from 'react-native'

/** Clearing ends what may be hours of automatic work and cannot be undone, so the phone asks first, as the desktop does. */
export function confirmClearGoal(say: (text: string) => string, clear: () => void): void {
  Alert.alert(
    say('Clear this goal?'),
    say('A turn already running finishes, then the thread stops working toward it. Its messages and changes stay.'),
    [
      { text: say('Cancel'), style: 'cancel' },
      { text: say('Clear goal'), style: 'destructive', onPress: clear },
    ],
  )
}
