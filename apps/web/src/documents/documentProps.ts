import type { ImageNavigation } from '../chat/ImageCanvas'
import type { OfficeProblem } from './officeArchive'

/** What every document viewer is given. New `bytes` for the same viewer are the same file changed on disk. */
export interface DocumentProps {
  bytes: Uint8Array
  name: string
  /** To the files before and after this one, where it is one of several. */
  navigation?: ImageNavigation
  /** Tells what stopped the file from being shown, or null once it is shown. */
  onState: (state: { ready: true } | { problem: OfficeProblem }) => void
}
