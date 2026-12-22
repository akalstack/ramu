import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const screen = readFileSync(new URL('../src/app/chat/[id]/index.tsx', import.meta.url), 'utf8')
const header = readFileSync(new URL('../src/components/Screen.tsx', import.meta.url), 'utf8')

test('the thread screen uses the solid opaque left-aligned header with no transparent overlay or TopFade', () => {
  assert.match(screen, /<Header\s+align="left"\s+back\s+solid\s+title=\{chat\.title\}/)
  assert.doesNotMatch(screen, /floating=/)
  assert.doesNotMatch(screen, /underlap=/)
  assert.doesNotMatch(screen, /<TopFade\b/)
  assert.match(screen, /contentContainerStyle=\{\{ padding: space\.l \}\}/)
  assert.match(screen, /<ChatFindBar[\s\S]*?top=\{space\.s\}/)
})

test('the thread header uses a solid page background, smaller left-aligned title, and right-aligned actions on every platform', () => {
  // iOS compact left-aligned bar: opaque page surface, smaller 2-line left-aligned title, trailing actions on right.
  const iosLeft = header.slice(
    header.indexOf("if (!inPane && Platform.OS === 'ios' && align !== 'center'"),
    header.indexOf("if (!inPane && Platform.OS === 'android')"),
  )
  assert.match(iosLeft, /headerTransparent: false/)
  assert.match(iosLeft, /backgroundColor: headerSurface/)
  assert.match(iosLeft, /size=\{font\.control\}/)
  assert.match(iosLeft, /numberOfLines=\{titleLines\}/)
  assert.match(iosLeft, /placement="right"/)

  // Android bar: opaque page surface, left-aligned smaller title with subtitle, actions on headerRight.
  const androidBar = header.slice(
    header.indexOf("if (!inPane && Platform.OS === 'android')"),
    header.indexOf("if (!inPane && Platform.OS === 'ios') {"),
  )
  assert.match(androidBar, /headerTransparent: false/)
  assert.match(androidBar, /headerTitleAlign: 'left'/)
  assert.match(androidBar, /size=\{font\.control\}/)
  assert.match(androidBar, /headerRight:/)

  // Web / detail-pane bar: opaque page surface, safe-area top padding, smaller title with subtitle, actions on right.
  const webBar = header.slice(header.indexOf('const leading ='))
  assert.match(webBar, /paddingTop: insets\.top \+ space\.s/)
  assert.match(webBar, /backgroundColor: headerSurface/)
  assert.match(webBar, /size=\{subtitle \? font\.control : font\.heading\}/)
  assert.match(webBar, /<ButtonGroup>\{right\}<\/ButtonGroup>/)
})

test('PageKeyboardLegendList renders LegendList with a numeric end inset on web', () => {
  const list = header.slice(
    header.indexOf('export function PageKeyboardLegendList'),
    header.indexOf('type HeaderButtonProps'),
  )
  assert.match(list, /if \(Platform\.OS === 'web'\)/)
  assert.match(list, /<LegendList/)
  assert.match(list, /contentInsetEndAdjustment: endSpace/)
})
