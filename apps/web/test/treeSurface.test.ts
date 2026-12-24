import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const styles = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')

it('sticky tree rows fill with the pane surface, whichever wrapper holds the tree', () => {
  const rules = [...styles.matchAll(/([^{}]*\.tree-folder-sticky[^{}]*)\{([^{}]*)\}/g)]
  const fills = rules.flatMap(([, , body]) => body!.match(/\[background:[^\]]*\]/g) ?? [])
  expect(fills.length).toBeGreaterThan(3)
  for (const fill of fills) expect(fill).toContain('var(--surface)')
  // A tree-only colour once followed a wrapper, and the Changes column, which lacks it, drew window-coloured bars.
  expect(styles).not.toContain('--tree-surface')
})
