import { Redirect } from 'expo-router'

/** A link to one of Ramu's former topics, from an older host or a saved place, opens the threads instead. */
export default function FormerTopic() {
  return <Redirect href="/work" />
}
