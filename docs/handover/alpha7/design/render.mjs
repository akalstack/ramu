// Render each mockup to PNG in light and dark. Usage: node render.mjs [name-filter]
import { createRequire } from 'node:module'
import { readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
// playwright-core comes from the Ramu checkout this folder sits in (docs/handover/alpha7/design → the repo root).
const require = createRequire(join(dirname(fileURLToPath(import.meta.url)), '../../../../package.json'))
const { chromium } = require('playwright-core')
const here = dirname(fileURLToPath(import.meta.url))
const filter = process.argv[2] || ''
const browser = await chromium.launch({ executablePath: process.env.CHROME })
for (const file of readdirSync(join(here, 'mockups')).filter((f) => f.endsWith('.html') && f.includes(filter))) {
  const phone = file.startsWith('phone')
  const viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 })
  const page = await ctx.newPage()
  for (const theme of ['light', 'dark']) {
    await page.goto(`file://${join(here, 'mockups', file)}?theme=${theme}`)
    await page.waitForTimeout(150)
    const out = join(here, 'shots', `${file.replace('.html', '')}-${theme}.png`)
    await page.screenshot({ path: out })
    console.log(out)
  }
  await ctx.close()
}
await browser.close()
