/**
 * For a box that scrolls inside a padded card, dialog or popover and has no padding of its own: it reaches into the
 * container's right padding and gives the same room back, so the floating scrollbar, which takes no width, runs beside
 * the text instead of over it and nothing inside moves. The 10px hold the bar's 9px strip (`floatingScrollbars.ts`); a
 * container with more says so in `--scroll-margin`, and the bar then runs along its edge.
 */
export const SCROLL_IN_MARGIN = 'mr-[calc(-1*var(--scroll-margin,10px))] pr-(--scroll-margin,10px)'
