import { forgeBrand } from '@ramu/shared/brands'
import { CircleDot } from '../icons'
import { useTheme } from '../theme'
import { BrandIcon } from './Logos'

const TRACKER_NAMES: Record<string, string> = { github: 'GitHub', gitlab: 'GitLab', jira: 'Jira', linear: 'Linear' }
/** What a tracker is called, for a button that opens it. */
export const trackerName = (tracker: string) => TRACKER_NAMES[tracker] ?? tracker

/** The tracker's own mark before an issue's key: GitHub, GitLab, Jira or Linear; another connector's is a plain issue dot. */
export function TrackerMark({ tracker, size = 12 }: { tracker: string; size?: number }) {
  const { c } = useTheme()
  if (tracker === 'github' || tracker === 'gitlab') return <BrandIcon brand={forgeBrand(tracker)} size={size} />
  if (tracker === 'jira' || tracker === 'linear')
    return <BrandIcon brand={tracker === 'jira' ? 'atlassian' : 'linear'} size={size} />
  return <CircleDot size={size} color={c.text3} />
}
