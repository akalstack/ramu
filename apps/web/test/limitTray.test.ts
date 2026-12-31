import { createElement, type ComponentProps, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { ProviderWaitState } from '@ramu/shared/chat/providerWait'
import { limitTrayView } from '@ramu/shared/chat/providerWait'

const state = vi.hoisted(() => ({ menus: [] as { label: string; items: any[]; disabled?: boolean }[] }))
vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  formatLocale: () => 'en-US',
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? `{${key}}`)),
}))
vi.mock('../src/Menu', () => ({
  Menu: (props: { label: string; items: any[] }) => {
    state.menus.push(props)
    return createElement('span', { 'data-menu': props.label })
  },
}))
vi.mock('@/components/desktop-button', () => ({
  Button: ({ variant, size: _size, ...props }: ComponentProps<'button'> & { variant?: string; size?: string }) =>
    createElement('button', { 'data-variant': variant, ...props }),
}))

// What the words open is drawn in place, so a row can be read whole.
vi.mock('@/components/ui/popover', () => ({
  Popover: ({ children }: { children: ReactNode }) => children,
  PopoverTrigger: ({ children }: { children: ReactNode }) => children,
  PopoverContent: ({ children }: { children: ReactNode }) => createElement('div', { 'data-details': '' }, children),
}))
const { LimitTrayRow } = await import('../src/models/ProviderWait')
const { limitPlaceholder, limitResume, limitTrayCopy, resumeTime } = await import('../src/models/limitCopy')
const { autoResumeControl, autoResumeEntries, autoResumeSection } = await import('../src/models/autoResumeMenu')

const NOW = new Date('2026-10-18T12:00:00').getTime()
const AT = new Date('2026-10-18T17:00:00').getTime()
const known: ProviderWaitState = { retryAt: AT, guessed: false, resetNotified: false }
const guessed: ProviderWaitState = { retryAt: AT, guessed: true, resetNotified: false }
const passed: ProviderWaitState = { retryAt: NOW - 1000, guessed: false, resetNotified: true }

const row = (wait: ProviderWaitState, fallback: { autoResume?: boolean }, settings: { autoResume?: boolean } = {}) =>
  renderToStaticMarkup(
    createElement(LimitTrayRow, {
      wait,
      now: NOW,
      autoResume: autoResumeControl(settings, fallback, () => {}),
      onTry: () => {},
    }),
  )
beforeEach(() => {
  state.menus = []
})

it('words every tray row from the plan table', () => {
  const at = resumeTime(AT)
  const copy = (wait: ProviderWaitState, on: boolean, source: 'thread' | 'default' = 'default') =>
    limitTrayCopy(limitTrayView(wait, on, NOW), source, false)
  expect(copy(known, true)).toEqual({ title: 'Limit reached', detail: `Resumes around ${at}` })
  expect(copy(guessed, true)).toEqual({
    title: 'Limit reached',
    detail: 'Checking every few minutes',
  })
  expect(copy(known, false, 'thread').detail).toBe(`Resets around ${at} · Auto-resume off for this thread`)
  expect(copy(known, false, 'default').detail).toBe(`Resets around ${at} · Auto-resume off in Settings`)
  expect(copy(guessed, false, 'thread').detail).toBe('Reset time unknown · Auto-resume off for this thread')
  expect(copy(guessed, false, 'default').detail).toBe('Reset time unknown · Auto-resume off in Settings')
  expect(copy(passed, false)).toEqual({ title: 'Limit has reset', detail: 'Nothing ran automatically' })
})

it("names the login it waits for, so a thread moved to the person's choice says whose reset it waits on", () => {
  const view = limitTrayView(known, true, NOW)
  expect(limitTrayCopy(view, 'default', false, false, undefined, 'Claude · Work').title).toBe(
    'Claude · Work limit reached',
  )
  expect(limitTrayCopy(view, 'default', true, false, undefined, 'Codex').title).toBe('Codex still limited')
  expect(limitTrayCopy(limitTrayView(passed, false, NOW), 'default', false, false, undefined, 'Codex').title).toBe(
    'Limit has reset',
  )
  expect(row(known, {}).includes('Limit reached')).toBe(true)
})

it('reads "Still limited" with the new reset after a failed try, but not once the limit has reset', () => {
  const view = limitTrayView(known, true, NOW)
  expect(limitTrayCopy(view, 'default', true)).toEqual({
    title: 'Still limited',
    detail: `Resets around ${resumeTime(AT)}`,
  })
  expect(limitTrayCopy(limitTrayView(passed, false, NOW), 'default', true).title).toBe('Limit has reset')
})

it('shows a quiet Try anyway for a known reset and a primary Try again or Resume otherwise', () => {
  const quiet = row(known, {})
  expect(quiet).toContain('Try anyway')
  expect(quiet).toContain('data-variant="ghost"')
  const again = row(guessed, {})
  expect(again).toContain('Try again')
  expect(again).toContain('data-variant="default"')
  const resume = row(passed, { autoResume: false })
  expect(resume).toContain('>Resume<')
  expect(resume).toContain('data-variant="default"')
  expect(resume).toContain('Limit has reset')
})

it('labels the Auto-resume control concisely and keeps the source in its accessible label', () => {
  expect(row(known, {})).toContain('Auto-resume: On')
  expect(row(known, {})).toContain('data-menu="Auto-resume: On (default)"')
  expect(row(known, { autoResume: false })).toContain('Auto-resume: Off')
  expect(row(known, { autoResume: false })).toContain('data-menu="Auto-resume: Off (default)"')
  expect(row(known, { autoResume: false }, { autoResume: true })).toContain('data-menu="Auto-resume: On"')
  expect(row(known, { autoResume: true }, { autoResume: false })).toContain('data-menu="Auto-resume: Off"')
})

it('puts Use default, On and Off in the control, with the current one selected and the default named', () => {
  const entries = (settings: { autoResume?: boolean }, global: boolean) =>
    autoResumeEntries(autoResumeControl(settings, { autoResume: global }, () => {})).map((entry: any) => [
      entry.label,
      entry.selected,
    ])
  expect(entries({}, true)).toEqual([
    ['Use default (on)', true],
    ['On', false],
    ['Off', false],
  ])
  expect(entries({}, false)).toEqual([
    ['Use default (off)', true],
    ['On', false],
    ['Off', false],
  ])
  expect(entries({ autoResume: false }, true)).toEqual([
    ['Use default (on)', false],
    ['On', false],
    ['Off', true],
  ])
  expect(autoResumeSection(autoResumeControl({}, undefined, () => {}))[0]).toMatchObject({
    heading: 'Auto-resume at a usage limit',
  })
})

it('sets or clears the thread override from the menu items', () => {
  const set = vi.fn()
  const entries = autoResumeEntries(autoResumeControl({ autoResume: false }, { autoResume: true }, set)) as any[]
  for (const entry of entries) entry.onSelect()
  expect(set.mock.calls.map(([choice]) => choice)).toEqual(['default', 'on', 'off'])
})

it('follows the global value live for a thread with no override', () => {
  const settings = {}
  expect(autoResumeControl(settings, { autoResume: true }, () => {}).effective).toEqual({
    value: true,
    source: 'default',
  })
  expect(autoResumeControl(settings, { autoResume: false }, () => {}).effective).toEqual({
    value: false,
    source: 'default',
  })
  expect(autoResumeControl(settings, undefined, () => {}).effective.value).toBe(true)
})

it('changes the composer placeholder with auto-resume and the reset time', () => {
  const view = (wait: ProviderWaitState, on: boolean) => limitTrayView(wait, on, NOW)
  expect(limitPlaceholder(view(known, true), true)).toBe('Message (sends when the limit resets)')
  expect(limitPlaceholder(view(guessed, true), true)).toBe('Message (sends when the limit clears)')
  expect(limitPlaceholder(view(known, false), false)).toBe('Message (queued until you resume)')
  expect(limitPlaceholder(view(guessed, false), false)).toBe('Message (queued until you resume)')
})

it('turns the empty-box play button into Try again only when the tray makes it primary', () => {
  expect(limitResume(null)).toEqual({ active: false })
  expect(limitResume(limitTrayView(known, true, NOW))).toEqual({ active: false })
  expect(limitResume(limitTrayView(guessed, true, NOW))).toMatchObject({ active: true, label: 'Try again' })
  expect(limitResume(limitTrayView(passed, false, NOW))).toMatchObject({ active: true, label: 'Resume' })
})

it('shows a viewer the words alone: no button, and no auto-resume change', () => {
  const html = renderToStaticMarkup(
    createElement(LimitTrayRow, {
      wait: known,
      now: NOW,
      autoResume: autoResumeControl({}, undefined, vi.fn()),
      onTry: vi.fn(),
      readOnly: true,
    }),
  )
  expect(html).toContain('Limit reached')
  expect(html).not.toContain('data-variant')
  expect(state.menus[0]?.disabled).toBe(true)
})

it('says why no fallback takes over, until the limit has reset', () => {
  const draw = (wait: ProviderWaitState, readOnly = false) =>
    renderToStaticMarkup(
      createElement(LimitTrayRow, {
        wait,
        now: NOW,
        noFallback: 'limited',
        readOnly,
        autoResume: autoResumeControl({}, { autoResume: wait !== passed }, () => {}),
        onTry: () => {},
      }),
    )
  expect(draw(known)).toContain(`Resumes around ${resumeTime(AT)}`)
  expect(draw(known)).toContain('No fallback model has room.')
  expect(draw(known, true)).toContain('No fallback model has room.')
  expect(draw(passed)).not.toContain('No fallback model')
})

it('puts the move to a place with room on the line, and trying the limit again behind its words', () => {
  const parts = (wait: ProviderWaitState, readOnly = false) =>
    renderToStaticMarkup(
      createElement(LimitTrayRow, {
        wait,
        now: NOW,
        readOnly,
        autoResume: autoResumeControl({}, undefined, () => {}),
        onTry: () => {},
        move: createElement('button', { 'data-move': '' }, 'Switch to Codex'),
        choices: createElement('i', { 'data-choices': '' }),
      }),
    ).split('data-details')
  const [details, line] = [parts(known)[1]!, parts(known)[1]!.split('</div></div>').at(-1)!]
  expect(line).toContain('Switch to Codex')
  expect(details).toContain('Try anyway')
  expect(details).toContain('data-choices')
  // Once the limit may be over, trying again is the one press.
  expect(parts(passed)[1]).not.toContain('data-move')
  expect(parts(known, true)[1]).not.toContain('data-choices')
})

it('gives the button the menu of other logins, which stands for it when none is suggested', () => {
  const parts = (wait: ProviderWaitState, extra: Partial<ComponentProps<typeof LimitTrayRow>> = {}) => {
    const mains: string[] = []
    const html = renderToStaticMarkup(
      createElement(LimitTrayRow, {
        wait,
        now: NOW,
        autoResume: autoResumeControl({}, undefined, () => {}),
        onTry: () => {},
        logins: (main) => {
          mains.push(main ? renderToStaticMarkup(createElement('i', null, main)) : 'menu')
          return createElement('i', { 'data-logins': '' })
        },
        ...extra,
      }),
    )
    return { mains, details: html.split('data-details')[1]! }
  }
  const suggested = parts(known, { move: createElement('b', null, 'Switch to Work') })
  expect(suggested.mains).toEqual(['<i><b>Switch to Work</b></i>'])
  // Nothing suggested: the button is the menu, and trying again moves behind the words.
  const none = parts(known)
  expect(none.mains).toEqual(['menu'])
  expect(none.details).toContain('Try anyway')
  // A limit that may be over keeps trying as the one press, with the arrow beside it.
  expect(parts(guessed).mains[0]).toContain('Try again')
  expect(parts(known, { readOnly: true }).mains).toEqual([])
})
