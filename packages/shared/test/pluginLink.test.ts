import { describe, expect, it } from 'vitest'
import { parsePluginLink, pluginLink } from '../src/pluginLink'

describe('parsePluginLink', () => {
  it('reads the plugin a link names', () => {
    expect(parsePluginLink('ramu://plugin/vercel')).toBe('vercel')
    expect(parsePluginLink('RAMU://plugin/fly-cli/#top')).toBe('fly-cli')
    expect(parsePluginLink(pluginLink('grafana-data'))).toBe('grafana-data')
  })

  it('reads the older install link', () => {
    expect(
      parsePluginLink('ramu://plugin/install?source=sentry&index=https%3A%2F%2Fgithub.com%2Fakalstack%2Framu-plugins'),
    ).toBe('sentry')
  })

  it('rejects other links and names no plugin can have', () => {
    expect(parsePluginLink('ramu://new?prompt=a')).toBeNull()
    expect(parsePluginLink('ramu://plugins/vercel')).toBeNull()
    expect(parsePluginLink('ramu://plugin/')).toBeNull()
    expect(parsePluginLink('ramu://plugin/Vercel%20App')).toBeNull()
    expect(parsePluginLink('ramu://plugin/install')).toBeNull()
    expect(parsePluginLink('ramu://plugin/%E0%A4%A')).toBeNull()
    expect(parsePluginLink(`ramu://plugin/${'a'.repeat(2000)}`)).toBeNull()
  })
})
