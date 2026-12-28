import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('the details sheet shows one state chip, with no path-to-done stepper repeating it', () => {
  const source = readFileSync(new URL('../src/components/ThreadInfo.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /PROGRESS_STEPS|progressStep|ThreadJourney|Path to done/)
  assert.doesNotMatch(source, /status\.full/)
  assert.match(source, /<LifecycleChip chat=\{chat\} \/>/)
})

test('the details sheet says where reports go and offers Stop reporting back; the actions menu keeps only actions', () => {
  const info = readFileSync(new URL('../src/components/ThreadInfo.tsx', import.meta.url), 'utf8')
  const actions = readFileSync(new URL('../src/components/ChatActions.tsx', import.meta.url), 'utf8')
  assert.match(info, /'threads\.stopReporting'/)
  assert.match(info, /offersStopReporting\(chat, lifecycle\) \?/)
  assert.match(info, /say\('Reports to'\)/)
  assert.doesNotMatch(actions, /threads\.stopReporting/)
  // Rename lives in the actions menu only; Copy link sits beside the thread ID here too, which people come to copy.
  assert.doesNotMatch(info, /title=\{say\('Rename'\)\}/)
  assert.match(info, /title=\{say\('Copy link'\)\}\s+onPress=\{\(\) => void copyText\(threadChipSource\(/)
})

test('a chat’s details sheet reads as a chat and opens its Threads list; a thread’s lists what it started', () => {
  const info = readFileSync(new URL('../src/components/ThreadInfo.tsx', import.meta.url), 'utf8')
  assert.match(info, /conversation \? say\('Project details'\) : say\('Thread details'\)/)
  assert.match(info, /conversation \? say\('Project ID'\) : say\('Thread ID'\)/)
  assert.match(info, /conversation \? \(\s*<ChatThreadsRow chat=\{chat\} onOpen=\{then\(onThreads\)!\} \/>/)
  // The list reads the same shared rules the desktop's started threads do, from the live thread list, not a new call.
  const groups = readFileSync(new URL('../src/components/ThreadSummaryGroups.tsx', import.meta.url), 'utf8')
  assert.match(groups, /useLedThreads\(chat\)/)
  const counts = readFileSync(new URL('../src/components/StartedCounts.tsx', import.meta.url), 'utf8')
  assert.match(counts, /threadSummary\(\s*taskId,/)
  assert.match(groups, /say\('Done \(\{0\}\)', \{ 0: done\.length \}\)/)
  assert.match(groups, /trailing=\{<LifecycleChip chat=\{other\} \/>\}/)
})

test('a thread with held messages says why, and Resume there sends them', () => {
  const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
  assert.match(read('components/ThreadInfo.tsx'), /action === 'resume-queue'[\s\S]{0,200}'agent\.resumeQueue'/)
  assert.match(
    read('components/Composer.tsx'),
    /queueHeader\(\{ running: !!running, paused: !!queuePaused, stopped \}\)/,
  )
  assert.match(read('app/chat/[id]/index.tsx'), /queueStopped=\{chat\.queueStopped\}/)
  assert.match(read('components/ThreadActivity.tsx'), /stopped=\{chat\.queueStopped\}/)
  assert.match(read('runtime/transcript.ts'), /'Messages resumed by “\{0\}”\.'/)
})

test('a project’s details hold its folder and the repositories it used, and its menu leads there', () => {
  const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
  assert.match(read('components/ThreadInfo.tsx'), /place=\{\s*conversation \? \(\s*<ProjectPlaceGroups/)
  const place = read('components/ProjectPlace.tsx')
  assert.match(place, /say\('Project folder'\)/)
  assert.match(place, /browse\(chat\.taskId\)/)
  assert.match(place, /say\('Copy path'\)/)
  assert.match(place, /browse\(`project:\$\{project\.id\}`\)/)
  // From a list the project opens on its details; on its own screen the sheet opens over it.
  assert.match(read('components/ChatActions.tsx'), /params: \{ id: chat\.id, details: '1' \}/)
  const screen = read('app/chat/[id]/index.tsx')
  assert.match(screen, /onDetails: \(\) => setInfoOpen\(true\)/)
  assert.match(screen, /useState\(details\)/)
  // A folder that is gone, or on a drive not connected, is said above the message box of a project alone.
  assert.match(screen, /\{inChat \? <ProjectFolderNote chat=\{chat\} \/> : null\}/)
})

test('a project’s header names its host only with several, or while it is not reachable', () => {
  const screen = readFileSync(new URL('../src/app/chat/[id]/index.tsx', import.meta.url), 'utf8')
  assert.match(screen, /!inChat \|\| projectNamesHost\(shown\.computers\.length, hostOnline\)/)
})

test('a new project keeps its context behind the add menu until something is chosen', () => {
  const start = readFileSync(new URL('../src/app/new-chat.tsx', import.meta.url), 'utf8')
  assert.match(start, /onContext=\{host \? addContext : undefined\}/)
  assert.match(start, /\{works\.length \? \(\s*<TrayButton\s+icon=\{Layers\}/)
})
