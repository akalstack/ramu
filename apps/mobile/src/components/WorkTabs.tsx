import { useRouter } from 'expo-router'
import { useSay } from '../i18n'
import { useIssuesAvailable } from '../runtime/issues'
import { WORK_TAB_LABELS, workTabsShown, type WorkTab } from '../runtime/places'
import { Chips } from './NeedsYouParts'

/**
 * Work's segments under its title, as chips like Needs you's: Threads, and Issues once a host has a tracker connected.
 * With only Threads there is nothing to switch, so no chips are drawn.
 */
export function WorkTabs({ value }: { value: WorkTab }) {
  const say = useSay()
  const router = useRouter()
  const shown = workTabsShown(useIssuesAvailable(), value)
  if (shown.length < 2) return null
  return (
    <Chips
      value={value}
      onChange={(tab) => router.setParams({ tab: tab === 'work' ? undefined : tab })}
      options={shown.map((key) => ({ key, label: say(WORK_TAB_LABELS[key]) }))}
    />
  )
}
