import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { PULSE } from '@ramu/shared/tokens'

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8')

it('every pulse on the desktop reads the one shared period and range', () => {
  const styles = read('../src/styles.css')
  expect(styles).toContain(`--pulse-period: ${PULSE.periodMs / 1000}s`)
  expect(styles).toContain(`--pulse-min: ${PULSE.minOpacity}`)
  // The first frame, before the stylesheet loads, breathes the same way.
  const html = read('../index.html')
  expect(html).toContain(`boot-breathe ${PULSE.periodMs / 1000}s ease-in-out infinite`)
  expect(html).toContain(`opacity: ${PULSE.minOpacity}`)
  // No other looping keyframes with their own timing: a running mark, the startup dot and Tailwind's pulse share one.
  for (const file of ['../src/motion.css', '../src/components/loading-dots.tsx'])
    expect(read(file)).not.toMatch(/\d(?:ms|s) (?:ease-in-out|steps\(\d+\)) infinite/)
})
