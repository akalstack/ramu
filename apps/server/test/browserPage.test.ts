import type { IncomingMessage, ServerResponse } from 'node:http'
import { expect, it } from 'vitest'
import { sendToBrowserPage } from '../src/remote/browserPage'

const page = 'https://ramu.akalstack.com'
function open(url: string, address?: string, method = 'GET') {
  let sent: { status: number; headers: Record<string, string> } | null = null
  const res = {
    writeHead: (status: number, headers: Record<string, string>) => {
      sent = { status, headers }
      return res
    },
    end: () => res,
  }
  const answered = sendToBrowserPage({ url, method } as IncomingMessage, res as unknown as ServerResponse, {
    page,
    address,
  })
  return { answered, sent: sent as { status: number; headers: Record<string, string> } | null }
}

it('sends a browser at the public address to the browser page, naming the host only after #', () => {
  const { sent } = open('/', 'https://ramu-abc.akalstack.com')
  expect(sent?.status).toBe(302)
  expect(sent?.headers.Location).toBe(`${page}/pair#url=https%3A%2F%2Framu-abc.akalstack.com`)
  // What the visitor put in the address never reaches the page.
  expect(open('/?next=//evil.test', 'https://ramu-abc.akalstack.com').sent?.headers.Location).toBe(
    sent?.headers.Location,
  )
})

it('answers nothing else, and nothing where no browser page could reach the host', () => {
  expect(open('/socket', 'https://ramu-abc.akalstack.com').answered).toBe(false)
  expect(open('/', 'https://ramu-abc.akalstack.com', 'POST').answered).toBe(false)
  expect(open('/', undefined).answered).toBe(false)
  expect(open('/', 'http://203.0.113.4:7788').answered).toBe(false)
})

it('leaves the public address alone while no browser page is offered', () => {
  const req = { url: '/', method: 'GET' } as IncomingMessage
  const options = { page: undefined, address: 'https://ramu-abc.akalstack.com' }
  expect(sendToBrowserPage(req, {} as ServerResponse, options)).toBe(false)
})
