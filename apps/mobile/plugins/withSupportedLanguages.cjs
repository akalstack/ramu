const { mkdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { withAndroidManifest, withDangerousMod, withInfoPlist } = require('expo/config-plugins')

// The languages the app has copy for. Declaring them is what makes iOS and Android list Ramu under their per-app
// language settings; without it the phone offers no language choice for the app at all.
const LANGUAGES = ['en', 'id']

module.exports = (config) => {
  config = withInfoPlist(config, (config) => {
    config.modResults.CFBundleLocalizations = LANGUAGES
    return config
  })
  config = withAndroidManifest(config, (config) => {
    const app = config.modResults.manifest.application?.[0]
    if (app) app.$['android:localeConfig'] = '@xml/locales_config'
    return config
  })
  return withDangerousMod(config, [
    'android',
    (config) => {
      const dir = join(config.modRequest.platformProjectRoot, 'app/src/main/res/xml')
      mkdirSync(dir, { recursive: true })
      writeFileSync(
        join(dir, 'locales_config.xml'),
        `<?xml version="1.0" encoding="utf-8"?>\n<locale-config xmlns:android="http://schemas.android.com/apk/res/android">\n${LANGUAGES.map((l) => `  <locale android:name="${l}"/>`).join('\n')}\n</locale-config>\n`,
      )
      return config
    },
  ])
}
