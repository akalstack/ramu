import { useRouter } from 'expo-router'
import { CircleDot, MessageSquare, Monitor } from '../icons'
import { useSay } from '../i18n'
import { useIssuesAvailable } from '../runtime/issues'
import { WORK_SEGMENT_LABELS, workSegmentsShown, type WorkSegment } from '../runtime/places'
import { space } from '../theme'
import { Segmented, type Icon } from './ui'

const WORK_SEGMENT_ICONS: Readonly<Record<WorkSegment, Icon>> = {
  work: MessageSquare,
  hosts: Monitor,
  issues: CircleDot,
}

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
        icon: WORK_SEGMENT_ICONS[key],
      }))}
      style={{ marginHorizontal: space.l }}
    />
  )
}
