import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

const app = new URL('../src/app/', import.meta.url)
const has = (path) => existsSync(new URL(path, app))
const source = (path) => readFileSync(new URL(path, app), 'utf8')

test('the top level is five bottom tabs: Work first, then Needs you, Pull requests, Issues and More', () => {
  const layout = source('(tabs)/_layout.tsx')
  const triggers = [...layout.matchAll(/Trigger\s+name="([^"]+)"/g)].map((m) => m[1])
  // iPhone folds a sixth tab into a system list, so Search stays out of the bar.
  assert.deepEqual(triggers, ['work', 'needs-you', 'pulls', 'issues', 'more'])
  // The chats and threads keep their /work route, so released links still open them, under the name Work: the tab
  // holds both, so it is not called Threads.
  assert.ok(!layout.includes("say('Threads')"))
  assert.match(layout, /<NativeTabs\.Trigger\.Label>\{say\('Work'\)\}/)
  // What waits on the person among the pull requests is counted on their own tab.
  assert.match(layout, /<NativeTabs\.Trigger\s+name="pulls"[^>]*pullsWaiting/)
  for (const name of triggers) {
    assert.ok(has(`(tabs)/${name}/_layout.tsx`), `${name} layout`)
    assert.ok(has(`(tabs)/${name}/index.tsx`), `${name} screen`)
  }
})

test('Ramu’s chat and topics have no tab, screen or tab mark of their own', () => {
  for (const gone of ['(tabs)/(ramu)', 'topic-draft.tsx']) assert.ok(!has(gone), gone)
  assert.ok(!existsSync(new URL('../assets/tabs', import.meta.url)), 'no Chat tab mark')
  assert.ok(!source('(tabs)/_layout.tsx').includes("say('Project')"))
})

test('the places 2.0 folds away and Ramu have no tabs or routes of their own', () => {
  for (const gone of ['(threads)', 'artifacts', 'compose']) assert.ok(!has(`(tabs)/${gone}`), gone)
  assert.ok(!has('routines/index.tsx'), 'routines are More → Routines')
  assert.ok(!has('computers.tsx'), 'hosts are Settings → Hosts and phones')
})

test('More holds Routines, Artifacts, Usage and limits, Resources, Customize and Settings, which open over the tabs; older links still land', () => {
  for (const page of ['index', 'routines', 'docs']) assert.ok(has(`(tabs)/more/${page}.tsx`), page)
  assert.ok(has('usage.tsx'), 'usage screen is on the root stack')
  assert.ok(has('resources.tsx'), 'resources screen is on the root stack')
  assert.ok(has('customize.tsx'), 'Customize (connectors, MCP servers, skills) is on the root stack, not in Settings')
  assert.ok(!has('(tabs)/settings'), 'Settings is no longer a tab')
  assert.ok(has('settings/index.tsx'), 'the settings menu is on the root stack')
  assert.match(source('(tabs)/more/settings.tsx'), /<Redirect href="\/settings" \/>/)
  assert.match(source('(tabs)/more/pulls.tsx'), /<Redirect href=\{\{ pathname: '\/pulls', params \}\} \/>/)
  const more = source('(tabs)/more/index.tsx')
  assert.match(more, /MORE_SETTINGS\.pathname/)
  assert.doesNotMatch(more, /Pull requests/)
  // The Threads header keeps only New thread (and Search off iOS); Settings is no longer its gear.
  assert.doesNotMatch(source('../components/WorkThreads.tsx'), /router\.push\('\/settings'\)/)
})

test('the web build draws the same tabs at the bottom, not the floating pill that clipped Settings', () => {
  const layout = source('(tabs)/_layout.tsx')
  assert.match(layout, /from 'expo-router\/js-tabs'/)
  assert.match(layout, /Platform\.OS === 'web'[\s\S]*?<WebTabs/)
  const screens = [...layout.matchAll(/JsTabs\.Screen\s+name="([^"]+)"/g)].map((m) => m[1])
  assert.deepEqual(screens, ['work', 'needs-you', 'pulls', 'issues', 'more'])
})

test('threads open on the root stack, full screen above the tab bar', () => {
  const names = [...source('_layout.tsx').matchAll(/Stack\.Screen\s+name="([^"]+)"/g)].map((m) => m[1])
  assert.ok(names.includes('chat/[id]/index'))
})

test('the root stack names only routes that exist', () => {
  const names = [...source('_layout.tsx').matchAll(/Stack\.Screen name="([^"]+)"/g)].map((m) => m[1])
  assert.ok(names.includes('(tabs)'))
  for (const name of names) {
    const found = has(`${name}.tsx`) || has(`${name}/index.tsx`) || has(`${name}/_layout.tsx`)
    assert.ok(found, `${name} has a route file`)
  }
})

test('"/" and an old topic link go to the threads, where the app opens', () => {
  assert.match(source('index.tsx'), /<Redirect href="\/work" \/>/)
  assert.match(source('topic/[key].tsx'), /<Redirect href="\/work" \/>/)
})

test('the routine, pull request and settings section screens are where their links point', () => {
  assert.ok(has('routine-edit.tsx'))
  assert.ok(has('routines/[id].tsx'))
  assert.ok(has('pull-request.tsx'))
  assert.ok(has('settings/[section].tsx'))
  assert.ok(has('search.tsx'))
})

test('New thread is an action on the Threads tab, not a tab', () => {
  assert.ok(has('new.tsx'))
  assert.ok(!source('(tabs)/_layout.tsx').includes('prominent'))
})

test('ramu://artifact links open the artifact screen', () => {
  assert.ok(has('artifact/[computer]/[id].tsx'))
  assert.ok(!has('page/[computer]/[id].tsx'))
})
