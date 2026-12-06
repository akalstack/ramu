import { useRouter } from 'expo-router'
import { useSay } from '../i18n'
import { useOpenPullRequestRows } from '../runtime/pullRequestsWaiting'
import { pullRequestCounts } from '@ramu/shared/countBadges'
import { useIssuesAvailable } from '../runtime/issues'
import { WORK_TAB_LABELS, workTabsShown, type WorkTab } from '../runtime/places'
import { Chips } from './NeedsYouParts'

/**
 * Work's tabs under its title, as chips that scroll sideways the way Needs you's do. Pull requests shows the ones
 * waiting on the person as a red badge and the other open ones as a plain number, as the desktop's tab does; Issues is
 * there once a host has a tracker connected.
 */
export function WorkTabs({ value }: { value: WorkTab }) {
  const say = useSay()
  const router = useRouter()
  const pulls = pullRequestCounts(useOpenPullRequestRows())
  const issues = useIssuesAvailable()
  return (
    <Chips
      value={value}
      onChange={(tab) => router.setParams({ tab: tab === 'work' ? undefined : tab })}
      options={workTabsShown(issues, value).map((key) => ({
        key,
        label: say(WORK_TAB_LABELS[key]),
        badge: key === 'pulls' ? pulls.waiting : undefined,
        count: key === 'pulls' ? pulls.other : undefined,
        accessibilityLabel:
          key === 'pulls' && (pulls.waiting || pulls.other)
            ? [
                say(WORK_TAB_LABELS[key]),
                pulls.waiting ? say('{0} need you', { 0: pulls.waiting }) : '',
                pulls.other ? say('{0} more', { 0: pulls.other }) : '',
              ]
                .filter(Boolean)
                .join(', ')
            : undefined,
      }))}
    />
  )
}
