import { describe, expect, it } from 'vitest'
import { hasLive, liveCardLines, liveCardText, liveHealth, sortLiveCards } from '../src/liveCard'
import type { LiveCard, UptimeStatus } from '../src/types/deploy'

const t = (key: string, values?: Record<string, string>) =>
  key.replace(/\{(\d+)\}/g, (_, index: string) => values?.[index] ?? '')
const time = (at: number) => `t${at}`

const uptime = (fields: Partial<UptimeStatus> = {}): UptimeStatus => ({
  enabled: true,
  address: 'https://shop.example',
  source: 'saved',
  url: 'https://shop.example/',
  last: { at: 10, result: 'up', status: 200, ms: 80, failure: null },
  downSince: null,
  gap: null,
  incident: null,
  deployedAt: null,
  ...fields,
})

const card = (fields: Partial<LiveCard> = {}): LiveCard => ({
  projectId: 'p1',
  projectName: 'shop',
  uptime: uptime(),
  incidentTitle: null,
  deploys: [],
  local: { state: 'off', mode: null, lasting: null, url: null, error: null, since: null },
  dailyCheck: null,
  autoDeploy: true,
  ...fields,
})

describe('Live card', () => {
  it('says how the app is doing from the watch alone', () => {
    expect(liveHealth(card())).toBe('up')
    expect(liveHealth(card({ uptime: uptime({ downSince: 5 }) }))).toBe('down')
    expect(liveHealth(card({ uptime: uptime({ last: null }) }))).toBe('waiting')
    expect(liveHealth(card({ uptime: uptime({ enabled: false }) }))).toBe('unwatched')
    expect(liveHealth(card({ uptime: uptime({ address: null, last: null }) }))).toBe('none')
    expect(
      liveHealth(
        card({
          uptime: uptime({ last: { at: 1, result: 'unknown', status: null, ms: null, failure: 'unreachable' } }),
        }),
      ),
    ).toBe('unknown')
  })

  it('lists a project in Work only when something about its live app is known', () => {
    const nothing = card({ uptime: uptime({ address: null, last: null }) })
    expect(hasLive(nothing)).toBe(false)
    expect(hasLive(card())).toBe(true)
    expect(hasLive({ ...nothing, uptime: { ...nothing.uptime, deployedAt: 3 } })).toBe(true)
    expect(
      hasLive({ ...nothing, local: { ...nothing.local!, state: 'running', url: 'https://x.trycloudflare.com' } }),
    ).toBe(true)
  })

  it('puts a down app first', () => {
    const sorted = sortLiveCards([
      card({ projectName: 'blog' }),
      card({ projectName: 'shop', uptime: uptime({ downSince: 2 }) }),
      card({ projectName: 'api' }),
    ])
    expect(sorted.map((entry) => entry.projectName)).toEqual(['shop', 'api', 'blog'])
  })

  it('names the incident thread, the last deploy and the app on this computer', () => {
    const lines = liveCardLines(
      card({
        uptime: uptime({
          downSince: 4,
          deployedAt: 2,
          incident: { taskId: 't1', openedAt: 4, fixAskedAt: null },
          last: { at: 9, result: 'down', status: 502, ms: 30, failure: null },
        }),
        incidentTitle: 'Down: shop.example',
        local: {
          state: 'running',
          mode: 'container',
          lasting: null,
          url: 'https://a.trycloudflare.com',
          error: null,
          since: 1,
        },
        dailyCheck: { routineId: 'r1', nextRunAt: 20 },
      }),
      t,
      time,
    )
    expect(lines).toEqual([
      'Not answering · HTTP 502 in 30 ms · checked t9',
      'Failing since t4',
      'Ramu is looking into it in Down: shop.example.',
      'Last production deploy t2',
      'Running on this computer at https://a.trycloudflare.com',
      'Checked every day by a routine.',
    ])
  })

  it('writes the card as text for a chat app, with each deploy check’s link', () => {
    const text = liveCardText(
      card({
        deploys: [
          {
            repoId: 'r',
            name: 'shop',
            branch: 'main',
            commit: 'abc',
            checks: [{ name: 'Vercel', state: 'success', url: 'https://vercel.com/d/1' }],
          },
        ],
      }),
      t,
      time,
    )
    expect(text.split('\n')).toEqual([
      'shop · Up',
      'https://shop.example',
      'Up · HTTP 200 in 80 ms · checked t10',
      'Vercel · Passed: https://vercel.com/d/1',
    ])
  })
})
