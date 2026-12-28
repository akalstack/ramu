import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('the details sheet shows one state chip, with no path-to-done stepper repeating it', () => {
  const source = readFileSync(new URL('../src/components/ThreadInfo.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /PROGRESS_STEPS|progressStep|ThreadJourney|Path to done/)
  assert.doesNotMatch(source, /status\.full/)
  assert.match(source, /<LifecycleChip chat=\{chat\} lines=\{2\} \/>/)
})

test('the details sheet says where reports go and offers Stop reporting back; the actions menu keeps only actions', () => {
  const info = readFileSync(new URL('../src/components/ThreadInfo.tsx', import.meta.url), 'utf8')
  const actions = readFileSync(new URL('../src/components/ChatActions.tsx', import.meta.url), 'utf8')
  assert.match(info, /'threads\.stopReporting'/)
  assert.match(info, /!viewOnly && offersStopReporting\(chat, lifecycle\)/)
  assert.match(info, /say\('Reports to'\)/)
  assert.doesNotMatch(actions, /threads\.stopReporting/)
  // Rename lives in the actions menu only; Copy link sits beside the ID behind ⋯, which people come to copy.
  const more = readFileSync(new URL('../src/components/DetailsActions.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(info, /title=\{say\('Rename'\)\}/)
  assert.match(more, /title=\{say\('Copy link'\)\}\s+onPress=\{\(\) => void copyText\(threadChipSource\(/)
})

test('a chat’s details sheet reads as a chat and opens its Threads list; a thread’s lists what it started', () => {
  const info = readFileSync(new URL('../src/components/ThreadInfo.tsx', import.meta.url), 'utf8')
  assert.match(info, /: say\(detailsName\(conversation\)\)\}/)
  const more = readFileSync(new URL('../src/components/DetailsActions.tsx', import.meta.url), 'utf8')
  assert.match(more, /isConversation\(chat\) \? say\('Copy project ID'\) : say\('Copy thread ID'\)/)
  // View all opens the list for either, and Back from it comes to the open sheet again.
  // The rows follow the shared rules the desktop's summary does, from the live thread list, not a new call.
  const groups = readFileSync(new URL('../src/components/ThreadSummaryGroups.tsx', import.meta.url), 'utf8')
  assert.match(groups, /useLedThreads\(chat\)/)
  const counts = readFileSync(new URL('../src/components/StartedCounts.tsx', import.meta.url), 'utf8')
  assert.match(counts, /threadsOf\(\s*taskId,/)
  assert.match(
    groups,
    /summaryThreads\(sections, rowGoal\)\s+\.filter\(\(other\) => !asking\.has\(other\)\)\s+\.slice\(0, SUMMARY_THREADS\)/,
  )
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

test('a project’s details hold its folder and its Context, and its menu leads there', () => {
  const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
  assert.match(read('components/ThreadInfo.tsx'), /place=\{\s*conversation \? \(\s*<ProjectPlaceGroups/)
  const place = read('components/ProjectPlace.tsx')
  assert.match(place, /say\('Project folder'\)/)
  assert.match(place, /browse\(chat\.taskId\)/)
  assert.match(read('components/DetailsActions.tsx'), /say\('Copy path'\)/)
  assert.match(place, /browse\(contextEntryCtx\(entry\)\)/)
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
  const line = readFileSync(new URL('../src/components/ThreadSubtitle.tsx', import.meta.url), 'utf8')
  assert.match(line, /!inChat \|\| projectNamesHost\(shown\.hosts, hostOnline\)/)
})

test('a new project keeps its context behind the add menu until something is chosen', () => {
  const start = readFileSync(new URL('../src/app/new-chat.tsx', import.meta.url), 'utf8')
  assert.match(start, /onContext=\{host \? addContext : undefined\}/)
  assert.match(start, /\{works\.length \? \(\s*<TrayButton\s+icon=\{Layers\}/)
})

test('the details open every sub-agent on a page, the checkpoint, and pull requests inside Ramu', () => {
  const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
  const groups = read('components/ThreadSummaryGroups.tsx')
  assert.match(groups, /agents: <AgentsGroup chat=\{chat\} onAll=\{onAgents\} \/>/)
  assert.match(groups, /checkpoint: onCheckpoint \? \(/)
  assert.match(read('app/chat/[id]/work.tsx'), /kind === 'agents' \? \(\s*<AgentList/)
  for (const source of [groups, read('components/ThreadInfo.tsx')]) {
    assert.match(source, /openPullRequestLink\(/)
    assert.doesNotMatch(source, /Linking/)
  }
})
