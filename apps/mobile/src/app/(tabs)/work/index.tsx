import { Redirect, useLocalSearchParams } from 'expo-router'
import { WorkIssues } from '../../../components/WorkIssues'
import { WorkTabs } from '../../../components/WorkTabs'
import { WorkThreads } from '../../../components/WorkThreads'
import { workHref, workSegmentOf, workTabOf } from '../../../runtime/places'

/** Threads, Hosts, and Issues once a tracker is connected. A link to a page that moved under More goes there. */
export default function WorkScreen() {
  const { tab: named, ...params } = useLocalSearchParams<Record<string, string>>()
  const tab = workTabOf(named)
  if (tab === 'pulls' || tab === 'routines' || tab === 'artifacts') return <Redirect href={workHref(tab, params)} />
  const segment = workSegmentOf(named)
  const tabs = <WorkTabs value={segment} />
  if (segment === 'issues') return <WorkIssues tabs={tabs} />
  return <WorkThreads tabs={tabs} hosts={segment === 'hosts'} />
}
