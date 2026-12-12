// `ramu://plugin/<name>` opens Customize → Browse on one plugin from Ramu's index: its details when it is installed,
// else its permission screen. getramu.dev/plugins links here. Anyone can write such a link, so it only opens the
// screen: nothing installs until the person reviews the plugin and presses Install.
import { PLUGIN_NAME } from './plugins'

/** The link that opens one plugin in Ramu. */
export const pluginLink = (name: string) => `ramu://plugin/${encodeURIComponent(name)}`

/**
 * The plugin a `ramu://plugin/<name>` link names, or null for any other text or a name no plugin can have. The older
 * `ramu://plugin/install?source=<name>` form, which getramu.dev used to link, opens the same screen.
 */
export function parsePluginLink(link: string): string | null {
  if (link.length > 1024) return null
  const match = /^ramu:\/\/plugin\/([^/?#]+)\/?(\?[^#]*)?(?:#.*)?$/i.exec(link.trim())
  if (!match) return null
  let name = match[1]!
  if (name.toLowerCase() === 'install') name = new URLSearchParams(match[2] ?? '').get('source') ?? ''
  try {
    name = decodeURIComponent(name)
  } catch {
    return null
  }
  return PLUGIN_NAME.test(name) ? name : null
}
