import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const screen = readFileSync(new URL('../src/app/chat/[id]/index.tsx', import.meta.url), 'utf8')
const header = readFileSync(new URL('../src/components/Screen.tsx', import.meta.url), 'utf8')

test('the thread screen insets everything at its top by what the see-through bar covers', () => {
  assert.match(screen, /<Header\s+align="left"\s+back\s+underlap=\{bar\.clear\}\s+title=\{chat\.title\}/)
  assert.match(screen, /glass: liquidGlass/)
  assert.doesNotMatch(screen, /floating=|<TopFade\b/)
  // The first message, the scroll indicator, the pull spinner, Find and every jump start below the bar.
  assert.match(screen, /paddingTop: space\.l \+ bar\.inset/)
  assert.match(screen, /scrollIndicatorInsets=\{\{ top: bar\.inset, bottom: 0 \}\}/)
  assert.match(screen, /progressViewOffset=\{bar\.inset\}/)
  assert.match(screen, /<ChatFindBar[\s\S]*?top=\{bar\.inset \+ space\.s\}/)
  assert.match(screen, /viewOffset: bar\.inset \+ space\.s/)
  assert.match(screen, /viewPosition: 0, viewOffset: bar\.inset \}/)
  assert.match(screen, /top: listTop \+ bar\.inset, height: listHeight - bar\.inset/)
  // The end of the transcript still clears the message box.
  assert.match(screen, /contentInsetEndAdjustment=\{endInset\}/)
})

test('the thread header uses smaller left-aligned title, and right-aligned actions on every platform', () => {
  // iOS compact left-aligned bar: see-through on request, smaller 2-line left-aligned title, trailing actions on right.
  const iosLeft = header.slice(
    header.indexOf("if (!inPane && Platform.OS === 'ios' && align !== 'center'"),
    header.indexOf("if (!inPane && Platform.OS === 'android')"),
  )
  assert.match(iosLeft, /headerTransparent: underlap/)
  assert.match(iosLeft, /underlap \? 'transparent' : headerSurface/)
  assert.match(iosLeft, /size=\{font\.control\}/)
  assert.match(iosLeft, /alignItems: 'flex-start'/)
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
