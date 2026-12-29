import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  linkChoices,
  linkMenuRequest,
  openLinkMenu,
  openWebLink,
  closeLinkMenu,
  tapPullRequest,
} from '../src/runtime/linkMenu.ts'

const PULL = 'https://github.com/akalstack/ramu/pull/49'
const places = { openPullRequest: () => {}, openInRamuBrowser: () => {} }
const keys = (url, offered = places) => linkChoices(url, offered).map((choice) => choice.key)

test('a long press offers Ramu or the browser, by what the link is and what this place can show', () => {
  assert.deepEqual(keys(PULL), ['pull-request', 'browser', 'copy'])
  assert.deepEqual(keys('https://example.com/a'), ['ramu-browser', 'browser', 'copy'])
  assert.deepEqual(keys('https://example.com/a', {}), ['browser', 'copy'])
  assert.deepEqual(keys('javascript:alert(1)'), [])
})

test('a tap opens only web addresses, a pull request in Ramu', () => {
  const opened = []
  const open = (url) =>
    openWebLink(url, { openPullRequest: (link) => opened.push(['ramu', link]) }, (link) =>
      opened.push(['browser', link]),
    )
  for (const url of [PULL, 'https://example.com', 'file:///etc/passwd', 'intent://x', 'ramu-pair:abc']) open(url)
  assert.deepEqual(opened, [
    ['ramu', PULL],
    ['browser', 'https://example.com'],
  ])
})

test('the menu opens for a web link alone, and closes', () => {
  openLinkMenu('ramu-file:secret')
  assert.equal(linkMenuRequest(), null)
  openLinkMenu(PULL)
  assert.equal(linkMenuRequest().url, PULL)
  closeLinkMenu()
  assert.equal(linkMenuRequest(), null)
})

test('a tapped pull request follows the phone’s setting, Ramu unless the service was chosen', () => {
  const opened = []
  const tap = (chosen) =>
    tapPullRequest(
      chosen,
      PULL,
      () => opened.push('ramu'),
      () => opened.push('browser'),
    )
  for (const chosen of [undefined, 'app', 'service', 'nonsense']) tap(chosen)
  assert.deepEqual(opened, ['ramu', 'ramu', 'browser', 'ramu'])
  // The long press offers Ramu whatever a tap does.
  assert.equal(linkChoices(PULL, places)[0].key, 'pull-request')
})

test('an issue link opens in Ramu where the place can show one, and the menu offers both', () => {
  const issue = 'https://github.com/akalstack/ramu/issues/12'
  const opened = []
  const open = (url, offered) => openWebLink(url, offered, (link) => opened.push(['browser', link]))
  open(issue, { openIssue: (link) => opened.push(['ramu', link]) })
  open(issue, {})
  assert.deepEqual(opened, [
    ['ramu', issue],
    ['browser', issue],
  ])
  assert.deepEqual(keys(issue, { ...places, openIssue() {} }), ['issue', 'browser', 'copy'])
})
