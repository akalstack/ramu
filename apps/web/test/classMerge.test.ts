import { readFileSync } from 'node:fs'
import { cn } from 'cn'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

/** Every name the theme adds, by Tailwind namespace: `--text-badge` is `text` → `badge`. */
function themeNames() {
  const names = new Map<string, string[]>()
  for (const file of ['../src/ui.css', '../src/styles.css'])
    for (const [, block] of read(file).matchAll(/@theme[^{]*\{([^}]*)\}/g))
      for (const [, namespace, name] of block!.matchAll(/^\s*--([a-z]+)-([a-z0-9-]+):/gm))
        if (!name!.includes('--')) names.set(namespace!, [...(names.get(namespace!) ?? []), name!])
  return names
}

const names = themeNames()

describe('the class merge knows the theme', () => {
  it.each(names.get('text')!)('takes text-%s for a size, not a colour', (size) => {
    // Failing for a size you just added to ui.css? Add its name to THEME_TEXT_SIZES in src/lib/cn.ts.
    const text = `text-${size}`
    expect(cn(text, 'text-need')).toBe(`${text} text-need`)
    expect(cn('text-need', text)).toBe(`text-need ${text}`)
    expect(cn(text, 'text-(--accent)')).toBe(`${text} text-(--accent)`)
    // Two sizes still leave one, whichever kind they are, and the caller's comes last.
    for (const other of ['text-sm', 'text-[length:11px]']) {
      expect(cn(other, text)).toBe(text)
      expect(cn(text, other)).toBe(other)
    }
  })

  it('leaves one theme size, one colour, and each state apart', () => {
    expect(cn('text-badge text-need', 'text-caption')).toBe('text-need text-caption')
    expect(cn('text-badge text-need', 'text-bad')).toBe('text-badge text-bad')
    expect(cn('text-badge hover:text-need', 'hover:text-caption')).toBe('text-badge hover:text-need hover:text-caption')
  })

  it('keeps a line height, which the theme sizes do not set', () => {
    expect(cn('leading-none', 'text-badge')).toBe('leading-none text-badge')
    expect(cn('leading-none', 'text-badge/5')).toBe('text-badge/5')
  })

  it('merges the theme’s other names as Tailwind reads them', () => {
    for (const color of names.get('color')!) {
      expect(cn('bg-fill', `bg-${color}`)).toBe(`bg-${color}`)
      expect(cn('text-badge', `text-${color}`)).toBe(`text-badge text-${color}`)
    }
    for (const radius of names.get('radius')!) expect(cn('rounded-full', `rounded-${radius}`)).toBe(`rounded-${radius}`)
    for (const font of names.get('font')!)
      expect(cn('font-[serif] font-medium', `font-${font}`)).toContain('font-medium')
    for (const name of names.get('animate')!) expect(cn('animate-none', `animate-${name}`)).toBe(`animate-${name}`)
    // A new namespace, such as --shadow-* or --spacing-*, needs its own check above, and maybe its names in src/lib/cn.ts.
    expect([...names.keys()].sort()).toEqual(['animate', 'color', 'font', 'radius', 'text'])
  })

  it('is what the desktop app builds with', () => {
    expect(read('../../desktop/electron.vite.config.ts')).toMatch(/find: \/\^cn\$\/, replacement: .*src\/lib\/cn\.ts/)
  })
})
