const lengthOf = (value: string) => parseFloat(value) || 0

/**
 * The part of a scroller nothing floats over, in viewport pixels: its box less its scroll padding, which is also where
 * the browser brings an element into view.
 */
export function clearView(scroller: HTMLElement) {
  const { top, bottom, left, right } = scroller.getBoundingClientRect()
  const style = getComputedStyle(scroller)
  return {
    top: top + lengthOf(style.scrollPaddingTop),
    bottom: bottom - lengthOf(style.scrollPaddingBottom),
    left,
    right,
  }
}
