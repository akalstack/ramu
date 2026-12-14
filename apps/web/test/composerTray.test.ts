import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { ComposerStack } from '../src/composer/ComposerStack'
import { ComposerTray } from '../src/composer/ComposerTray'
import { ComposerTraySection, TrayNote, TrayRow } from '../src/composer/ComposerTraySection'
import { TrayStack, chipsThatFit } from '../src/composer/TrayStack'

vi.mock('../src/i18n', () => ({
  t: (text: string) => text,
  useLanguage: () => 'en',
}))
vi.mock('@/components/desktop-button', () => ({
  Button: ({ variant: _variant, ...props }: ComponentProps<'button'> & { variant?: string }) =>
    createElement('button', props),
}))

const section = (open: boolean) =>
  renderToStaticMarkup(
    createElement(ComposerTraySection, {
      title: 'Queued messages 2',
      icon: createElement('i'),
      open,
      actions: createElement('button', {}, 'Resume messages'),
      children: createElement('input', { defaultValue: 'Draft answer' }),
    }),
  )

it('keeps trays and the composer inside one constrained column', () => {
  const html = renderToStaticMarkup(
    createElement(
      ComposerStack,
      {},
      createElement(ComposerTray, {}, 'Context'),
      createElement('form', { className: 'composer' }, 'Message'),
    ),
  )
  expect(html).toMatch(/^<div class="composer-stack"><div class="composer-tray">Context<\/div><form/)
})

it('exposes the disclosure state and keeps independent actions outside the trigger', () => {
  const html = section(true)
  expect(html).toContain('aria-expanded="true"')
  expect(html).toMatch(/aria-controls="[^"]+"/)
  expect(html.indexOf('Resume messages')).toBeGreaterThan(html.indexOf('</button>'))
  expect(html).not.toContain('hidden=""')
})

it('retains draft fields in the hidden panel while leaving header actions available', () => {
  const html = section(false)
  expect(html).toContain('aria-expanded="false"')
  expect(html).toContain('hidden=""')
  expect(html).toContain('value="Draft answer"')
  expect(html.indexOf('Resume messages')).toBeLessThan(html.indexOf('hidden=""'))
})

it('shows a section count after its title with a dot separator that screen readers skip', () => {
  const html = renderToStaticMarkup(
    createElement(ComposerTraySection, { title: 'Agents', count: 2, icon: createElement('i') }),
  )
  expect(html).toMatch(/Agents<span aria-hidden="true"[^>]*>·<\/span><span[^>]*>2<\/span>/)
  expect(
    renderToStaticMarkup(createElement(ComposerTraySection, { title: 'Computer', icon: createElement('i') })),
  ).not.toContain('·')
})

it('lays live work out as one row of chips and drops empty slots', () => {
  const html = renderToStaticMarkup(
    createElement(TrayStack, {
      children: [
        false,
        createElement('section', { id: 'agents', key: 'agents' }),
        null,
        createElement('section', { id: 'goal', key: 'goal' }),
      ],
    }),
  )
  expect(html).toBe(
    '<div class="composer-tray-stack"><div class="composer-tray-slot"><section id="agents"></section></div><div class="composer-tray-slot"><section id="goal"></section></div></div>',
  )
  expect(renderToStaticMarkup(createElement(TrayStack, { children: [false, null] }))).toBe('')
})

it('shows a stacked section as a chip that is its only title, with its content in the row', () => {
  const html = renderToStaticMarkup(
    createElement(TrayStack, {
      children: createElement(ComposerTraySection, {
        'aria-label': 'Background commands',
        title: 'Commands',
        live: true,
        icon: createElement('i'),
        actions: createElement('button', {}, 'Stop all'),
        children: createElement('p', {}, 'Details'),
      }),
    }),
  )
  const trigger = html.match(/<button[^>]*composer-tray-chip-trigger[^>]*>.*?<\/button>/)?.[0] ?? ''
  expect(trigger.replace(/<[^>]+>/g, '')).toBe('Commands')
  expect(trigger).toContain('composer-tray-live')
  expect(trigger).toContain('aria-expanded="false"')
  expect(html.match(/>Commands</g)).toHaveLength(1)
  // The content stays mounted while closed, so a draft or live view inside it survives switching chips.
  const content = html.slice(html.lastIndexOf('<div', html.indexOf('composer-tray-card')))
  expect(content.slice(0, content.indexOf('>'))).toContain('hidden=""')
  expect(content.slice(0, content.indexOf('>'))).toContain('aria-label="Background commands"')
  expect(content).toContain('Details')
  // A closed section's actions take no room in the row.
  expect(html).not.toContain('Stop all')
})

it('keeps every chip that fits and leaves room for the "+N" chip once one does not', () => {
  expect(chipsThatFit([80, 80, 80], 244)).toBe(3)
  // 80 + 2 + 80 needs 162; with 56 + 2 kept for "+N", only the first fits in 200.
  expect(chipsThatFit([80, 80, 80], 200)).toBe(1)
  expect(chipsThatFit([80, 80, 80, 80], 230)).toBe(2)
  expect(chipsThatFit([], 100)).toBe(0)
  // A section that draws nothing, such as Computer when unused, neither takes room nor stops the rest being counted.
  expect(chipsThatFit([80, 0, 80, 80], 200)).toBe(2)
  expect(chipsThatFit([80, 0, 80], 162)).toBe(3)
})

const chip = (props: Partial<ComponentProps<typeof ComposerTraySection>>) => {
  const html = renderToStaticMarkup(
    createElement(TrayStack, {
      children: createElement(ComposerTraySection, { title: 'Commands', icon: createElement('i'), ...props }),
    }),
  )
  const trigger = html.match(/<button[^>]*composer-tray-chip-trigger[^>]*>.*?<\/button>/)?.[0] ?? ''
  return { trigger, html, text: trigger.replace(/<[^>]+>/g, '') }
}

it("puts an open section's actions beside its chip and repeats neither its name nor its count", () => {
  const { text, html } = chip({ count: 1, open: true, actions: createElement('button', {}, 'Stop all') })
  expect(text).toBe('Commands·1')
  expect(html.match(/Commands/g)).toHaveLength(1)
  expect(html.indexOf('composer-tray-actions')).toBeGreaterThan(html.indexOf('</button>'))
  expect(html).toContain('Stop all')
})

it('marks live work with the green dot alone and needs-you with the amber badge alone', () => {
  const live = chip({ count: 6, live: true })
  expect(live.text).toBe('Commands')
  expect(live.trigger).toContain('composer-tray-live')
  const needs = chip({ count: 2, live: true, needsYou: true })
  expect(needs.text).toBe('Commands')
  expect(needs.trigger).toContain('data-status="needs-you"')
  expect(needs.trigger).not.toContain('composer-tray-live')
})

it('draws a tray row with its glyph, its whole name as the tooltip, a quiet second line and trailing actions', () => {
  const html = renderToStaticMarkup(
    createElement(TrayRow, {
      lead: createElement('i', { className: 'glyph' }),
      title: 'Relaunch desktop driver with delay',
      detail: 'Running',
      onClick: () => {},
      actions: createElement('button', {}, 'Stop'),
    }),
  )
  expect(html).toMatch(/^<li class="composer-tray-row/)
  expect(html).toContain('title="Relaunch desktop driver with delay"')
  // A long name wraps instead of being cut.
  expect(html).toContain('whitespace-normal')
  expect(html).not.toContain('<code')
  expect(html).toMatch(/row-reason[^>]*>Running</)
  // Stop sits inside the row's own box, after its button.
  expect(html.indexOf('>Stop<')).toBeGreaterThan(html.indexOf('row-reason'))
  expect(html.lastIndexOf('</li>')).toBeGreaterThan(html.indexOf('>Stop<'))
  expect(renderToStaticMarkup(createElement(TrayNote, { children: 'Nothing is running.' }))).toContain('role="status"')
})
