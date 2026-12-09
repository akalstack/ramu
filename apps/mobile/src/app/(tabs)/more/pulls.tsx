import { Redirect, useLocalSearchParams } from 'expo-router'

/** Pull requests have their own tab; a link or saved place naming /more/pulls lands there with its narrowing. */
export default function MorePullsRedirect() {
  const params = useLocalSearchParams<Record<string, string>>()
  return <Redirect href={{ pathname: '/pulls', params }} />
}
