import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { sharedModule } from './tsModule.mjs'

const require = createRequire(import.meta.url)
const shared = sharedModule('shownWrites.ts')
const names = new Proxy({}, { get: (_, key) => String(key) })

/** The comments list with its hooks run once and its children left as plain elements to inspect. */
function renderComments(comments, invoke, props = {}) {
  const code = ts.transpileModule(
    readFileSync(new URL('../src/components/PullRequestComments.tsx', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } },
  ).outputText
  const module = { exports: {} }
  const shownWrites = shared.shownWriteStore()
  const store = { invoke, drafts: {}, setDraft() {} }
  const mocks = {
    react: {
      useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
      useCallback: (callback) => callback,
      useEffect() {},
    },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'react-native': names,
    '../icons': names,
    '@ramu/shared/pullRequestSupport': { supportsPullRequest: () => true, PULL_REQUEST_REACTIONS: {} },
    '@ramu/shared/pullRequestWriteText': { REACTION_EMOJI: {} },
    '../theme': { font: names, radius: names, space: names, useTheme: () => ({ c: names }) },
    '../i18n': { useSay: () => (text) => text },
    '../runtime/store': { useStore: () => store, useLatestStore: () => () => store },
    '../runtime/shownWrites': { shownWrites, useShownWrites: () => shownWrites.all() },
    '@ramu/shared/shownWrites': shared,
    '../runtime/pullRequestCopy': { pullRequestCopy: { read: () => comments, keep() {} } },
  }
  runInNewContext(code, { exports: module.exports, require: (id) => mocks[id] ?? names })
  const tree = module.exports.PullRequestComments({
    computerId: 'host',
    viewer: 'me',
    taskId: 'project:p',
    repoId: 'r',
    url: 'https://github.com/o/r/pull/7',
    service: 'github',
    canWrite: true,
    open: true,
    revision: 0,
    ...props,
  })
  const found = []
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (!node || typeof node !== 'object') return
    if (node.type === 'ThreadReply') found.push(node)
    walk(node.props?.children)
  }
  walk(tree)
  return found
}

const comment = (id, more = {}) => ({
  id,
  author: 'mona',
  bot: false,
  trusted: true,
  body: 'Can we cache this?',
  createdAt: 1,
  own: false,
  ...more,
})

test('a comment on the pull request itself is answered through the thread the host names for it', async () => {
  const calls = []
  const invoke = async (...args) => {
    calls.push(args)
    return args[1] === 'forge.pullRequestConversation' ? [] : 'posted'
  }
  const [reply] = renderComments([comment('IC_1', { threadId: 'comment:IC_1' })], invoke)
  assert.equal(reply.props.label, 'Reply to this comment')
  assert.equal(reply.props.resolvable, false)
  assert.equal(await reply.props.onReply('Done.'), true)
  // Built inside the component's own context, so compared as plain data.
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0])), [
    'host',
    'forge.pullRequestWrite',
    'project:p',
    'r',
    'https://github.com/o/r/pull/7',
    { kind: 'reply', threadId: 'comment:IC_1', body: 'Done.' },
  ])
})

test('no reply is offered where the host cannot answer a comment, nor on a closed or view-only pull request', () => {
  const invoke = async () => []
  assert.equal(renderComments([comment('IC_1')], invoke).length, 0)
  const threaded = [comment('IC_1', { threadId: 'comment:IC_1' })]
  assert.equal(renderComments(threaded, invoke, { open: false }).length, 0)
  assert.equal(renderComments(threaded, invoke, { canWrite: false }).length, 0)
})
