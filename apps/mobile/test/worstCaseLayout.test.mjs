import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { appModule, sharedModule } from './tsModule.mjs'

const require = createRequire(import.meta.url)

// Worst-case values a real person produces: long host, project and branch names, translated copy, emoji and
// non-Latin text, one-letter names and counts far past a badge's width.
const WORST = {
  host: 'Aleksandras-MacBook-Pro-M3-Max-Studio-Werkstatt.local',
  project: 'northwind-industries-holdings-platform-infrastructure',
  branch: 'feat/aleksandra-wisniewska-kowalczyk/q3-launch-board-deck-final-revised-v12',
  label: 'customer-feedback-from-enterprise-onboarding',
  emojiLabel: '👩🏽‍💻 needs-review',
  cjk: '王秀英的发布分支',
  indonesian: 'Terminal latar belakang yang sedang berjalan',
  conflict: 'Benachrichtigungseinstellungen und Datenschutz für alle Arbeitsbereiche überarbeiten',
}

const palette = new Proxy({}, { get: (_target, key) => String(key) })
const theme = {
  font: { micro: 11, caption: 12, control: 13, body: 15, heading: 17, title: 20 },
  radius: { chip: 8, s: 8, row: 10, m: 12, card: 12, full: 999 },
  space: { xs: 4, s: 8, m: 12, l: 16, xl: 24 },
  control: { height: { sm: 32, default: 40, lg: 44 }, label: { sm: 13 }, icon: { sm: 14 }, gap: { sm: 4 } },
  slopFor: (height) => Math.max(0, Math.ceil((44 - height) / 2)),
  ROW_FONT_LIMIT: 1.3,
  TEXT_SCALE: { default: 1 },
  useTheme: () => ({ c: palette, scheme: 'light', textSize: 'default' }),
}
const say = (text, values = {}) => text.replace(/\{(\d)\}/g, (_, key) => String(values[key]))
const countBadges = appModule('../../../packages/shared/src/countBadges')
const trayChip = appModule('../../../packages/shared/src/chat/trayChip')

/** Loads one component file with its React Native parts drawn as plain named elements. */
function load(file, extra = {}) {
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const named = new Proxy({}, { get: (_target, key) => (key === '__esModule' ? false : String(key)) })
  const mocks = {
    'react-native': {
      View: 'View',
      Pressable: 'Pressable',
      Text: 'Text',
      Platform: { OS: 'ios', select: (options) => options.ios ?? options.default },
      StyleSheet: { create: (styles) => styles, flatten: (style) => style, hairlineWidth: 0.5 },
    },
    react: require('react'),
    'react/jsx-runtime': require('react/jsx-runtime'),
    '../theme': theme,
    '../i18n': { useSay: () => say, ago: () => '2h', useT: () => ({}) },
    '@ramu/shared/countBadges': countBadges,
    '@ramu/shared/chat/trayChip': trayChip,
    './ui': new Proxy(
      { iconRowDivider: () => ({}) },
      { get: (ui, key) => (key === '__esModule' ? false : (ui[key] ?? String(key))) },
    ),
    ...extra,
  }
  runInNewContext(code, {
    exports: module.exports,
    require: (id) => mocks[id] ?? named,
  })
  return module.exports
}

const nodes = (node) =>
  !node || typeof node !== 'object'
    ? []
    : Array.isArray(node)
      ? node.flatMap(nodes)
      : [node, ...nodes(node.props?.children)]
/** Renders nested function components too, so their own output can be searched. */
const deep = (node) => nodes(node).flatMap((n) => (typeof n.type === 'function' ? [n, ...deep(n.type(n.props))] : [n]))
/** A text, drawn by name in a stubbed file or as the `T` defined in ui.tsx itself. */
const isT = (node) => node.type === 'T' || node.type?.name === 'T'
const style = (node, pressed = false) => {
  const value = typeof node.props.style === 'function' ? node.props.style({ pressed }) : node.props.style
  return Object.assign({}, ...[value].flat(Infinity).filter(Boolean))
}
const text = (node) =>
  typeof node === 'string' || typeof node === 'number'
    ? String(node)
    : Array.isArray(node)
      ? node.map(text).join('')
      : node?.props
        ? text(node.props.children)
        : ''

test('a chip naming a long host stays inside the screen and keeps its count and chevron', () => {
  const { Chip } = load('components/ui.tsx')
  for (const label of [`On ${WORST.host}`, WORST.cjk, WORST.emojiLabel, 'J']) {
    const chip = Chip({ label, count: 1284, chevron: true, onPress() {} })
    const outer = style(chip)
    assert.equal(outer.maxWidth, '100%', `${label}: the chip never runs past its row`)
    assert.equal(outer.flexShrink, 1)
    const [name, count] = nodes(chip).filter((node) => isT(node))
    assert.equal(name.props.children, label)
    assert.equal(name.props.numberOfLines, 1)
    assert.equal(style(name).flexShrink, 1, `${label}: the name gives way, not the count`)
    assert.equal(count.props.children, '99+')
    assert.equal(style(count).flexShrink, 0)
    assert.ok(nodes(chip).some((node) => node.type === 'ChevronDown'))
  }
})

test('a chip with an amber needs-you badge shows the badge alone, never a second count', () => {
  const { Chip } = load('components/ui.tsx')
  const chip = Chip({ label: 'Review', count: 12, badge: 3, onPress() {} })
  const words = nodes(chip).filter((node) => isT(node))
  assert.equal(words.map((node) => node.props.children).join('|'), 'Review')
  assert.ok(nodes(chip).some((node) => node.type?.name === 'CountBadge' && node.props.count === 3))
})

test('a group or section heading with a long project name wraps beside its count instead of overflowing', () => {
  const { GroupLabel, SectionLabel } = load('components/ui.tsx')
  const [name, count] = nodes(GroupLabel({ children: WORST.project, count: 1284 })).filter((node) => isT(node))
  assert.equal(style(name).flexShrink, 1)
  assert.equal(count.props.children, '99+')
  assert.equal(style(count).flexShrink, 0)
  assert.equal(String(style(count).fontVariant), 'tabular-nums')
  const [section] = nodes(SectionLabel({ children: WORST.project, right: 'Syncing…' })).filter((node) => isT(node))
  assert.equal(style(section).flexShrink, 1)
})

test('a tray pill with a long translated name keeps its count whole, and needs-you shows only the badge', () => {
  const { ActivityPill } = load('components/ActivityPill.tsx', { './StatusGlyph': { StatusGlyph: 'StatusGlyph' } })
  const words = (props) => nodes(ActivityPill({ icon: 'Terminal', onPress() {}, ...props })).filter((n) => isT(n))
  const [name, count] = words({ label: WORST.indonesian, count: 1284 })
  assert.equal(name.props.children, WORST.indonesian, 'the name alone is what shortens')
  assert.equal(name.props.numberOfLines, 1)
  assert.equal(count.props.children, '· 99+')
  assert.equal(style(count).flexShrink, 0)
  assert.equal(String(style(count).fontVariant), 'tabular-nums')
  assert.equal(words({ label: 'Servers', count: 1 })[1].props.children, '· 1')
  // The amber badge replaces the count, and live work shows its dot alone.
  const needs = nodes(ActivityPill({ icon: 'Terminal', label: 'Questions', count: 4, state: 'needs-you' }))
  assert.equal(needs.filter((n) => isT(n)).length, 1)
  assert.ok(needs.some((n) => n.type === 'StatusGlyph' && n.props.status === 'needs-you'))
  assert.equal(words({ label: 'Servers', count: 4, state: 'live' }).length, 1)
})

test('a pull request headline keeps long branches and labels on the screen', async () => {
  const pullRequests = await import('../../../packages/shared/src/pullRequests.ts')
  const chats = [
    {
      computerId: 'mac',
      taskId: 'task',
    },
  ]
  const { Pill } = load('components/ui.tsx')
  const { PullRequestHeadline } = load('components/PullRequestOverview.tsx', {
    './ui': new Proxy(
      { Pill, iconRowDivider: () => ({}) },
      { get: (ui, key) => (key === '__esModule' ? false : (ui[key] ?? String(key))) },
    ),
    '@ramu/shared/pullRequests': pullRequests,
    '@ramu/shared/pullRequestState': sharedModule('pullRequestState'),
    '../runtime/store': { useStoreValue: (select) => select({ chats }) },
    '../runtime/pullRequestList': { diffCount: (n) => n.toLocaleString('en-US') },
  })
  const tree = deep(
    PullRequestHeadline({
      row: {
        stage: 'review-required',
        pr: {
          number: 98765,
          title: WORST.conflict,
          state: 'open',
          draft: false,
          baseBranch: 'main',
          headBranch: WORST.branch,
          author: 'J',
          fork: false,
          checks: 'success',
          mergeable: 'clean',
          openThreads: 0,
          requestedReviewers: [],
          additions: 1234567,
          deletions: 0,
          updatedAt: 0,
          labels: [WORST.label, WORST.emojiLabel, 'a'],
        },
      },
      service: 'github',
      computerId: 'mac',
    }),
  )
  const words = tree.filter((node) => isT(node))
  const branch = words.find((node) => node.props.children === WORST.branch)
  assert.equal(branch.props.numberOfLines, 1)
  assert.equal(branch.props.ellipsizeMode, 'middle', 'branches that share a long start keep the end that differs')
  for (const label of [WORST.label, WORST.emojiLabel, 'a']) {
    const chip = tree.find((node) => node.type === 'View' && text(node) === label)
    assert.equal(style(chip).maxWidth, '100%', `${label} stays on its line`)
    assert.equal(nodes(chip).find(isT).props.numberOfLines, 1)
  }
  assert.match(words.map(text).join(' '), /\+1,234,567/)
})
