import { createElement as h, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { TRUST_LABEL, type PluginTrust } from '@ramu/shared/plugins'
import { pullRequestStageBadge } from '@ramu/shared/pullRequestState'
import { describe, expect, it, vi } from 'vitest'
import { CountBadge } from '../src/components/count-badge'
import { Pill, type Tone } from '../src/components/tone'
import { Badge } from '../src/components/ui/badge'
import { StateBadge } from '../src/git/PullRequestIcon'
import { TrustBadge } from '../src/plugins/TrustBadge'

vi.mock('../src/i18n', async (original) => ({
  ...(await original<typeof import('../src/i18n')>()),
  useLanguage() {},
}))

/** The classes the badge's own element is drawn with. */
const classes = (badge: ReactElement) => /class="([^"]*)"/.exec(renderToStaticMarkup(badge))![1]!.split(/\s+/)

const TONES: Tone[] = ['neutral', 'accent', 'ok', 'warn', 'bad']
const VARIANTS = ['default', 'secondary', 'destructive', 'outline', 'ghost', 'link'] as const
const STAGES = ['draft', 'checks-failing', 'review-required', 'ready', 'merged', 'closed'] as const

const badges: [string, ReactElement, string][] = [
  ...TONES.map((tone): [string, ReactElement, string] => [
    `Pill ${tone}`,
    h(Pill, { tone, children: 'Words' }),
    { neutral: 'text-muted-foreground', accent: 'text-[color:', ok: 'text-ok', warn: 'text-need', bad: 'text-bad' }[
      tone
    ],
  ]),
  ...(Object.keys(TRUST_LABEL) as PluginTrust[]).map((trust): [string, ReactElement, string] => [
    `TrustBadge ${trust}`,
    h(TrustBadge, { trust }),
    { official: 'text-(--accent)', verified: 'text-ok', community: 'text-need', development: 'text-muted-foreground' }[
      trust
    ],
  ]),
  ...STAGES.map((stage): [string, ReactElement, string] => [
    `StateBadge ${stage}`,
    h(StateBadge, { state: pullRequestStageBadge(stage) }),
    'text-',
  ]),
  ...VARIANTS.map((variant): [string, ReactElement, string] => [
    `Badge ${variant}`,
    h(Badge, { variant, children: 'Words' }),
    {
      default: 'text-primary-foreground',
      secondary: 'text-secondary-foreground',
      destructive: 'text-destructive',
      outline: 'text-foreground',
      ghost: '',
      link: 'text-primary',
    }[variant],
  ]),
  [
    'Badge with a caller’s colour',
    h(Badge, { variant: 'outline', className: 'text-muted-foreground', children: 'Words' }),
    'text-muted-foreground',
  ],
]

describe('every badge draws the one shape', () => {
  it.each(badges)('%s keeps the badge size beside its colour', (_name, badge, colour) => {
    const drawn = classes(badge)
    for (const part of ['h-5', 'px-[7px]', 'rounded-full', 'text-badge', 'leading-none', 'font-semibold'])
      expect(drawn).toContain(part)
    if (colour) expect(drawn.some((name) => name !== 'text-badge' && name.startsWith(colour))).toBe(true)
  })

  it('clips long words on a line tall enough for the tails of g and y', () => {
    for (const badge of [h(Pill, { children: 'Waiting' }), h(StateBadge, { state: pullRequestStageBadge('ready') })])
      expect(renderToStaticMarkup(badge)).toMatch(/class="min-w-0 truncate leading-4"/)
  })

  it.each([false, true])('a count keeps its own shared shape (needs the person: %s)', (need) => {
    const drawn = classes(h(CountBadge, { count: 3, need }))
    for (const part of [
      'h-[18px]',
      'min-w-[18px]',
      'rounded-[6px]',
      'text-badge',
      need ? 'text-need' : 'text-(--text-3)',
    ])
      expect(drawn).toContain(part)
  })
})
