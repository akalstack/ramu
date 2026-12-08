import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_THEME, type RamuTheme } from '@ramu/shared/theme'
import { STARTUP_COLORS_KEY, startupColorsOf } from '@ramu/shared/startupColors'

const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => void storage.set(key, value),
  removeItem: (key: string) => void storage.delete(key),
  key: (index: number) => [...storage.keys()][index] ?? null,
  get length() {
    return storage.size
  },
})
const themes = await import('../src/theme/themes')

const calm: RamuTheme = {
  ...DEFAULT_THEME,
  id: 'calm',
  name: 'Calm',
  dark: { ...DEFAULT_THEME.dark, colors: { ...DEFAULT_THEME.dark.colors, window: '#1a2b3c' } },
  light: { ...DEFAULT_THEME.light, colors: { ...DEFAULT_THEME.light.colors, window: '#fafaf0' } },
}
const root = () =>
  ({ dataset: {}, style: { setProperty: () => undefined, removeProperty: () => undefined } }) as unknown as HTMLElement

const boot = readFileSync(new URL('../public/boot.js', import.meta.url), 'utf8')
/** Runs public/boot.js as the first frame would, and returns what it painted. */
function firstFrame(state: Record<string, string>, { shell = true, systemDark = true } = {}) {
  const styles = new Map<string, string>()
  const documentElement = {
    dataset: {} as Record<string, string>,
    style: { setProperty: (k: string, v: string) => styles.set(k, v) },
  }
  runInNewContext(boot, {
    window: {
      ramu: shell ? { deviceState: state } : undefined,
      localStorage: { getItem: (key: string) => state[key] ?? null },
      matchMedia: () => ({ matches: systemDark }),
    },
    document: { documentElement },
  })
  return {
    appearance: documentElement.dataset.appearance,
    window: styles.get('--boot-window'),
    mark: styles.get('--boot-mark'),
  }
}

describe('startup colors', () => {
  beforeEach(() => storage.clear())

  it('saves the selected theme, not one only being tried, for the next start', () => {
    themes.keepTheme(calm)
    const stop = themes.installTheme(root())
    expect(JSON.parse(storage.get(STARTUP_COLORS_KEY)!)).toEqual(startupColorsOf(calm))
    themes.startTrial({ ...calm, id: 'trial' })
    expect(JSON.parse(storage.get(STARTUP_COLORS_KEY)!)).toEqual(startupColorsOf(calm))
    themes.endTrial()
    themes.selectTheme(null)
    expect(JSON.parse(storage.get(STARTUP_COLORS_KEY)!)).toEqual(startupColorsOf(DEFAULT_THEME))
    stop()
  })

  it('paints the first frame in the saved appearance and theme', () => {
    const colors = JSON.stringify(startupColorsOf(calm))
    expect(firstFrame({ [STARTUP_COLORS_KEY]: colors })).toEqual({
      appearance: 'dark',
      window: '#1a2b3c',
      mark: '#ededf0',
    })
    expect(firstFrame({ appearance: 'light', [STARTUP_COLORS_KEY]: colors }).window).toBe('#fafaf0')
    expect(firstFrame({ appearance: 'system', [STARTUP_COLORS_KEY]: colors }, { systemDark: false }).window).toBe(
      '#fafaf0',
    )
    // A plain browser has no desktop shell and reads its own storage.
    expect(firstFrame({ appearance: 'light' }, { shell: false })).toEqual({
      appearance: 'light',
      window: '#f3f3f5',
      mark: '#111118',
    })
  })

  it('falls back to Ramu Default when nothing usable is saved', () => {
    expect(firstFrame({})).toEqual({ appearance: 'dark', window: '#09090b', mark: '#ededf0' })
    expect(firstFrame({ [STARTUP_COLORS_KEY]: '{"dark":{"window":"url(x)"}}' }).window).toBe('#09090b')
  })
})
