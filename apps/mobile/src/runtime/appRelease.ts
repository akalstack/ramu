import Constants from 'expo-constants'

/** The Ramu release this build came from, as the desktop and the host show it, rather than the store's plain number. */
export function appRelease(): string {
  const release = Constants.expoConfig?.extra?.releaseVersion
  return typeof release === 'string' ? release : (Constants.expoConfig?.version ?? '')
}
