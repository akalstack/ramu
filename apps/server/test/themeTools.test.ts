import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_THEME } from '@ramu/shared/theme'
import { ToolRegistry } from '../src/agent/toolRegistry'
import { registerThemeTools } from '../src/themeTools'

const extra = { signal: new AbortController().signal } as Parameters<ToolRegistry['invoke']>[2]

const HELD = '11111111-2222-3333-4444-555555555555'
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1])
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>'

function setup() {
  const proposed = vi.fn()
  const registry = new ToolRegistry(new McpServer({ name: 'test', version: '1' }), true)
  // A held attachment id resolves to its bytes; anything else is not a picture this thread may use.
  registerThemeTools(registry.server, proposed, async (ref) => {
    if (ref !== HELD) throw new Error(`${ref} is outside this thread's folder.`)
    return { bytes: PNG, name: 'wall.png', attachment: HELD }
  })
  return { proposed, registry }
}
const input = (text?: string) => ({
  name: 'Calm',
  light: { overlay: 'black', colors: DEFAULT_THEME.light.colors },
  dark: { overlay: 'white', colors: { ...DEFAULT_THEME.dark.colors, ...(text ? { text } : {}) } },
})

describe('propose_theme', () => {
  it('is found by a theme search and records a valid draft as a card without applying anything', async () => {
    const { proposed, registry } = setup()
    expect(registry.search('theme colors', 10).some((tool) => tool.name === 'propose_theme')).toBe(true)
    const result = await registry.invoke('propose_theme', input(), extra)
    expect(result.isError).not.toBe(true)
    expect(proposed).toHaveBeenCalledTimes(1)
    expect(proposed.mock.calls[0]![0].id).toMatch(/^ai-/)
  })

  it('returns readability failures for repair and records nothing', async () => {
    const { proposed, registry } = setup()
    const result = await registry.invoke('propose_theme', input('#25252a'), extra)
    expect(result.isError).toBe(true)
    expect(JSON.stringify(result.content)).toContain('dark.text')
    expect(proposed).not.toHaveBeenCalled()
  })

  it('records backgrounds, style and icons with where each picture comes from', async () => {
    const { proposed, registry } = setup()
    const result = await registry.invoke(
      'propose_theme',
      {
        ...input(),
        backgrounds: { desktop: { picture: HELD, blur: 8 }, phone: { seeThrough: true } },
        style: { iconShape: 'soft', logoTint: 'accent' },
        icons: { Plus: { svg: SVG }, Search: { picture: HELD, mode: 'color' } },
      },
      extra,
    )
    expect(result.isError).not.toBe(true)
    const [theme, assets] = proposed.mock.calls[0]!
    const picture = theme.backgrounds.desktop.image
    expect(theme.backgrounds.desktop).toMatchObject({ source: 'image', blur: 8 })
    // A phone cannot show what is behind a window, so that wish is dropped rather than drawn wrong.
    expect(theme.backgrounds.phone).toBeUndefined()
    expect(theme.style).toEqual({ iconShape: 'soft', logoTint: 'accent' })
    expect(theme.icons.Search).toEqual({ image: picture, mode: 'color' })
    expect(assets[picture]).toEqual({ attachment: HELD })
    expect(assets[theme.icons.Plus.image].data).toMatch(/^data:image\/svg\+xml;base64,/)
  })

  it('reports pictures it may not use and unknown icon names, and records nothing', async () => {
    const { proposed, registry } = setup()
    const result = await registry.invoke(
      'propose_theme',
      { ...input(), backgrounds: { desktop: { picture: '/etc/hosts' } }, icons: { Spaceship: { svg: SVG } } },
      extra,
    )
    expect(result.isError).toBe(true)
    expect(JSON.stringify(result.content)).toContain('backgrounds.desktop')
    expect(JSON.stringify(result.content)).toContain('icons.Spaceship')
    expect(proposed).not.toHaveBeenCalled()
  })
})
