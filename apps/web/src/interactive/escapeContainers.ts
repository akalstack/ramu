/**
 * Lets an element inside the transcript cover the whole window. The virtualized list contains its rows and its
 * viewport, and fades its edges with a mask, and each of those holds a `position: fixed` descendant inside it. Only the
 * ancestors that do are released, and only until the returned function is called, so scrolling keeps its speed. Moving
 * the element instead would reload the document it frames.
 */
export function escapeContainers(element: Element): () => void {
  const released: Element[] = []
  for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const style = getComputedStyle(parent)
    if (style.contain === 'none' && style.maskImage === 'none') continue
    parent.setAttribute('data-holds-expanded', '')
    released.push(parent)
  }
  return () => {
    for (const parent of released) parent.removeAttribute('data-holds-expanded')
  }
}
