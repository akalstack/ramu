// Loaded into the measured app before its own code, so that hiding its window slows it down as it does for a person: takes
// back what Playwright and the app's own test mode set to keep a hidden window at work. The window stays see-through and
// never takes the focus, so a run stays out of the way of whoever uses the computer.
const { app } = require('electron')
for (const name of [
  'disable-background-timer-throttling',
  'disable-backgrounding-occluded-windows',
  'disable-renderer-backgrounding',
])
  app.commandLine.removeSwitch(name)
delete process.env.RAMU_E2E_HEADLESS
app.focus = () => {}
app.on('browser-window-created', (_event, window) => {
  window.setOpacity(0)
  window.setIgnoreMouseEvents(true)
  window.show = () => window.showInactive()
  window.focus = () => {}
})
