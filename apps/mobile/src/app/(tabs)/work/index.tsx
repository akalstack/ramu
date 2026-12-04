import { useLocalSearchParams } from 'expo-router'
import { PullRequestList } from '../../../components/PullRequestList'
import { WorkArtifacts } from '../../../components/WorkArtifacts'
import { WorkIssues } from '../../../components/WorkIssues'
import { WorkRoutines } from '../../../components/WorkRoutines'
import { WorkTabs } from '../../../components/WorkTabs'
import { WorkThreads } from '../../../components/WorkThreads'
import { workTabOf } from '../../../runtime/places'

/** Everything started or waiting to be, one tab each: threads, routines, issues, pull requests and artifacts. */
export default function WorkScreen() {
  const tab = workTabOf(useLocalSearchParams<{ tab?: string }>().tab)
  const tabs = <WorkTabs value={tab} />
  if (tab === 'routines') return <WorkRoutines tabs={tabs} />
  if (tab === 'issues') return <WorkIssues tabs={tabs} />
  if (tab === 'pulls') return <PullRequestList tabs={tabs} />
  if (tab === 'artifacts') return <WorkArtifacts tabs={tabs} />
  return <WorkThreads tabs={tabs} />
}
