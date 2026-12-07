// Render a phone mockup's extra states (?state=name) to shots/<file>-<state>-light/-dark.png.
// Usage from the repo root: CHROME=... node docs/handover/alpha7/design/mockups/render-states.mjs phone-7-pull-requests sheet [height]
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(join(here, '../../../../../package.json'))
const { chromium } = require('playwright-core')
const [file, state, h] = process.argv.slice(2)
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const ctx = await browser.newContext({ viewport: { width: 390, height: Number(h || 844) }, deviceScaleFactor: 2 })
const page = await ctx.newPage()
for (const theme of ['light', 'dark']) {
  await page.goto(`file://${join(here, file)}.html?theme=${theme}&state=${state}`)
  await page.waitForTimeout(150)
  const out = join(here, '..', 'shots', `${file}-${state}-${theme}.png`)
  await page.screenshot({ path: out })
  console.log(out)
}
await browser.close()
