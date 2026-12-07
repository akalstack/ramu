import { useRouter } from 'expo-router'
import { useSay } from '../i18n'
import { useIssuesAvailable } from '../runtime/issues'
import { WORK_SEGMENT_LABELS, workSegmentsShown, type WorkSegment } from '../runtime/places'
import { space } from '../theme'
import { Segmented } from './ui'

/** Work's segments under its title: Threads and Hosts, and Issues once a host has a tracker connected. */
export function WorkTabs({ value }: { value: WorkSegment }) {
  const say = useSay()
  const router = useRouter()
  return (
    <Segmented
      value={value}
      onChange={(segment) => router.setParams({ tab: segment === 'work' ? undefined : segment })}
      options={workSegmentsShown(useIssuesAvailable(), value).map((key) => ({
        key,
        label: say(WORK_SEGMENT_LABELS[key]),
      }))}
      style={{ marginHorizontal: space.l }}
    />
  )
}
