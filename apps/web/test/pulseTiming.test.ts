import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { PULSE, WORKING_PULSE } from '@ramu/shared/tokens'
import { keptView } from '../src/lib/keptView'

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8')

it('every pulse on the desktop reads the one shared period and range', () => {
  const styles = read('../src/styles.css')
  expect(styles).toContain(`--pulse-period: ${PULSE.periodMs / 1000}s`)
  expect(styles).toContain(`--pulse-min: ${PULSE.minOpacity}`)
  // In the file that imports Tailwind: a theme token anywhere else never reaches its utilities.
  expect(read('../src/ui.css')).toContain('--animate-pulse: pulse var(--pulse-period) var(--pulse-ease) infinite')
  // The first frame, before the stylesheet loads, breathes the same way.
  const html = read('../index.html')
  expect(html).toContain(`boot-breathe ${PULSE.periodMs / 1000}s ease-in-out infinite`)
  expect(html).toContain(`opacity: ${PULSE.minOpacity}`)
  // No other looping keyframes with their own timing: a running mark, the startup dot and Tailwind's pulse share one.
  for (const file of ['../src/motion.css', '../src/components/loading-dots.tsx'])
    expect(read(file)).not.toMatch(/\d(?:ms|s) (?:ease-in-out|steps\(\d+\)) infinite/)
})

it('Reduce Motion, the system’s and the app’s, leaves a running mark without an animation', () => {
  const css = read('../src/motion.css')
  expect(css).toMatch(/:root\[data-reduce-motion\] \*,[^}]*animation: none !important/)
  expect(css).toMatch(
    /prefers-reduced-motion: reduce\) \{\s*\.status-glyph\[data-status='running'\] \{\s*animation: none/,
  )
})

it('working words rise to the shared peak, and their two copies always add up to one', () => {
  const styles = read('../src/styles.css')
  const halfway = (name: string) =>
    Number(new RegExp(`@keyframes ${name} \\{\\s*50% \\{\\s*opacity: ([\\d.]+)`).exec(styles)?.[1])
  expect(halfway('working-glow')).toBe(WORKING_PULSE.peak)
  expect(halfway('working-fade')).toBeCloseTo(1 - WORKING_PULSE.peak, 6)
})

it('loops stop in a view kept off screen, where they would redraw the window for nothing', () => {
  expect(keptView(true)).not.toHaveProperty('data-view-kept')
  expect(keptView(false)).toHaveProperty('data-view-kept', true)
  const rule = /\[data-view-kept\]\s+:is\(([^{]+)\) \{\s*animation: none !important/.exec(
    read('../src/styles.css'),
  )?.[1]
  for (const loop of [
    '.status-glyph',
    '.animate-pulse',
    '.animate-spin',
    '.refresh-turn',
    '.loading-dots > i',
    '.working-text > span',
  ])
    expect(rule).toContain(loop)
  expect(read('../src/views/agent/components/WorkingText.tsx')).toContain('className="working-text ')
})
