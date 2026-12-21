import { useEffect, useState, type RefObject } from 'react'
import { useDiffLayout } from '../git/diffLayout'

const NARROW_REVIEW = 720

/** Whether diffs read side by side: the saved choice, unless the review page is too narrow for two columns. */
export function useReviewLayout(root: RefObject<HTMLDivElement | null>, reviewId: string | undefined) {
  const [sideBySide] = useDiffLayout()
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const page = root.current
    if (!page) return
    const observer = new ResizeObserver(() => setNarrow(page.clientWidth < NARROW_REVIEW))
    observer.observe(page)
    setNarrow(page.clientWidth < NARROW_REVIEW)
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [reviewId] by design: the page mounts with the review
  }, [reviewId])
  return { split: sideBySide && !narrow }
}
