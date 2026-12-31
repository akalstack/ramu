// Holds the made-up shop for the iPhone app in a simulator, whose own tab bar, glass and fonts the store pictures show:
//
//   node scripts/showcase/device.mjs <simulator's id> <phone|tablet> [folder]
//
// The simulator is running with the app installed. This prints the link that pairs it, then reads one command a line:
//
//   next          moves the story on: started, asking, done
//   shot <name>   takes the picture that store.mjs knows by that name, such as `shot project`
//   end           closes everything
//
// A simulator Ramu opened for an agent is in a folder of its own: name that folder in SIMULATOR_SET.
//
// Going from screen to screen in the app is up to whoever drives it. docs/contributing/pictures.md says what to take when.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { ARTIFACT_THREAD, THREADS } from './story.mjs'
import { openWorld } from './world.mjs'

const [device, kind, folder = 'output/showcase'] = process.argv.slice(2)
if (!device || !['phone', 'tablet'].includes(kind))
  throw new Error('Usage: node scripts/showcase/device.mjs <simulator’s id> <phone|tablet> [folder]')
const out = resolve(folder)
mkdirSync(out, { recursive: true })

/** The app runs where it is morning now, since its clock can't be set. `Etc/GMT-3` is three hours ahead of UTC. */
const ahead = ((9 - new Date().getUTCHours() + 36) % 24) - 12
const zone = ahead === 0 ? 'UTC' : `Etc/GMT${ahead > 0 ? '-' : '+'}${Math.abs(ahead)}`
const set = process.env.SIMULATOR_SET ? ['--set', process.env.SIMULATOR_SET] : []
const simctl = (...args) => execFileSync('xcrun', ['simctl', ...set, ...args], { stdio: 'pipe' })

const { reminders, receipts, pricing } = THREADS
const world = await openWorld({ now: true })
const STORY = {
  async started() {
    await world.send()
    await world.started()
  },
  async asking() {
    await world.skip(60)
    for (const cue of ['receipts:finish', `checks:${receipts.pull.number}`, 'pricing:ask']) world.cue(cue)
    await Promise.all([world.state(receipts.title, 'delivered'), world.state(pricing.title, 'asking')])
    await world.pulls()
    await world.thread(ARTIFACT_THREAD.title, ARTIFACT_THREAD.message)
  },
  /** After the question is answered in the app. */
  async done() {
    await world.skip(45)
    for (const { number } of [reminders.pull, pricing.pull]) world.cue(`checks:${number}`)
    for (const cue of ['reminders:finish', 'pricing:finish']) world.cue(cue)
    await Promise.all([reminders, pricing].map((thread) => world.state(thread.title, 'delivered')))
    await world.pulls()
  },
}
const moments = Object.entries(STORY)
try {
  await world.serve()
  simctl('keychain', device, 'add-root-cert', join(world.base, 'cert'))
  simctl('spawn', device, 'defaults', 'write', '-g', 'AppleLocale', 'en_US')
  simctl('spawn', device, 'launchctl', 'setenv', 'TZ', zone)
  simctl('ui', device, 'appearance', 'dark')
  simctl('status_bar', device, 'override', '--time', '9:41', '--batteryState', 'discharging', '--batteryLevel', '100')
  simctl('status_bar', device, 'override', '--wifiBars', '3', '--cellularBars', '4', '--operatorName', '')
  console.log(`Start the app afresh, then open ${world.pairOffer().links[0]} in it and pair.`)
  console.log(`Then: next (${moments.map(([name]) => name).join(', ')}), shot <name>, end`)
  for await (const line of createInterface({ input: process.stdin })) {
    const [command, name] = line.trim().split(/\s+/)
    if (command === 'end') break
    if (command === 'next' && moments.length) {
      const [moment, play] = moments.shift()
      await play()
      console.log(`The story is at: ${moment}`)
    } else if (command === 'shot' && /^[a-z-]+$/.test(name ?? '')) {
      simctl('io', device, 'screenshot', '--type=png', '--mask=ignored', join(out, `${kind}-${name}-dark.png`))
      console.log(`${kind}-${name}-dark.png`)
    } else if (command) console.log(`Not a command here: ${line}`)
  }
} catch (error) {
  console.error(world.log().slice(-2000))
  throw error
} finally {
  await world.close()
  process.stdin.destroy()
}
