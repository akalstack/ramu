import { useDiffLayout } from '../git/diffLayout'
import { SIDE_BY_SIDE_ROOM } from '../workspace/panelWidth'
import { useRoom } from '../workspace/useRoom'

/** Whether diffs read side by side: the saved choice, unless the review page is too narrow for two columns. */
export function useReviewLayout() {
  const [sideBySide] = useDiffLayout()
  const [room, measure] = useRoom(SIDE_BY_SIDE_ROOM)
  return { split: sideBySide && room, measure }
}
