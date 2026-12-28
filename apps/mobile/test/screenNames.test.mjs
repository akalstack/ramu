import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { appModule, sharedModule } from './tsModule.mjs'

const { SCREEN_KINDS, backHistory, keepScreenTitle, openingOver, previousScreenName, screenName, screenTitles } =
  appModule('runtime/screenNames')
const { translate } = sharedModule('i18n')
const require = createRequire(import.meta.url)

const store = {
  chats: [
    { id: 'pc:1', title: 'Fix login', computerId: 'pc', projectId: 'web' },
    { id: 'pc:2', title: 'Fix login', computerId: 'pc', projectId: 'api' },
    { id: 'pc:9', title: 'Ramu', computerId: 'pc', projectId: 'web' },
  ],
  computers: [
    { id: 'pc', name: 'Studio' },
    { id: 'air', name: 'Air' },
  ],
  projects: [
    { id: 'web', name: 'website' },
    { id: 'api', name: 'backend' },
  ],
}
const words = (language = 'en') => ({
  t:
    language === 'id'
      ? { needsYouTab: 'Untukmu', pair: 'Pasangkan host' }
      : { needsYouTab: 'Needs you', pair: 'Pair a host' },
  say: (text) => translate(language, text),
  store,
})
/** The tabs with one of them showing, as the navigators hold them, and the page on top in that tab. */
const tabs = (tab, page = 'index') => ({
  key: 'tabs',
  name: '(tabs)',
  state: {
    index: 1,
    routes: [
      { key: 'other', name: 'issues' },
      { key: tab, name: tab, state: { index: 0, routes: [{ key: `${tab}-${page}`, name: page }] } },
    ],
  },
})
const on = (key, name, params) => ({ key, name, params })
const stack = (...routes) => ({ index: routes.length - 1, routes })
const listed = (state, titles = {}, language) =>
  backHistory(state, words(language), new Map(Object.entries(titles))).map((entry) => entry.label)
const top = on('top', 'usage')

/** Every screen the app has, off the disk, as its navigators name it. */
const files = readdirSync(new URL('../src/app/', import.meta.url), { recursive: true })
  .map((file) => String(file).replaceAll('\\', '/'))
  .filter((file) => file.endsWith('.tsx') && !file.endsWith('_layout.tsx'))
  .map((file) => file.replace(/(\.web)?\.tsx$/, ''))

test('every screen of the app has a name before its header says anything, in both languages', () => {
  assert.ok(files.length > 40)
  const catalog = words().t
  for (const file of new Set(files)) {
    const [, tab, page = 'index'] = file.match(/^\(tabs\)\/([^/]+)\/(.+)$/) ?? []
    const path = file.replace(/(^|\/)index$/, '') || 'index'
    assert.ok(SCREEN_KINDS[path], `${file} needs a name in SCREEN_KINDS`)
    const kind = SCREEN_KINDS[path]
    if (kind.startsWith('t:')) assert.ok(catalog[kind.slice(2)], kind)
    for (const language of ['en', 'id']) {
      const [name] = listed(stack(tab ? tabs(tab, page) : on('screen', file), top), {}, language)
      assert.ok(name.trim(), file)
      assert.notEqual(name, file)
      assert.doesNotMatch(name, /[[\]]|^t:/)
    }
  }
  // A name for a screen that is gone would hide that its replacement has none.
  const paths = new Set(files.map((file) => file.replace(/(^|\/)index$/, '') || 'index'))
  for (const path of Object.keys(SCREEN_KINDS)) assert.ok(path === '(tabs)' || paths.has(path), path)
  assert.deepEqual(listed(stack(on('new', 'not-listed-yet'), top)), ['Ramu'])
})

test('every stack of the app is the shared one, so none can leave its menu without names', () => {
  const layouts = readdirSync(new URL('../src/app/', import.meta.url), { recursive: true })
    .map(String)
    .filter((file) => file.endsWith('_layout.tsx'))
  assert.equal(layouts.length, 7)
  for (const file of layouts)
    assert.doesNotMatch(readFileSync(new URL(`../src/app/${file}`, import.meta.url), 'utf8'), /<Stack[\s>]/, file)
})

test('the tabs are named by the tab showing, also after switching and whatever its page is doing', () => {
  assert.deepEqual(listed(stack(tabs('work'), top)), ['Work'])
  assert.deepEqual(listed(stack(tabs('needs-you'), top)), ['Needs you'])
  assert.deepEqual(listed(stack(tabs('needs-you'), top), {}, 'id'), ['Untukmu'])
  // Picking threads puts a count in the tab's bar.
  assert.deepEqual(listed(stack(tabs('work'), top), { 'work-index': '3 selected' }), ['Work'])
  // A page opened inside More is what Back returns to.
  assert.deepEqual(listed(stack(tabs('more', 'routines'), top)), ['Routines'])
  // Before the tabs have drawn, the one the app opens on.
  assert.deepEqual(listed(stack(on('tabs', '(tabs)'), top)), ['Work'])
})

test('a loading screen has its kind of name, then its title once it is known', () => {
  const state = stack(tabs('work'), on('chat', 'chat/[id]/index', { id: 'air:7' }), top)
  assert.deepEqual(listed(state), ['Thread', 'Work'])
  assert.deepEqual(listed(state, { chat: 'Dark mode' }), ['Dark mode', 'Work'])
  // The phone already knows this one's title from its list.
  assert.deepEqual(listed(stack(on('chat', 'chat/[id]/index', { id: 'pc:1' }), top)), ['Fix login'])
  // A notice in the bar (loading, deleted) is no title.
  keepScreenTitle('gone', 'Dark mode')
  assert.equal(screenTitles.get('gone'), 'Dark mode')
  keepScreenTitle('gone', ' ')
  assert.equal(screenTitles.has('gone'), false)
})

test('screens that read the same are told apart, and long names end in …', () => {
  const thread = (key, name, params) => on(key, `chat/[id]/${name}`, params)
  assert.deepEqual(
    listed(
      stack(
        thread('a', 'threads', { id: 'pc:9' }),
        thread('b', 'index', { id: 'pc:1' }),
        thread('c', 'changes', { id: 'pc:1' }),
        thread('d', 'index', { id: 'pc:2' }),
        thread('e', 'file', { id: 'pc:1', path: 'src/index.ts' }),
        thread('f', 'file', { id: 'pc:2', path: 'src/index.ts' }),
        on('g', 'explorer', { computer: 'pc' }),
        on('h', 'explorer', { computer: 'air' }),
        top,
      ),
      { a: 'Threads', c: 'Changes', e: 'index.ts', f: 'index.ts', g: 'Explorer', h: 'Explorer' },
    ).reverse(),
    [
      'Threads · Ramu',
      'Fix login',
      'Changes · Fix login',
      'Fix login · backend',
      'index.ts',
      'index.ts · Fix login',
      'Explorer',
      'Explorer · Air',
    ],
  )
  const [long] = listed(stack(on('chat', 'chat/[id]/index', { id: 'x' }), top), {
    chat: 'A thread title that goes on '.repeat(4),
  })
  assert.ok(long.startsWith('A thread title') && long.endsWith('…') && long.length <= 40)
})

test('the menu lists nearest first with how far back each is, as iOS names the same screens', () => {
  const state = stack(
    tabs('work'),
    on('chat', 'chat/[id]/index', { id: 'pc:1' }),
    on('scm', 'chat/[id]/scm', { id: 'pc:1' }),
    top,
  )
  assert.deepEqual(backHistory(state, words(), new Map()), [
    { label: 'Source Control · Fix login', count: 1 },
    { label: 'Fix login', count: 2 },
    { label: 'Work', count: 3 },
  ])
  assert.equal(previousScreenName(state, 'top', words(), new Map()), 'Source Control · Fix login')
  assert.equal(previousScreenName(state, 'chat', words(), new Map()), 'Work')
  assert.equal(previousScreenName(state, 'tabs', words(), new Map()), undefined)
  assert.equal(screenName(state, 'tabs', words(), new Map()), 'Work')
  assert.deepEqual(backHistory(stack(top), words(), new Map()), [])
})

/** The router the app's stacks use, over a plain one that adds what is pushed. */
function router() {
  const module = { exports: {} }
  const source = readFileSync(new URL('../src/components/AppStack.tsx', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  })
  new Function('exports', 'require', outputText)(module.exports, (id) =>
    id.startsWith('../runtime/') && id !== '../runtime/store'
      ? appModule(id.slice(3))
      : id === 'react/jsx-runtime'
        ? require(id)
        : {},
  )
  const original = {
    getStateForAction: (state, action) => ({
      state: {
        ...state,
        index: state.index + 1,
        routes: [...state.routes, { key: `new-${state.routes.length}`, ...action.payload }],
      },
      affectedRouteKey: `new-${state.routes.length}`,
    }),
  }
  const { getStateForAction } = module.exports.oneCopyOnTop(original)
  return (state, name, params) => getStateForAction(state, { type: 'PUSH', payload: { name, params } }, {}).state
}

test('opening the screen already showing adds no second copy of it', () => {
  const push = router()
  const changes = stack(tabs('work'), on('c', 'chat/[id]/changes', { id: 'pc:1' }))
  assert.equal(push(changes, 'chat/[id]/changes', { id: 'pc:1' }), changes)
  assert.equal(push(changes, 'chat/[id]/changes', { id: 'pc:1', path: undefined }), changes)
  assert.equal(push(changes, 'chat/[id]/changes', { id: 'pc:2' }).routes.length, 3)
  const file = stack(on('f', 'file', { path: 'a.ts', line: '4' }))
  assert.equal(push(file, 'file', { path: 'a.ts', line: '9' }).routes.length, 2)
  assert.equal(openingOver(undefined, { name: 'usage' }), 'open')
})

test('a thread opened over itself stays, or comes up again in its place for what it was opened on', () => {
  const push = router()
  const thread = stack(tabs('work'), on('t', 'chat/[id]/index', { id: 'pc:1', from: 'needs-you' }))
  assert.equal(push(thread, 'chat/[id]/index', { id: 'pc:1' }), thread)
  const details = push(thread, 'chat/[id]/index', { id: 'pc:1', details: '1' })
  assert.deepEqual(
    details.routes.map((route) => route.key),
    ['tabs', 'new-2'],
  )
  assert.equal(details.index, 1)
  assert.equal(push(thread, 'chat/[id]/index', { id: 'pc:2' }).routes.length, 3)
})
