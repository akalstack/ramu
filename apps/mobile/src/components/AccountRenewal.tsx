import { useEffect } from 'react'
import { AppState, Platform } from 'react-native'
import { renewSession } from '../runtime/account'

/** Keeps this phone's Ramu account sign-in from ending while it is used: looked at on opening Ramu and coming back. */
export function AccountRenewal() {
  useEffect(() => {
    // A browser has no account sign-in.
    if (Platform.OS === 'web') return
    void renewSession()
    const active = AppState.addEventListener('change', (next) => {
      if (next === 'active') void renewSession()
    })
    return () => active.remove()
  }, [])
  return null
}
