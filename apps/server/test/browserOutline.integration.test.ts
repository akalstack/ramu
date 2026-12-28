import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { BrowserPageSnapshot } from '@ramu/shared/browserBridge'
import { renderOutline } from '@ramu/shared/screenOutline'
import { HostBrowser } from '../src/browser/hostBrowser'

const executable = process.env.RAMU_BROWSER_EXECUTABLE || chromium.executablePath()

const PAGE = (port: number) => `<!doctype html><title>Shop</title>
<header><a href="/">Home</a><nav aria-label="Main"><ul><li><a href="/orders?tab=1">Orders</a><li><a href="https://other.test/x">Elsewhere</a></ul></nav></header>
<main>
  <h1>Your cart</h1>
  <p>Two <b>items</b> are <a href="/help">waiting</a> for you.</p>
  <table><caption>Items</caption>
    <tr><th>Name</th><th>Price</th><th></th></tr>
    <tr><td>Tea</td><td>4</td><td><button>Remove</button></td></tr>
    <tr><td>Cup</td><td>9</td><td><button disabled>Remove</button></td></tr>
  </table>
  <h2>Details</h2>
  <form aria-label="Details">
    <label for="mail">Email</label><input id="mail" type="email" value="hidden@value.test" required aria-invalid="true">
    <label><input type="checkbox" checked> Gift wrap</label>
    <input type="password" aria-label="Password" value="s3cr3t">
    <input autocomplete="one-time-code" aria-label="Code" value="123456">
    <input type="hidden" name="csrf" value="tok3n">
    <select aria-label="Size"><option>Small<option selected>Large</select>
    <button type="button" aria-expanded="false" id="more">More</button>
  </form>
  <div id="out">idle</div>
  <x-badge></x-badge>
  <iframe title="Card" src="http://localhost:${port}/card" style="width:320px;height:160px;border:3px solid;padding:5px"></iframe>
  <div style="height:3000px"></div>
  <iframe title="Late" src="http://localhost:${port}/card?late" style="width:320px;height:160px"></iframe>
</main>
<div style="display:none">Never shown</div>
<script>
  document.querySelector('x-badge').attachShadow({ mode: 'open' }).innerHTML = '<button>In a shadow</button>'
  more.onclick = () => { more.setAttribute('aria-expanded', 'true'); out.textContent = 'opened'
    const box = document.createElement('div'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true')
    box.setAttribute('aria-label', 'Extras'); box.innerHTML = '<button>Close</button>'; document.querySelector('form').after(box) }
</script>`
const CARD = `<!doctype html><h3>Pay by card</h3><label>Card number <input id="n"></label>
<input type="password" aria-label="Security code" value="cvc-secret"><div id="rich" contenteditable="true" aria-label="Note"></div>
<button onclick="said.textContent = 'paid ' + n.value.length + ' ' + rich.textContent">Pay</button><p id="said">not paid</p>`

describe.skipIf(!existsSync(executable))('reading a page as an outline', () => {
  let server: Server
  let root: string
  let browser: HostBrowser
  let tabId: string
  let port: number
  const ask = <T = BrowserPageSnapshot>(command: object) =>
    browser.request('thread', 'run', { tabId, ...command } as Parameters<HostBrowser['request']>[2]) as Promise<T>
  const read = (extra: object = {}) => ask({ kind: 'snapshot', outline: true, ...extra })
  const outline = (page: BrowserPageSnapshot) => renderOutline(page.nodes!).outline
  const ref = (page: BrowserPageSnapshot, role: string, name: string, nth = 0) =>
    page.nodes!.filter((node) => node.role === role && node.name === name)[nth]!.ref!

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'ramu-outline-'))
    server = createServer((request, response) => {
      response.setHeader('Content-Type', 'text/html')
      response.end(request.url!.startsWith('/card') ? CARD : PAGE(port))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    port = (server.address() as AddressInfo).port
    browser = new HostBrowser(root, () => {})
    await browser.prepare()
    // localhost and 127.0.0.1 are different sites, so the frames run apart from the page.
    const { tab } = (await browser.request('thread', 'run', { kind: 'open', url: `http://127.0.0.1:${port}/` })) as {
      tab: { id: string }
    }
    tabId = tab.id
    await vi.waitFor(async () => expect(outline(await read()).match(/not paid/g)).toHaveLength(2), 10_000)
  }, 60_000)
  afterAll(async () => {
    await browser.close()
    server.close()
    await rm(root, { recursive: true, force: true })
  })

  it('names landmarks, tables, controls and their states, and the frames of other sites in place', async () => {
    const page = await read()
    expect(outline(page).replaceAll(String(port), 'port')).toMatchInlineSnapshot(`
      "[1] banner
        [2] link "Home" → /
        [3] navigation "Main"
          [4] list
            [5] link "Orders" → /orders?tab=1
            [6] link "Elsewhere" → https://other.test/x
      [7] main
        [8] heading 1 "Your cart"
        - Two items are
        [9] link "waiting" → /help
        - for you.
        [10] table "Items"
          header row "Name | Price"
          row "Tea | 4"
            [11] button "Remove"
          row "Cup | 9"
            [12] button "Remove" (disabled)
        [13] heading 2 "Details"
        [14] form "Details"
          [15] textbox "Email" (invalid, required)
          [16] checkbox "Gift wrap" (checked)
          [17] password field "Password"
          - A one-time code goes here, which only the person gives.
          [18] select "Size" {Small | Large}
          [19] button "More" (collapsed)
        - idle
        [20] button "In a shadow"
        [21] frame "Card" (another site) → http://localhost:port
          [22] heading 3 "Pay by card"
          [23] textbox "Card number"
          [24] password field "Security code"
          [25] textbox "Note"
          [26] button "Pay"
          - not paid
        [27] frame "Late" (another site) → http://localhost:port
          [28] heading 3 "Pay by card"
          [29] textbox "Card number"
          [30] password field "Security code"
          [31] textbox "Note"
          [32] button "Pay"
          - not paid"
    `)
    const all = JSON.stringify(page)
    for (const secret of ['hidden@value.test', 's3cr3t', '123456', 'tok3n', 'cvc-secret', 'Never shown', 'Large ('])
      expect(all).not.toContain(secret)
  }, 30_000)

  it('acts in a frame of another site by ref, keeps refs after it and gives new ones to what is new', async () => {
    const page = await read()
    const { snapshot } = page
    for (const [title, nth] of [
      ['Card', 0],
      ['Late', 1],
    ] as const) {
      const number = ref(page, 'textbox', 'Card number', nth)
      expect(
        await ask({ kind: 'type', snapshot, ref: number, text: '4242', submit: false, clear: true }),
      ).toMatchObject({ ok: true })
      expect(
        await ask({ kind: 'type', snapshot, ref: ref(page, 'textbox', 'Note', nth), text: title, submit: false }),
      ).toMatchObject({ ok: true })
      expect(await ask({ kind: 'click', snapshot, ref: ref(page, 'button', 'Pay', nth) })).toMatchObject({ ok: true })
      await vi.waitFor(async () => expect(outline(await read({ keep: snapshot }))).toContain(`paid 4 ${title}`), 3_000)
      expect(
        await ask({
          kind: 'type',
          snapshot,
          ref: ref(page, 'password field', 'Security code', nth),
          text: '1',
          submit: false,
        }),
      ).toMatchObject({ ok: false })
    }
    await ask({ kind: 'click', snapshot, ref: ref(page, 'password field', 'Security code') })
    expect(await ask({ kind: 'press', key: 'a', shift: false })).toMatchObject({ ok: false })
    await ask({ kind: 'click', snapshot, ref: ref(page, 'button', 'More') })
    const after = await read({ keep: snapshot })
    expect(after.snapshot).toBe(snapshot)
    expect(ref(after, 'button', 'Pay')).toBe(ref(page, 'button', 'Pay'))
    expect(outline(after)).toMatch(/dialog "Extras" \(modal\)\n.*button "Close"/)
    expect(ref(after, 'button', 'Close')).toBeGreaterThan(Math.max(...page.nodes!.map((node) => node.ref ?? 0)))
    // What was new in the last look can be used without another read.
    expect(await ask({ kind: 'click', snapshot, ref: ref(after, 'button', 'Close') })).toMatchObject({ ok: true })
  }, 60_000)

  it('starts over on a page that loaded again, and refuses the refs from before', async () => {
    const page = await read()
    await ask({ kind: 'reload' })
    await expect(ask({ kind: 'click', snapshot: page.snapshot, ref: 1 })).rejects.toThrow(/snapshot|changed/i)
    const again = await read({ keep: page.snapshot })
    expect(again.snapshot).not.toBe(page.snapshot)
    expect(again.kept).toBeUndefined()
  }, 30_000)

  it('still answers an older host with the text and controls it knows', async () => {
    const page = await ask({ kind: 'snapshot' })
    expect(page.nodes).toBeUndefined()
    expect(page.text).toContain('Your cart')
    const pay = page.elements.find((element) => element.name === 'More')!
    expect(await ask({ kind: 'click', snapshot: page.snapshot, ref: pay.ref })).toMatchObject({ ok: true })
  }, 30_000)
})
