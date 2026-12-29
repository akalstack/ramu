/* global document */
// What the pictures and the film both do with a page of the app.
import { execFileSync } from 'node:child_process'
import { hostname, userInfo } from 'node:os'

/** What this computer and its user are really called, which no picture may show. */
const REAL_NAMES = [
  hostname().replace(/\.local$/i, ''),
  userInfo().username,
  ...(process.platform === 'darwin'
    ? ['LocalHostName', 'ComputerName'].map((name) =>
        execFileSync('/usr/sbin/scutil', ['--get', name], { encoding: 'utf8' }).trim(),
      )
    : []),
].filter((name) => name.length > 3)

/** For a picture: no scrollbars, nor the search field that the phone's page for browsers lays over a pull request's buttons. */
export const CLEAN =
  '* { scrollbar-width: none !important } :has(> input[placeholder^="Search comments"]) { visibility: hidden }'

/** Text on screen; both apps keep places mounted that are out of sight. */
export const seen = (page, words, options) => page.getByText(words, options).filter({ visible: true })

/**
 * Every running animation at its first frame and no caret, so a picture taken again is the same picture. Stops when
 * the page names the computer the pictures are taken on.
 */
export const still = async (page) => {
  const shown = (await page.locator('body').innerText()).toLowerCase()
  if (REAL_NAMES.some((name) => shown.includes(name.toLowerCase())))
    throw new Error('The page shows the real name of this computer or its user')
  await page.evaluate(async () => {
    await document.fonts.ready
    document.activeElement?.blur?.()
    for (const animation of document.getAnimations()) {
      if (animation.effect?.getTiming().iterations === Infinity) animation.cancel()
      else animation.finish()
    }
  })
}
