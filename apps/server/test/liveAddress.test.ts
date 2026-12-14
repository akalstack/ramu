import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, it, vi } from 'vitest'
import { checkedUrl, liveProbe, LiveAddresses, type ProbeAnswer } from '../src/workspace/deploy/liveAddress'

function setup(saved: Record<string, unknown> = {}, healthPath: string | null = null) {
  const state = new Map<string, unknown>(Object.entries(saved))
  const answers: ProbeAnswer[] = []
  const probe = vi.fn(async (_url: string) => answers.shift() ?? { status: 200, ms: 120, failure: null })
  const addresses = new LiveAddresses(
    {
      getState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
      setState: (key, value) => void state.set(key, value),
      healthPath: () => healthPath,
    },
    probe,
  )
  return { addresses, answers, probe }
}

it('keeps the address a deploy went out to and asks its health path once', async () => {
  const { addresses, answers, probe } = setup({}, '/health')
  expect(addresses.address('p1')).toBeNull()
  answers.push({ status: 502, ms: 300, failure: null })
  expect(await addresses.deployed('p1', 'https://shop.example')).toEqual({
    address: 'https://shop.example',
    answers: false,
    status: 502,
  })
  expect(probe).toHaveBeenCalledWith('https://shop.example/health')
  expect(addresses.address('p1')).toBe('https://shop.example')
  expect(await addresses.deployed('p1', 'https://shop.example')).toMatchObject({ answers: true })
})

it('reads addresses saved before, and takes a newer deploy’s address over them', async () => {
  const { addresses } = setup({ 'uptime:p1': { url: null, found: { url: 'https://found.example', from: 'git-host' } } })
  expect(addresses.address('p1')).toBe('https://found.example')
  await addresses.deployed('p1', 'https://shop.example')
  expect(addresses.address('p1')).toBe('https://shop.example')
})

it('never checks another origin than the live address', () => {
  expect(checkedUrl('https://shop.example', '/health')).toBe('https://shop.example/health')
  expect(checkedUrl('https://shop.example', '//evil.example/x')).toBe('https://shop.example/')
})

it('follows redirects on the same host only, and counts one elsewhere as an answer', async () => {
  const seen: string[] = []
  const server = createServer((request, response) => {
    seen.push(request.url ?? '')
    const port = (server.address() as AddressInfo).port
    if (request.url === '/') response.writeHead(301, { Location: '/home' }).end()
    else if (request.url === '/home') response.writeHead(302, { Location: `http://localhost:${port}/away` }).end()
    else response.writeHead(200).end('ok')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const answer = await liveProbe(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    expect(answer).toMatchObject({ status: 302, failure: null })
    expect(seen).toEqual(['/', '/home'])
  } finally {
    server.close()
  }
})
