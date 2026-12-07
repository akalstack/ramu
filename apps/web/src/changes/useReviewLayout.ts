import { useEffect, useState, type RefObject } from 'react'
import { useDiffLayout } from '../git/diffLayout'
import { deviceStorage } from '../deviceStorage'

const NARROW_REVIEW = 720

/** Diff layout and file-tree visibility, remembered on the device and adapted to the review page's width. */
export function useReviewLayout(root: RefObject<HTMLDivElement | null>, reviewId: string | undefined) {
  const [sideBySide, changeLayout] = useDiffLayout()
  // A docked pane is too narrow for split diffs and a file tree beside them: diffs go inline (the saved choice is kept) and the tree folds away.
  const [narrow, setNarrow] = useState(false)
  const [treeOpen, setTreeOpen] = useState(() => {
      try {
        return deviceStorage.getItem('ramu.review-tree') !== 'closed'
      } catch {
        return true
      }
    }),
    [narrowTree, setNarrowTree] = useState(false)
  const showTree = narrow ? narrowTree : treeOpen
  const toggleTree = () => {
    if (narrow) {
      setNarrowTree(!narrowTree)
      return
    }
    setTreeOpen(!treeOpen)
    try {
      deviceStorage.setItem('ramu.review-tree', treeOpen ? 'closed' : 'open')
    } catch {}
  }
  const split = sideBySide && !narrow
  useEffect(() => {
    const page = root.current
    if (!page) return
    const observer = new ResizeObserver(() => setNarrow(page.clientWidth < NARROW_REVIEW))
    observer.observe(page)
    setNarrow(page.clientWidth < NARROW_REVIEW)
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [reviewId] by design: the page mounts with the review
  }, [reviewId])
  return { narrow, split, showTree, toggleTree, changeLayout, closeNarrowTree: () => setNarrowTree(false) }
}
