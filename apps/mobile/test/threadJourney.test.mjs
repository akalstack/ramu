import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'

// Shared modules import their siblings without an extension, as the app's bundler resolves them; Node needs `.ts`.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith('.') && !/\.\w+$/.test(specifier) && context.parentURL?.includes('/packages/shared/')
      ? next(`${specifier}.ts`, context)
      : next(specifier, context),
})
const { chatJourney } = await import('../src/runtime/threadJourney.ts')

const chat = (more = {}) => ({
  status: 'idle',
  executionState: 'finished',
  branch: 'ramu/fix',
  goal: null,
  items: [],
  ...more,
})
const main = { finishLine: 'main', options: { autoShip: false } }
const states = (journey) => journey?.steps.map((step) => `${step.id}:${step.state}`)

test('a thread in the Deliver line shows its place on the path to main, with the batch read from its transcript', () => {
  const journey = chatJourney(
    chat({
      delivery: { position: 1, state: 'landing', step: 'checking' },
      items: [
        {
          kind: 'delivery',
          id: 'd',
          entries: [
            { step: 'merging', with: ['a', 'b'], at: 1 },
            { step: 'checking', command: 'pnpm test', at: 2 },
          ],
        },
      ],
    }),
    main,
  )
  assert.equal(journey.route, 'main')
  assert.deepEqual(states(journey), ['work:done', 'verify:skipped', 'deliver:current', 'land:todo'])
  assert.deepEqual(journey.steps[2].note, { label: 'Running {0}', values: { 0: 'pnpm test' } })
  assert.deepEqual(journey.steps[2].detail, { label: 'Landing with {0} other threads', values: { 0: 2 } })
})

test('a finished thread waits at Deliver, saying the person presses it when the project does not deliver by itself', () => {
  const journey = chatJourney(chat({ lifecycle: { state: 'verified', verified: { checks: ['pnpm test'] } } }), main)
  assert.equal(journey.steps[2].state, 'current')
  assert.equal(journey.steps[2].note.label, 'Waits for you to press Deliver')
  assert.equal(journey.rule.label, 'Nothing leaves this thread until you press Deliver.')
})

test('without the project’s finish line the path keeps the lifecycle’s own steps, and a thread with no work has none', () => {
  const running = chatJourney(chat({ status: 'running' }), null)
  assert.equal(running.route, 'any')
  assert.deepEqual(states(running), ['work:current', 'verify:todo', 'deliver:todo'])
  assert.equal(chatJourney(chat({ status: 'running', branch: undefined }), null), null)
})

test('the details sheet shows one state chip and the path, never the old progress breadcrumb or a loose goal line', () => {
  const source = readFileSync(new URL('../src/components/ThreadInfo.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /PROGRESS_STEPS|progressStep/)
  assert.doesNotMatch(source, /status\.full/)
  assert.match(source, /<LifecycleChip chat=\{chat\} \/>/)
  assert.match(source, /<ThreadJourneySteps/)
})

test('the details sheet says where reports go and offers Stop reporting back; the actions menu keeps only actions', () => {
  const info = readFileSync(new URL('../src/components/ThreadInfo.tsx', import.meta.url), 'utf8')
  const actions = readFileSync(new URL('../src/components/ChatActions.tsx', import.meta.url), 'utf8')
  assert.match(info, /'threads\.stopReporting'/)
  assert.match(info, /say\('Reports to'\)/)
  assert.doesNotMatch(actions, /threads\.stopReporting/)
  // Rename and Copy thread live in the actions menu only, so the two sheets never offer the same thing.
  assert.doesNotMatch(info, /title=\{say\('Rename'\)\}|title=\{say\('Copy thread'\)\}/)
})
