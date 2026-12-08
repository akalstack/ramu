/* global window, document */
// Runs before the first paint (a classic script in <head>, allowed by the app's script-src 'self'): paints the window
// color and mark of the saved theme and appearance, so the start never flashes a different background. The page saves
// these colors (packages/shared/src/startupColors.ts); the desktop shell hands them over before any script runs.
;(function () {
  var DEFAULTS = {
    dark: { window: '#09090b', mark: '#ededf0' },
    light: { window: '#f3f3f5', mark: '#111118' },
  }
  var HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i
  function read(key) {
    try {
      var shared = window.ramu && window.ramu.deviceState
      if (shared && typeof shared === 'object') return shared[key] == null ? null : String(shared[key])
      return window.localStorage.getItem(key)
    } catch (error) {
      return null
    }
  }
  var choice = read('appearance')
  var systemDark = true
  try {
    systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  } catch (error) {
    // Without a media query the original dark look stays.
  }
  var appearance = choice === 'light' ? 'light' : choice === 'system' && !systemDark ? 'light' : 'dark'
  var saved
  try {
    saved = JSON.parse(read('ramu.startup-colors') || 'null')
  } catch (error) {
    saved = null
  }
  var entry = saved && typeof saved === 'object' ? saved[appearance] : null
  function color(key) {
    var value = entry && entry[key]
    return typeof value === 'string' && HEX.test(value) ? value : DEFAULTS[appearance][key]
  }
  var root = document.documentElement
  root.dataset.appearance = appearance
  root.style.setProperty('--boot-window', color('window'))
  root.style.setProperty('--boot-mark', color('mark'))
})()
