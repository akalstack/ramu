import { Redirect } from 'expo-router'

/** Settings opens over the tabs from the Threads header; a link or saved place naming /more/settings still lands there. */
export default function MoreSettingsRedirect() {
  return <Redirect href="/settings" />
}
