/* global document, getComputedStyle */
// Takes the screens of the home page's demo, in dark and light, on both devices, and where the visitor presses on each:
//
//   node scripts/showcase/demo-shots.mjs [folder]
//
// publish.mjs puts them in the site. Needs the same builds as capture.mjs.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { CLEAN, seen, still } from './pages.mjs'
import { MESSAGE, PROJECT, PROJECT_STEPS, THREADS } from './story.mjs'
import { openWorld } from './world.mjs'

/** Close to the size the demo has on the page, so the app's words are as large there as in the app. */
const WINDOW = { width: 1160, height: 740 }
const OPTIONS = ['Two months free', '10% off', 'No discount']
const out = resolve(process.argv[2] ?? 'output/showcase/demo')
mkdirSync(out, { recursive: true })

const world = await openWorld()
try {
  const [{ app, window: desktop }, phone] = await Promise.all([world.openDesktop(), world.openPhone()])
  await app.evaluate(({ BrowserWindow }, size) => {
    const [window] = BrowserWindow.getAllWindows()
    window.setMinimumSize(400, 400)
    window.setContentSize(size.width, size.height)
  }, WINDOW)
  for (const page of [desktop, phone]) page.setDefaultTimeout(8000)
  const { reminders, receipts, pricing } = THREADS
  const spots = { desktop: {}, phone: {} }

  const picture = async (page, name) => {
    if (page === desktop) await page.mouse.move(400, 735)
    for (const colorScheme of ['dark', 'light']) {
      await page.emulateMedia({ colorScheme })
      await delay(250)
      await still(page)
      await page.screenshot({
        path: join(out, `${page === desktop ? 'desktop' : 'phone'}-${name}-${colorScheme}.png`),
        caret: 'hide',
        style: CLEAN,
      })
    }
    await page.emulateMedia({ colorScheme: 'dark' })
    console.log(page === desktop ? 'desktop' : 'phone', name)
  }
  /** Notes the rounded box around a text, as parts of the screen, so it fits at any size. */
  const spot = async (page, name, locator, least = [0, 0]) => {
    const box = await locator.evaluate((element, [width, height]) => {
      const { clientWidth, clientHeight } = document.documentElement
      let each = element
      const fits = () => {
        const box = each.getBoundingClientRect()
        return parseFloat(getComputedStyle(each).borderTopLeftRadius) > 2 && box.width >= width && box.height >= height
      }
      while (each.parentElement && !fits()) each = each.parentElement
      const {
        x,
        y,
        width: wide,
        height: high,
      } = each.parentElement ? each.getBoundingClientRect() : element.getBoundingClientRect()
      return [x / clientWidth, y / clientHeight, wide / clientWidth, high / clientHeight]
    }, least)
    spots[page === desktop ? 'desktop' : 'phone'][name] = box.map((part) => Math.round(part * 10_000) / 10_000)
  }
  const closePanel = async () => {
    const panel = desktop.getByRole('button', { name: 'Hide workspace' }).first()
    if (!(await panel.isVisible())) return
    await panel.click()
    await delay(700)
  }
  const both = (step) => Promise.all([desktop, phone].map(step))

  // The message, before it is sent.
  await seen(desktop, 'New project').first().click()
  await delay(800)
  await seen(desktop, 'Antigravity').last().click()
  await seen(desktop, 'Antigravity', { exact: true }).last().click()
  await seen(desktop, 'Claude Medium', { exact: true }).last().click()
  await desktop.keyboard.press('Escape')
  await desktop.getByText('Refreshing usage limits').waitFor({ state: 'hidden', timeout: 30_000 })
  const composer = desktop.locator('[contenteditable=true], textarea').filter({ visible: true }).last()
  await composer.click()
  await desktop.evaluate(() => (document.activeElement.spellcheck = false))
  await desktop.keyboard.type(MESSAGE)
  await delay(400)
  await spot(desktop, 'message', desktop.getByRole('button', { name: 'Send' }).last())
  await picture(desktop, 'message')
  await composer.click()
  await desktop.keyboard.press('ControlOrMeta+a')
  await desktop.keyboard.press('Backspace')

  // The phone starts with the message just sent: its own box shows only the last line of it.
  await world.send({ hold: true })
  await both((page) => seen(page, PROJECT).first().click())
  await delay(900)
  await picture(phone, 'message')
  world.cue('project:start')
  await world.started()
  await delay(900)
  await both((page) => picture(page, 'started'))

  await world.skip(60)
  for (const cue of ['receipts:finish', `checks:${receipts.pull.number}`, 'pricing:ask']) world.cue(cue)
  await Promise.all([world.state(receipts.title, 'delivered'), world.state(pricing.title, 'asking')])
  await world.pulls()
  await both((page) => seen(page, 'Checks passed').first().waitFor())
  await phone.getByRole('button', { name: 'Move to activity' }).filter({ visible: true }).first().click()
  await delay(900)
  await both(async (page) => {
    const answer = seen(page, 'Answer', { exact: true }).last()
    await spot(page, 'asks', answer)
    await picture(page, 'asks')
    await answer.click()
  })

  await both((page) => seen(page, OPTIONS[0]).last().waitFor())
  await delay(1200)
  await both(async (page) => {
    await picture(page, 'question')
    const send = seen(page, page === desktop ? 'Send answer' : 'Submit', { exact: true }).last()
    for (const [index, words] of OPTIONS.entries()) {
      await spot(page, `option${index + 1}`, seen(page, words).last(), [180, 34])
      await seen(page, words).last().click()
      await delay(300)
      // A choice on a card opens its thread beside it as well.
      if (page === desktop) await closePanel()
      await picture(page, `chosen${index + 1}`)
    }
    await spot(page, 'send', send)
    // The story goes on with the answer the agent recommends.
    await seen(page, OPTIONS[0]).last().click()
  })
  await seen(phone, 'Submit', { exact: true }).last().click()
  await world.state(pricing.title, 'running')

  await world.skip(45)
  for (const { number } of [reminders.pull, pricing.pull]) world.cue(`checks:${number}`)
  for (const cue of ['reminders:finish', 'pricing:finish']) world.cue(cue)
  await Promise.all([reminders, pricing].map((thread) => world.state(thread.title, 'delivered')))
  await world.pulls()
  await both((page) => seen(page, PROJECT_STEPS.report[0].say).first().waitFor())
  await closePanel()
  await seen(desktop, PROJECT_STEPS.report[0].say).last().scrollIntoViewIfNeeded()
  await delay(1500)
  await both(async (page) => {
    await spot(page, 'done', seen(page, `#${receipts.pull.number}`).last())
    await picture(page, 'done')
  })

  await desktop.locator('.sidebar-place[data-place="pulls"]').click()
  await phone.goto(world.pageUrl)
  await seen(phone, 'Pull requests', { exact: true }).last().click()
  await both((page) => seen(page, receipts.pull.title).last().click())
  await delay(1800)
  await both(async (page) => {
    await spot(page, 'pull', seen(page, page === desktop ? 'Merge' : 'Merge…', { exact: true }).last())
    await picture(page, 'pull')
  })
  await desktop.getByRole('button', { name: 'Merge', exact: true }).last().click()
  await delay(2500)
  await world.pulls()
  await phone.reload()
  await both((page) => seen(page, 'Merged').first().waitFor({ timeout: 20_000 }))
  await delay(2500)
  await both((page) => picture(page, 'merged'))
  writeFileSync(join(out, 'spots.json'), `${JSON.stringify(spots, null, 2)}\n`)
} catch (error) {
  console.error(world.log().slice(-1500))
  for (const [index, page] of world.pages.entries()) await page.screenshot({ path: join(out, `failed-${index}.png`) })
  throw error
} finally {
  await world.close()
}
