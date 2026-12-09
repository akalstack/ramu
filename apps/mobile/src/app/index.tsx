import { Redirect } from 'expo-router'

/** The app opens on the threads, the first tab; "/" and old links to Ramu's chat land there. */
export default function Start() {
  return <Redirect href="/work" />
}
