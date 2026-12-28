/* global document, getComputedStyle */
// Takes the screens of the home page's scroll scene, in dark and light, on both devices, and notes the pieces of them that
// move by themselves:
//
//   node scripts/showcase/scene-shots.mjs [folder]
//
// publish.mjs puts them in the site. Needs the same builds as capture.mjs.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { CLEAN, seen, still } from './pages.mjs'
import { MESSAGE, PROJECT, PROJECT_STEPS, THREADS } from './story.mjs'
import { openWorld } from './world.mjs'

/** Small enough for the app's words to be readable on the page. */
const WINDOW = { width: 1160, height: 740 }
/** The answer the agent recommends. */
const ANSWER = 'Two months free'
const out = resolve(process.argv[2] ?? 'output/showcase/scene')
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

  const picture = async (page, name) => {
    if (page === desktop) await page.mouse.move(400, 735)
    for (const colorScheme of ['dark', 'light']) {
      await page.emulateMedia({ colorScheme })
      // The phone's page takes a moment to change its look.
      await delay(page === desktop ? 250 : 800)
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
  /** The rounded boxes the page's scroll scene cuts out of a screen: the message, the thread cards, the answer. */
  const pieces = { desktop: {}, phone: {} }
  const cut = async (page, name, locators, least) => {
    const boxes = locators.map((locator) =>
      locator.evaluate((element, [width, height]) => {
        for (let each = element; each; each = each.parentElement) {
          const box = each.getBoundingClientRect()
          const radius = parseFloat(getComputedStyle(each).borderTopLeftRadius)
          if (radius > 5 && box.width >= width && box.height >= height)
            return [box.x, box.y, box.width, box.height, radius].map((part) => Math.round(part * 100) / 100)
        }
        throw new Error(`No box around ${element.textContent}`)
      }, least),
    )
    pieces[page === desktop ? 'desktop' : 'phone'][name] = await Promise.all(boxes)
  }
  const cutCards = (page, name) =>
    cut(
      page,
      name,
      [reminders, receipts, pricing].map(({ title }) =>
        page === desktop ? seen(page, title).first() : seen(page, title, { exact: true }).last(),
      ),
      page === desktop ? [400, 40] : [340, 52],
    )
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
  await cut(desktop, 'message', [composer], [500, 60])
  await picture(desktop, 'message')
  await composer.click()
  await desktop.keyboard.press('ControlOrMeta+a')
  await desktop.keyboard.press('Backspace')

  // The phone starts with the message just sent: its own box shows only the last line of it.
  await world.send({ hold: true })
  await both((page) => seen(page, PROJECT).first().click())
  await delay(900)
  await cut(phone, 'message', [seen(phone, MESSAGE).last()], [200, 80])
  await picture(phone, 'message')
  world.cue('project:start')
  await world.started()
  await delay(900)
  await both(async (page) => {
    await cutCards(page, 'started')
    await picture(page, 'started')
  })

  await world.skip(60)
  for (const cue of ['receipts:finish', `checks:${receipts.pull.number}`, 'pricing:ask']) world.cue(cue)
  await Promise.all([world.state(receipts.title, 'delivered'), world.state(pricing.title, 'asking')])
  await world.pulls()
  await both((page) => seen(page, 'Checks passed').first().waitFor())
  await phone.getByRole('button', { name: 'Move to activity' }).filter({ visible: true }).first().click()
  await delay(900)
  await both(async (page) => {
    await cutCards(page, 'asks')
    await picture(page, 'asks')
  })

  await seen(phone, 'Answer', { exact: true }).last().click()
  await seen(phone, ANSWER).last().waitFor()
  await delay(1200)
  await cut(phone, 'question', [seen(phone, ANSWER).last()], [240, 34])
  await picture(phone, 'question')
  await seen(phone, ANSWER).last().click()
  await delay(300)
  await cut(phone, 'chosen', [seen(phone, ANSWER).last()], [240, 34])
  await picture(phone, 'chosen')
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
    await cutCards(page, 'done')
    await picture(page, 'done')
  })

  await phone.goto(world.pageUrl)
  await seen(phone, 'Pull requests', { exact: true }).last().click()
  await seen(phone, receipts.pull.title).last().click()
  await delay(1800)
  await cut(phone, 'pull', [seen(phone, 'Merge…', { exact: true }).last()], [200, 36])
  await picture(phone, 'pull')
  const size = { desktop: [WINDOW.width, WINDOW.height], phone: [402, 874] }
  writeFileSync(join(out, 'pieces.json'), `${JSON.stringify({ size, pieces }, null, 2)}\n`)
} catch (error) {
  console.error(world.log().slice(-1500))
  for (const [index, page] of world.pages.entries()) await page.screenshot({ path: join(out, `failed-${index}.png`) })
  throw error
} finally {
  await world.close()
}
