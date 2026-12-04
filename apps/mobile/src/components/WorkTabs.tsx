import { useRouter } from 'expo-router'
import { useSay } from '../i18n'
import { usePullRequestsWaiting } from '../runtime/pullRequestsWaiting'
import { useIssuesAvailable } from '../runtime/issues'
import { WORK_TAB_LABELS, workTabsShown, type WorkTab } from '../runtime/places'
import { Chips } from './NeedsYouParts'

/**
 * Work's tabs under its title, as chips that scroll sideways the way Needs you's do. Pull requests counts the ones
 * waiting on the person, as the desktop's tab does; Issues is there once a host has a tracker connected.
 */
export function WorkTabs({ value }: { value: WorkTab }) {
  const say = useSay()
  const router = useRouter()
  const pullsWaiting = usePullRequestsWaiting()
  const issues = useIssuesAvailable()
  return (
    <Chips
      value={value}
      onChange={(tab) => router.setParams({ tab: tab === 'work' ? undefined : tab })}
      options={workTabsShown(issues, value).map((key) => ({
        key,
        label: say(WORK_TAB_LABELS[key]),
        count: key === 'pulls' ? pullsWaiting : undefined,
      }))}
    />
  )
}
