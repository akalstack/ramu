// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { Button } from '../src/components/desktop-button'
import { SettingsFieldContext } from '../src/settings/settingsField'

afterEach(cleanup)
const openRule = () => readFileSync(join(import.meta.dirname, '../src/ui.css'), 'utf8')

it('keeps settings actions disabled when their enclosing field is unavailable', () => {
  const html = renderToStaticMarkup(
    createElement(
      SettingsFieldContext.Provider,
      { value: { path: 'example', disabled: true, mark: vi.fn() } },
      createElement(Button, { variant: 'link', disabled: false }, 'Use this value for all'),
    ),
  )
  expect(html).toContain('disabled=""')
  expect(html).toContain('Use this value for all')
})

it('preserves drag handle accessibility attributes and an explicit disabled state', () => {
  const html = renderToStaticMarkup(
    createElement(Button, {
      variant: 'ghost',
      size: 'icon-xs',
      'aria-label': 'Drag step 2 to reorder',
      'aria-describedby': 'drag-instructions',
      disabled: true,
    }),
  )
  expect(html).toContain('aria-label="Drag step 2 to reorder"')
  expect(html).toContain('aria-describedby="drag-instructions"')
  expect(html).toContain('disabled=""')
})

it('keeps the theme’s font size alongside a text color instead of merging it away', () => {
  const html = renderToStaticMarkup(createElement(Button, { className: 'text-caption text-muted-foreground' }, 'Copy'))
  expect(html).toContain('text-caption')
  expect(html).toContain('text-muted-foreground')
  expect(html).not.toMatch(/\btext-(?:sm|body)\b/)
  const inherited = renderToStaticMarkup(createElement(Button, { className: 'text-muted-foreground' }, 'Save'))
  expect(inherited).toContain('text-control')
})

const ghostClasses = (className?: string) =>
  renderToStaticMarkup(createElement(Button, { variant: 'ghost', className }, 'Clear'))
    .match(/class="([^"]*)"/)![1]!
    .split(' ')

it('fills every ghost button on hover, in dark mode too', () => {
  for (const className of [undefined, 'hover:bg-hover text-muted-foreground']) {
    const list = ghostClasses(className)
    expect(list).toContain('hover:bg-fill-hover')
    expect(list).toContain('dark:hover:bg-fill-hover')
    expect(list).not.toContain('dark:hover:bg-muted/50')
    expect(list).not.toContain('hover:bg-hover')
  }
})

it('draws an outline button as a secondary one: the quiet fill, no hairline, keeping the focus ring', () => {
  const classes = (variant: 'outline' | 'secondary') =>
    renderToStaticMarkup(createElement(Button, { variant, size: 'sm' }, 'Clear diagnostics')).match(
      /class="([^"]*)"/,
    )![1]!
  const list = classes('outline').split(' ')
  expect(list).toContain('bg-fill')
  expect(list).toContain('hover:bg-fill-hover')
  expect(list).toContain('focus-visible:ring-3')
  expect(list).not.toContain('shadow-[inset_0_0_0_1px_var(--line-2)]')
  expect(classes('outline')).toBe(classes('secondary'))
})

it('leaves a button that opts out of the hover fill alone', () => {
  const list = ghostClasses('hover:bg-transparent')
  expect(list).toContain('dark:hover:bg-transparent')
  expect(list).not.toContain('hover:bg-fill-hover')
})

it('fills a button while its menu is open, and never a fold for being open', () => {
  for (const variant of ['ghost', 'secondary'] as const) {
    const list = renderToStaticMarkup(createElement(Button, { variant, 'aria-expanded': true }, 'Details'))
      .match(/class="([^"]*)"/)![1]!
      .split(' ')
    expect(list).toContain('popup-open:bg-fill-hover')
    expect(list.filter((name) => name.includes('aria-expanded:'))).toEqual([])
  }
})

it('reads the open fill only from a button that opens something over the page', () => {
  const css = openRule()
  expect(css).toContain("&[aria-haspopup][aria-expanded='true']")
  document.body.innerHTML = '<button aria-expanded="true"></button><button aria-haspopup="menu" aria-expanded="true">'
  const [fold, menu] = [...document.querySelectorAll('button')]
  const selector = css.match(/popup-open \(&(.*)\);/)![1]!
  expect(fold!.matches(selector)).toBe(false)
  expect(menu!.matches(selector)).toBe(true)
})

it('lets go of the focus a mouse click left on a fold, and keeps it for the keyboard and for a menu', () => {
  const { getByText } = render(
    createElement(
      'div',
      null,
      createElement(Button, { 'aria-expanded': false }, 'Fold'),
      createElement(Button, { 'aria-expanded': false, 'aria-haspopup': 'menu' }, 'Menu'),
    ),
  )
  const click = (name: string, detail: number) => {
    getByText(name).focus()
    fireEvent.click(getByText(name), { detail })
    return document.activeElement === getByText(name)
  }
  expect(click('Fold', 1)).toBe(false)
  expect(click('Fold', 0)).toBe(true)
  expect(click('Menu', 1)).toBe(true)
})

it('stays in place when pressed, like the menu buttons beside it', () => {
  for (const variant of ['secondary', 'ghost', 'link'] as const) {
    const list = renderToStaticMarkup(createElement(Button, { variant }, 'Changes'))
      .match(/class="([^"]*)"/)![1]!
      .split(' ')
    expect(list).toContain('active:not-aria-[haspopup]:translate-y-0')
    expect(list).not.toContain('active:not-aria-[haspopup]:translate-y-px')
  }
})

it('keeps a vertically centred overlay button centred while pressed', () => {
  const list = renderToStaticMarkup(
    createElement(Button, {
      variant: 'secondary',
      size: 'icon',
      className: 'absolute top-1/2 -translate-y-1/2 rounded-full',
      'aria-label': 'Next image',
    }),
  )
    .match(/class="([^"]*)"/)![1]!
    .split(' ')
  expect(list).toContain('-translate-y-1/2')
  expect(list).toContain('active:not-aria-[haspopup]:-translate-y-1/2')
  expect(list).not.toContain('active:not-aria-[haspopup]:translate-y-0')
  expect(list).not.toContain('active:not-aria-[haspopup]:translate-y-px')
})

it('keeps a disabled button with a reason reachable so its tooltip can say why', () => {
  const html = renderToStaticMarkup(
    createElement(Button, { disabled: true, title: 'Choose a host in the Host filter to import into.' }, 'Import…'),
  )
  expect(html).not.toMatch(/\sdisabled=""/)
  expect(html).toContain('aria-disabled="true"')
  expect(html).toContain('tabindex="0"')
  expect(html).toContain('title="Choose a host in the Host filter to import into."')
  expect(html).toContain('data-disabled:opacity-40')
  // Without a reason, or when the caller opts out, the button stays natively disabled.
  expect(renderToStaticMarkup(createElement(Button, { disabled: true }, 'Import…'))).toMatch(/\sdisabled=""/)
  expect(
    renderToStaticMarkup(createElement(Button, { disabled: true, title: 'Reorder', focusableWhenDisabled: false })),
  ).toMatch(/\sdisabled=""/)
})

const classesOf = (props: Parameters<typeof Button>[0]) =>
  renderToStaticMarkup(createElement(Button, props, 'Save'))
    .match(/class="([^"]*)"/)![1]!
    .replaceAll('&amp;', '&')
    .replaceAll('&#x27;', "'")
    .split(' ')

it('draws each role from theme tokens: one accent primary, a quiet secondary, a muted ghost, a dark error destructive', () => {
  const primary = classesOf({ variant: 'default' })
  expect(primary).toEqual(expect.arrayContaining(['bg-primary', 'text-primary-foreground', 'hover:bg-primary-hover']))
  // A disabled primary drops to the quiet raised fill instead of a faded accent.
  expect(primary).toEqual(expect.arrayContaining(['disabled:bg-raised', 'disabled:opacity-100']))
  expect(classesOf({ variant: 'secondary' })).toEqual(expect.arrayContaining(['bg-fill', 'hover:bg-fill-hover']))
  expect(classesOf({ variant: 'ghost' })).toEqual(
    expect.arrayContaining(['text-muted-foreground', 'hover:text-foreground', 'hover:bg-fill-hover']),
  )
  const destructive = classesOf({ variant: 'destructive' })
  expect(destructive).toContain('text-(--bad-ink)')
  expect(destructive).toContain('dark:bg-[color-mix(in_srgb,var(--bad),black_30%)]')
  expect(destructive).not.toContain('dark:bg-destructive/20')
  for (const variant of ['default', 'secondary', 'ghost', 'destructive'] as const) {
    const list = classesOf({ variant })
    expect(list).toContain('rounded-(--radius-control)')
    expect(list).toContain('focus-visible:ring-3')
    expect(list).toContain('font-medium')
  }
})

/** The selector every unsized icon inside a button is sized by. */
const ICON = "[&_svg:not([class*='size-'])]"

it('gives every size a fixed height, sides, label and icon size', () => {
  const table = {
    lg: ['min-h-8', 'px-3', 'gap-1.5', `${ICON}:size-(--icon-size)`],
    default: ['min-h-7', 'px-2.5', 'gap-1.5', `${ICON}:size-(--icon-size)`],
    sm: ['min-h-6', 'px-2', 'gap-1', 'text-caption', `${ICON}:size-(--icon-compact)`],
  } as const
  for (const [size, expected] of Object.entries(table)) {
    expect(classesOf({ size: size as keyof typeof table })).toEqual(expect.arrayContaining([...expected]))
  }
  // The registry's own icon sizes give way to these.
  expect(classesOf({ size: 'sm' })).not.toContain(`${ICON}:size-3.5`)
  expect(classesOf({})).not.toContain(`${ICON}:size-4`)
  expect(classesOf({})).toContain('text-control')
  // `xs` is the registry's name for the small step.
  expect(classesOf({ size: 'xs' }).sort()).toEqual(classesOf({ size: 'sm' }).sort())
  const icons = { icon: 'size-8', 'icon-sm': 'size-7', 'icon-xs': 'size-6' } as const
  for (const [size, box] of Object.entries(icons)) {
    const list = classesOf({ size: size as keyof typeof icons, 'aria-label': 'Close' })
    expect(list).toContain(box)
    expect(list).toContain('p-0')
    // Icon-only takes the same control corner unless it floats (`round`).
    expect(list).toContain('rounded-(--radius-control)')
    expect(classesOf({ size: size as keyof typeof icons, 'aria-label': 'Close', round: true })).toContain(
      'rounded-(--radius-full)',
    )
  }
})

it('is a capsule only when asked to be round, as a floating control or a pill among chips is', () => {
  expect(classesOf({ variant: 'ghost' })).not.toContain('rounded-(--radius-full)')
  const pill = classesOf({ variant: 'ghost', round: true })
  expect(pill).toContain('rounded-(--radius-full)')
  expect(pill).not.toContain('rounded-(--radius-control)')
  // The tree variant keeps its row corner either way.
  expect(classesOf({ variant: 'tree', round: true })).toContain('rounded-(--radius-s)')
})

it('keeps the corner on a round button that lays out as a row or whose words wrap', () => {
  const row = classesOf({ variant: 'ghost', round: true, className: 'w-full min-w-0' })
  expect(row).toContain('rounded-(--radius-control)')
  expect(row).not.toContain('rounded-(--radius-full)')
  expect(classesOf({ variant: 'ghost', round: true, className: 'max-w-full' })).toContain('rounded-(--radius-full)')
  const wrapping = classesOf({
    variant: 'ghost',
    round: true,
    className: 'w-[calc(100%+16px)] whitespace-normal text-left',
  })
  expect(wrapping).toContain('rounded-(--radius-control)')
  expect(wrapping).not.toContain('rounded-(--radius-full)')
})

it('names an icon-only button, and shows that name as its tooltip unless it has its own', () => {
  const html = renderToStaticMarkup(createElement(Button, { size: 'icon-xs', 'aria-label': 'Close tab' }))
  expect(html).toContain('aria-label="Close tab"')
  expect(html).toContain('title="Close tab"')
  const own = renderToStaticMarkup(
    createElement(Button, { size: 'icon-xs', 'aria-label': 'Close tab', title: 'Close tab (⌘W)' }),
  )
  expect(own).toContain('title="Close tab (⌘W)"')
  // A button with words needs no label and gets no tooltip it did not ask for.
  expect(renderToStaticMarkup(createElement(Button, {}, 'Save'))).not.toContain('title=')
  // @ts-expect-error -- an icon-only button without a name does not type-check.
  createElement(Button, { size: 'icon-xs' })
})
