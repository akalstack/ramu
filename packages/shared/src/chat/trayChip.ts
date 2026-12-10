/**
 * What a composer tray chip shows beside its name, one rule on desktop and phone: something that waits on the person
 * shows the amber badge alone, live work (an agent driving the browser, agents at work) the green dot alone, and
 * otherwise the chip shows how many it holds ("Servers · 3"). The count is the chip's alone; the card or sheet it opens
 * names the thing without it.
 */
export function trayChip({
  count,
  live = false,
  needsYou = false,
}: {
  count?: number
  live?: boolean
  needsYou?: boolean
}): { count: number | null; mark: 'needs-you' | 'live' | null } {
  if (needsYou) return { count: null, mark: 'needs-you' }
  if (live) return { count: null, mark: 'live' }
  return { count: count ?? null, mark: null }
}
