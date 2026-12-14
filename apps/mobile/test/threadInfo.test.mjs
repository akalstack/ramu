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
const { chatHasChanges, chatLifecycle } = await import('../src/runtime/threadLifecycle.ts')

const chat = (more = {}) => ({
  status: 'idle',
  executionState: 'finished',
  branch: 'ramu/fix',
  goal: null,
  items: [],
  ...more,
})

test('a thread in the Deliver line reads as waiting on delivery, and its own branch counts as work to deliver', () => {
  const lifecycle = chatLifecycle(chat({ delivery: { position: 2, state: 'queued' } }))
  assert.equal(lifecycle.waiting?.on, 'delivery')
  assert.equal(chatHasChanges(chat()), true)
  assert.equal(chatHasChanges(chat({ branch: undefined })), false)
  assert.equal(chatHasChanges(chat({ branch: undefined, pullRequest: { number: 4 } })), true)
})

test('the details sheet shows one state chip and the line to deliver, with no path-to-done stepper repeating it', () => {
  const source = readFileSync(new URL('../src/components/ThreadInfo.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /PROGRESS_STEPS|progressStep|ThreadJourney|Path to done/)
  assert.doesNotMatch(source, /status\.full/)
  assert.match(source, /<LifecycleChip chat=\{chat\} \/>/)
  assert.match(source, /say\('Line to deliver'\)/)
})

test('the details sheet says where reports go and offers Stop reporting back; the actions menu keeps only actions', () => {
  const info = readFileSync(new URL('../src/components/ThreadInfo.tsx', import.meta.url), 'utf8')
  const actions = readFileSync(new URL('../src/components/ChatActions.tsx', import.meta.url), 'utf8')
  assert.match(info, /'threads\.stopReporting'/)
  assert.match(info, /say\('Reports to'\)/)
  assert.doesNotMatch(actions, /threads\.stopReporting/)
  // Rename and Copy link live in the actions menu only, so the two sheets never offer the same thing.
  assert.doesNotMatch(info, /title=\{say\('Rename'\)\}|title=\{say\('Copy link'\)\}/)
})

test('a chat’s details sheet reads as a chat and lists the threads it started, done ones folded', () => {
  const info = readFileSync(new URL('../src/components/ThreadInfo.tsx', import.meta.url), 'utf8')
  assert.match(info, /conversation \? say\('Chat details'\) : say\('Thread details'\)/)
  assert.match(info, /conversation \? say\('Chat ID'\) : say\('Thread ID'\)/)
  // The list reads the same shared rules the desktop's started threads do, from the live thread list, not a new call.
  assert.match(info, /useStartedThreads\(chat\)/)
  const counts = readFileSync(new URL('../src/components/StartedCounts.tsx', import.meta.url), 'utf8')
  assert.match(counts, /startedThreads\(\s*chat\.taskId,\s*store\.chats/)
  assert.match(info, /say\('Done \(\{0\}\)', \{ 0: done\.length \}\)/)
  assert.match(info, /trailing=\{<LifecycleChip chat=\{other\} \/>\}/)
})
