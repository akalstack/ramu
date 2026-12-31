/* global document, getComputedStyle */
// Takes the stills the film is made of: one for each moment of the story on each device, one for each letter typed, and
// the running animation of the threads at work, frame by frame.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { seen, still } from './pages.mjs'
import { MESSAGE, PROJECT, PROJECT_STEPS, THREADS } from './story.mjs'
import { openWorld } from './world.mjs'

/** The part of the window where the message is typed, and the part with the thread cards, in points. The cards stand
    further left once the project's summary has opened beside them, so theirs starts this far before the first one. */
const TYPING = { x: 430, y: 230, width: 830, height: 350 }
const CARDS = { before: 15, y: 230, width: 830, height: 240 }
const PULSE_FRAMES = 40

export async function takeShots(out) {
  mkdirSync(out, { recursive: true })
  const world = await openWorld()
  try {
    const [{ window: desktop }, phone] = await Promise.all([
      world.openDesktop({ scale: 3, appearance: 'light' }),
      world.openPhone({ appearance: 'light' }),
    ])
    for (const page of [desktop, phone]) page.setDefaultTimeout(8000)
    const { reminders, receipts, pricing } = THREADS
    const places = {}
    /** The box a text sits in: the nearest rounded one of at least this size around the first match that has one. */
    const box = (locator, width, height) =>
      locator.evaluateAll(
        (elements, [width, height]) => {
          for (const element of elements)
            for (let each = element; each; each = each.parentElement) {
              const { x, y, width: wide, height: high } = each.getBoundingClientRect()
              const radius = parseFloat(getComputedStyle(each).borderTopLeftRadius)
              if (radius > 5 && wide >= width && high >= height) return { x, y, width: wide, height: high, radius }
            }
          throw new Error(`No box around ${elements[0]?.textContent}`)
        },
        [width, height],
      )
    /** The row of one choice of the question. It has no corners of its own, being one of a list, so it gets some. */
    const option = async (words) => {
      const { x, y, width, height } = await phone.getByRole('radio', { name: words }).last().boundingBox()
      return { x, y, width, height, radius: 10 }
    }
    const boxes = { typing: [], desktop: {}, phone: {}, options: {} }
    /** Where each thread's card is at this moment, on both devices. */
    const cards = async (name) => {
      const threads = [reminders, receipts, pricing]
      boxes.desktop[name] = await Promise.all(
        // The summary beside them names the threads too, in narrower rows.
        threads.map((thread) => box(seen(desktop, thread.title, { exact: true }), 400, 40)),
      )
      boxes.phone[name] = await Promise.all(
        threads.map((thread) => box(seen(phone, thread.title, { exact: true }).last(), 340, 52)),
      )
    }
    const shot = (page, name, clip) =>
      page.screenshot({
        path: join(out, `${name}.jpg`),
        type: 'jpeg',
        quality: 93,
        caret: 'hide',
        style: '* { scrollbar-width: none !important }',
        ...(clip ? { clip } : {}),
      })
    const moment = async (page, name) => {
      await delay(900)
      if (page === desktop) await page.mouse.move(700, 895)
      await still(page)
      await shot(page, name)
      console.log(name)
    }
    const both = (name) => Promise.all([moment(desktop, `desktop-${name}`), moment(phone, `phone-${name}`)])
    const spot = async (name, locator) => {
      const { x, y, width, height } = await locator.boundingBox()
      places[name] = { x: x + width / 2, y: y + height / 2 }
    }

    await seen(desktop, 'New project').first().click()
    await delay(800)
    await seen(desktop, 'Antigravity').last().click()
    await seen(desktop, 'Antigravity', { exact: true }).last().click()
    await seen(desktop, 'Claude Medium', { exact: true }).last().click()
    await desktop.keyboard.press('Escape')
    await desktop.getByText('Refreshing usage limits').waitFor({ state: 'hidden', timeout: 30_000 })
    await both('empty')
    await desktop.locator('[contenteditable=true], textarea').filter({ visible: true }).last().click()
    await desktop.evaluate(() => {
      document.activeElement.spellcheck = false
    })
    for (let letter = 1; letter <= MESSAGE.length; letter++) {
      await desktop.keyboard.type(MESSAGE[letter - 1])
      boxes.typing.push(await box(desktop.locator(':focus'), 500, 60))
      await shot(desktop, `typing-${String(letter).padStart(3, '0')}`, TYPING)
    }
    await spot('send', desktop.getByRole('button', { name: 'Send' }).last())
    await moment(desktop, 'desktop-typed')
    await desktop.keyboard.press('ControlOrMeta+a')
    await desktop.keyboard.press('Backspace')

    await world.send({ hold: true })
    await Promise.all([desktop, phone].map((page) => seen(page, PROJECT).first().click()))
    await both('sent')
    world.cue('project:start')
    await world.started()
    await both('started')
    await cards('started')
    const { before, ...area } = CARDS
    const around = { ...area, x: Math.round(boxes.desktop.started[0].x) - before }
    // The dots of the threads at work, one turn of their pulse.
    await desktop.evaluate(() => {
      globalThis.pulses = document.getAnimations().filter((each) => each.effect?.getTiming().iterations === Infinity)
    })
    for (let frame = 0; frame < PULSE_FRAMES; frame++) {
      await desktop.evaluate((part) => {
        for (const each of document.querySelectorAll('.status-glyph'))
          for (const animation of each.getAnimations()) {
            animation.pause()
            animation.currentTime = animation.effect.getTiming().duration * part
          }
      }, frame / PULSE_FRAMES)
      await shot(desktop, `pulse-${String(frame).padStart(3, '0')}`, around)
    }

    await world.skip(60)
    world.cue('receipts:finish')
    world.cue(`checks:${receipts.pull.number}`)
    await world.state(receipts.title, 'delivered')
    await world.pulls()
    await Promise.all(
      [desktop, phone].map((page) => seen(page, `Pull request #${receipts.pull.number} is open`).first().waitFor()),
    )
    await both('one-done')
    await cards('one-done')
    world.cue('pricing:ask')
    await world.state(pricing.title, 'asking')
    await Promise.all([desktop, phone].map((page) => seen(page, 'What should people get').first().waitFor()))
    // The phone's card offers its thread until the question itself has loaded, and grows when it has.
    await seen(phone, 'Answer', { exact: true }).last().waitFor()
    await both('asking')
    await cards('asking')
    boxes.notice = await box(seen(phone, 'Needs your input').last(), 300, 40)

    await phone.getByRole('button', { name: 'Move to activity' }).filter({ visible: true }).first().click()
    await delay(600)
    const answer = seen(phone, 'Answer', { exact: true }).last()
    await spot('answer', answer)
    await answer.click()
    const choice = seen(phone, 'Two months free').last()
    await choice.waitFor()
    await delay(600)
    await moment(phone, 'phone-question')
    for (const words of ['Two months free', '10% off', 'No discount']) boxes.options[words] = await option(words)
    await spot('choice', choice)
    await choice.click()
    await moment(phone, 'phone-chosen')
    const submit = seen(phone, 'Submit', { exact: true }).last()
    await spot('submit', submit)
    await submit.click()
    await world.state(pricing.title, 'running')
    await both('answered')
    await cards('answered')

    await world.skip(45)
    for (const thread of [pricing, reminders]) world.cue(`checks:${thread.pull.number}`)
    world.cue('reminders:finish')
    await world.state(reminders.title, 'delivered')
    await world.pulls()
    await both('two-done')
    await cards('two-done')
    world.cue('pricing:finish')
    await world.state(pricing.title, 'delivered')
    await world.pulls()
    const last = PROJECT_STEPS.report[0].say
    await Promise.all([desktop, phone].map((page) => seen(page, last).first().waitFor()))
    // The sidebar holds its working mark for a moment after a turn stops; the closing scene shows the work finished.
    await desktop.locator('.task-state').first().waitFor({ state: 'hidden' })
    await both('done')
    await cards('done')
    const film = { typing: { ...TYPING, count: MESSAGE.length }, cards: around, pulses: PULSE_FRAMES, places, boxes }
    writeFileSync(join(out, 'film.json'), JSON.stringify(film, null, 2))
  } catch (error) {
    console.error(world.log().slice(-1500))
    throw error
  } finally {
    await world.close()
  }
}
