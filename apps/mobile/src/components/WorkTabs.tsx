import { useRouter } from 'expo-router'
import { MessageSquare, Monitor } from '../icons'
import { useSay } from '../i18n'
import { WORK_SEGMENTS, type WorkSegment } from '../runtime/places'
import { space } from '../theme'
import { Segmented, type Icon } from './ui'

const WORK_SEGMENT_ICONS: Readonly<Record<WorkSegment, Icon>> = {
  work: MessageSquare,
  hosts: Monitor,
}

/** The Threads tab's segments under its title: the threads, and the hosts' resources and disk. */
export function WorkTabs({ value }: { value: WorkSegment }) {
  const say = useSay()
  const router = useRouter()
  return (
    <Segmented
      value={value}
      onChange={(segment) => router.setParams({ tab: segment === 'work' ? undefined : segment })}
      options={WORK_SEGMENTS.map(({ key, label }) => ({ key, label: say(label), icon: WORK_SEGMENT_ICONS[key] }))}
      style={{ marginHorizontal: space.l }}
    />
  )
}
