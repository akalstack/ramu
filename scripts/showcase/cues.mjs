// How the capture script tells the service, a separate process, that the story may go on: one word per line in a file.
import { appendFileSync, readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

export const cues = () => readFileSync(process.env.SHOWCASE_CUES, 'utf8').split('\n').filter(Boolean)
export const give = (file, cue) => appendFileSync(file, `${cue}\n`)
export async function until(cue) {
  while (!cues().includes(cue)) await delay(40)
}
