// Takes every public picture of the desktop and phone apps again, in dark and light, with the made-up shop of story.mjs:
//
//   pnpm build && pnpm --filter @ramu/mobile build:browser
//   node scripts/showcase/capture.mjs [folder] [--only desktop-project,phone-question]
//
// The desktop is the built app. The phone is its page for browsers at iPhone size, which differs from the iPhone app in
// its tab bar, glass and system fonts. See docs/contributing/pictures.md.
/* global document */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { ARTIFACT, ARTIFACT_THREAD, PROJECT, PROJECT_STEPS, THREADS } from './story.mjs'
import { openWorld } from './world.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { only: { type: 'string' } } })
const out = resolve(positionals[0] ?? 'output/showcase')
const only = values.only?.split(',')
mkdirSync(out, { recursive: true })

/** Scrollbars, and a search field that the phone's page for browsers lays over the pull request's own buttons. */
const HIDDEN = '* { scrollbar-width: none !important } input[placeholder^="Search comments"] { visibility: hidden }'

const world = await openWorld()
try {
  const [{ window: desktop }, phone] = await Promise.all([world.openDesktop(), world.openPhone()])
  for (const page of [desktop, phone]) page.setDefaultTimeout(8000)
  const { reminders, receipts, pricing } = THREADS

  /** Text on screen; both apps keep places mounted that are out of sight. */
  const seen = (page, words, options) => page.getByText(words, options).filter({ visible: true })

  /** Every running animation at its first frame and no caret, so a picture taken again is the same picture. */
  const still = (page) =>
    page.evaluate(async () => {
      await document.fonts.ready
      document.activeElement?.blur?.()
      for (const animation of document.getAnimations()) {
        if (animation.effect?.getTiming().iterations === Infinity) animation.cancel()
        else animation.finish()
      }
    })
  const picture = async (name, page) => {
    if (only && !only.includes(name)) return
    if (page === desktop) await page.mouse.move(700, 895)
    for (const colorScheme of ['dark', 'light']) {
      await page.emulateMedia({ colorScheme })
      await delay(250)
      await still(page)
      await page.screenshot({ path: join(out, `${name}-${colorScheme}.png`), caret: 'hide', style: HIDDEN })
    }
    await page.emulateMedia({ colorScheme: 'dark' })
    console.log(name)
  }
  const place = (name) => desktop.locator(`.sidebar-place[data-place="${name}"]`).click()
  const tap = (words, which = 'first') => seen(phone, words, { exact: true })[which]().click()
  const settle = () => delay(900)

  await world.send()
  await seen(desktop, PROJECT).first().click()
  await world.started()
  await settle()
  await tap(PROJECT)
  await settle()
  await Promise.all([picture('desktop-started', desktop), picture('phone-started', phone)])

  // The moment the pictures are about: one at work, one ready to review, one asking.
  await world.skip(60)
  for (const cue of ['receipts:finish', `checks:${receipts.pull.number}`, 'pricing:ask']) world.cue(cue)
  await Promise.all([world.state(receipts.title, 'delivered'), world.state(pricing.title, 'asking')])
  await world.pulls()
  await Promise.all([desktop, phone].map((page) => seen(page, 'Checks passed').first().waitFor()))
  await settle()
  await Promise.all([picture('desktop-project', desktop), picture('phone-project', phone)])

  await Promise.all([seen(desktop, receipts.title).first().click(), tap('Answer', 'last')])
  await settle()
  await Promise.all([picture('desktop-thread', desktop), picture('phone-question', phone)])
  await seen(desktop, 'Edited 2 files').first().click()
  await delay(1500)
  await picture('desktop-changes', desktop)
  await phone.goBack()
  await Promise.all([place('needs-you'), settle()])
  await Promise.all([picture('desktop-needs-you', desktop), picture('phone-work', phone)])
  await Promise.all([place('pulls'), tap('Pull requests', 'last')])
  await Promise.all([desktop, phone].map((page) => seen(page, receipts.pull.title).last().click()))
  await delay(1800)
  await Promise.all([picture('desktop-pull-request', desktop), picture('phone-pull-request', phone)])

  await world.thread(ARTIFACT_THREAD.title, ARTIFACT_THREAD.message)
  await phone.goto(world.pageUrl)
  await Promise.all([desktop, phone].map((page) => seen(page, ARTIFACT_THREAD.title).first().click()))
  await delay(1800)
  await picture('desktop-artifact', desktop)
  await phone.getByRole('button', { name: 'Expand' }).click()
  await delay(1500)
  await picture('phone-artifact', phone)

  // The answer, and everything green.
  await phone.goto(world.pageUrl)
  await Promise.all([desktop, phone].map((page) => seen(page, PROJECT).first().click()))
  await tap('Answer', 'last')
  await seen(phone, 'Two months free').last().click()
  await seen(phone, 'Submit', { exact: true })
    .last()
    .evaluate((element) => element.scrollIntoView({ block: 'center' }))
  await settle()
  await picture('phone-answer', phone)
  await tap('Submit', 'last')
  await world.skip(45)
  for (const { number } of [reminders.pull, pricing.pull]) world.cue(`checks:${number}`)
  for (const cue of ['reminders:finish', 'pricing:finish']) world.cue(cue)
  await Promise.all([reminders, pricing].map((thread) => world.state(thread.title, 'delivered')))
  await world.pulls()
  await Promise.all([desktop, phone].map((page) => seen(page, PROJECT_STEPS.report[0].say).first().waitFor()))
  await seen(phone, PROJECT_STEPS.report[0].say)
    .last()
    .evaluate((element) => element.scrollIntoView({ block: 'center' }))
  const panel = desktop.getByRole('button', { name: 'Hide workspace' })
  if (await panel.first().isVisible()) await panel.first().click()
  await delay(1500)
  await Promise.all([picture('desktop-done', desktop), picture('phone-done', phone)])
  console.log(`Pictures in ${out}; the artifact is “${ARTIFACT.title}”.`)
} catch (error) {
  console.error(world.log().slice(-2000))
  throw error
} finally {
  await world.close()
}
