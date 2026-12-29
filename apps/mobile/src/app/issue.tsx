import { useLocalSearchParams, useRouter } from 'expo-router'
import { IssuePage } from '../components/IssuePage'
import { ListSplit } from '../components/SplitPane'
import { WorkIssues } from '../components/WorkIssues'

/**
 * One issue by its address, from the Issues list or any link to it. On a wide window it sits beside that list, and
 * another issue picked there replaces it in place.
 */
export default function IssueRoute() {
  const router = useRouter()
  const { url } = useLocalSearchParams<{ url: string }>()
  return (
    <ListSplit pane={() => <WorkIssues pane={{ openUrl: url, open: (next) => router.setParams({ url: next }) }} />}>
      <IssuePage key={url} url={url} />
    </ListSplit>
  )
}
