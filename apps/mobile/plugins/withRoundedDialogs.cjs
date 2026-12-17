'use strict'

// Android's alerts (Alert.alert: every confirm in the app) are AppCompat dialogs, whose stock corner is nearly square.
// This gives them the sheets' corner (`radius.sheet` in src/theme/scale.ts; a test holds the two together) on the raised
// surface, light and dark. iOS alerts are the system's and already round.
const { AndroidConfig, withAndroidStyles, withDangerousMod } = require('expo/config-plugins')
const { mkdir, writeFile } = require('node:fs/promises')
const { join } = require('node:path')

const RADIUS = 28
const STYLE = 'RamuAlertDialog'
const xml = (body) => `<?xml version="1.0" encoding="utf-8"?>\n${body}\n`
const color = (value) => xml(`<resources>\n  <color name="ramu_dialog_surface">${value}</color>\n</resources>`)

const FILES = {
  // The same 16dp inset around the panel as AppCompat's own dialog background.
  'drawable/ramu_dialog_background.xml': xml(
    `<inset xmlns:android="http://schemas.android.com/apk/res/android" android:inset="16dp">
  <shape android:shape="rectangle">
    <corners android:radius="${RADIUS}dp" />
    <solid android:color="@color/ramu_dialog_surface" />
  </shape>
</inset>`,
  ),
  'values/ramu_dialog.xml': xml(
    `<resources>
  <color name="ramu_dialog_surface">#ffffff</color>
  <style name="${STYLE}" parent="ThemeOverlay.AppCompat.Dialog.Alert">
    <item name="android:windowBackground">@drawable/ramu_dialog_background</item>
  </style>
</resources>`,
  ),
  'values-night/ramu_dialog.xml': color('#18181b'),
}

const withDialogFiles = (config) =>
  withDangerousMod(config, [
    'android',
    async (cfg) => {
      const res = join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res')
      for (const [name, source] of Object.entries(FILES)) {
        await mkdir(join(res, name, '..'), { recursive: true })
        await writeFile(join(res, name), source)
      }
      return cfg
    },
  ])

const withDialogTheme = (config) =>
  withAndroidStyles(config, (cfg) => {
    cfg.modResults = AndroidConfig.Styles.assignStylesValue(cfg.modResults, {
      add: true,
      parent: AndroidConfig.Styles.getAppThemeGroup(),
      name: 'alertDialogTheme',
      value: `@style/${STYLE}`,
    })
    return cfg
  })

module.exports = (config) => withDialogTheme(withDialogFiles(config))
