import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { chromium } from 'playwright-core'
import { expect, it } from 'vitest'
import { browserGuestScript } from '@ramu/shared/browserGuestScript'

const executable = process.env.RAMU_BROWSER_EXECUTABLE || chromium.executablePath()

it.skipIf(!existsSync(executable))(
  'raises a keyboard for a field in a frame from another site, and none for a button',
  async () => {
    const server = createServer((request, response) => {
      response.setHeader('Content-Type', 'text/html')
      if (request.url === '/frame') return response.end('<input id="card" aria-label="Card number">')
      const { port } = server.address() as AddressInfo
      // localhost and 127.0.0.1 are different origins, so the page cannot look into the frame.
      response.end(`<button id="pay">Pay</button><iframe src="http://localhost:${port}/frame"></iframe>`)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const browser = await chromium.launch({ executablePath: executable })
    try {
      const page = await browser.newPage()
      const { port } = server.address() as AddressInfo
      await page.goto(`http://127.0.0.1:${port}/`)
      const focus = () => page.evaluate(browserGuestScript('focus'))
      await page.focus('#pay')
      expect(await focus()).toEqual({ editable: false })
      await page.frameLocator('iframe').locator('#card').focus()
      expect(await focus()).toEqual({ editable: true, kind: 'text' })
    } finally {
      await browser.close()
      server.close()
    }
  },
  30_000,
)
