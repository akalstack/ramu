/* global document */
// What the pictures and the film both do with a page of the app.

/** Text on screen; both apps keep places mounted that are out of sight. */
export const seen = (page, words, options) => page.getByText(words, options).filter({ visible: true })

/** Every running animation at its first frame and no caret, so a picture taken again is the same picture. */
export const still = (page) =>
  page.evaluate(async () => {
    await document.fonts.ready
    document.activeElement?.blur?.()
    for (const animation of document.getAnimations()) {
      if (animation.effect?.getTiming().iterations === Infinity) animation.cancel()
      else animation.finish()
    }
  })
