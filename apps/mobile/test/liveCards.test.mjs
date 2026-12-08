import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  liveActionCall,
  liveActions,
  liveCardEntries,
  liveDown,
  liveIncidentEntries,
} from '../src/runtime/liveCards.ts'

const say = (text) => text
const card = (name, fields = {}) => ({
  projectId: `p-${name}`,
  projectName: name,
  uptime: {
    enabled: true,
    address: `https://${name}.example`,
    source: 'saved',
    url: null,
    last: { at: 1, result: 'up', status: 200, ms: 50, failure: null },
    downSince: null,
    gap: null,
    incident: null,
    deployedAt: null,
  },
  incidentTitle: null,
  deploys: [],
  local: { state: 'off', mode: null, lasting: null, url: null, error: null, since: null },
  dailyCheck: null,
  autoDeploy: true,
  ...fields,
})

test('lists every host’s Live cards for Work, a down app first, or one host’s', () => {
  const down = card('shop', {
    uptime: { ...card('shop').uptime, downSince: 3, incident: { taskId: 't', openedAt: 3, fixAskedAt: null } },
  })
  const cards = { mac: [card('blog')], vps: [down, card('api')] }
  assert.deepEqual(
    liveCardEntries(cards, null).map(({ host, card }) => `${host}:${card.projectName}`),
    ['vps:shop', 'vps:api', 'mac:blog'],
  )
  assert.deepEqual(
    liveCardEntries(cards, 'mac').map(({ card }) => card.projectName),
    ['blog'],
  )
  assert.equal(liveDown(down), true)
  assert.equal(liveDown(card('blog')), false)
})

test('puts each live app that went down in Needs you, with its project for Fix it', () => {
  const notices = {
    mac: [
      { id: 'reminder:r', kind: 'reminder', taskId: '', sessionId: '', title: 'Call', body: '', at: 5 },
      {
        id: 'incident:p1',
        kind: 'incident',
        projectId: 'p1',
        taskId: 't1',
        sessionId: 's1',
        title: 'Down: shop',
        body: 'HTTP 502',
        at: 4,
      },
    ],
    vps: [
      {
        id: 'incident:p2',
        kind: 'incident',
        projectId: 'p2',
        taskId: 't2',
        sessionId: 's2',
        title: 'Down: api',
        body: '',
        at: 9,
      },
    ],
  }
  assert.deepEqual(
    liveIncidentEntries(notices, null).map(({ host, projectId }) => `${host}:${projectId}`),
    ['vps:p2', 'mac:p1'],
  )
  assert.equal(liveIncidentEntries(notices, 'mac').length, 1)
})

test('offers the card’s switches, Check it daily and Stop, each as one host call', () => {
  const running = card('shop', {
    local: { state: 'running', mode: 'container', lasting: null, url: 'https://x', error: null, since: 1 },
  })
  assert.deepEqual(
    liveActions(running, say).map((action) => action.key),
    ['watch', 'auto-deploy', 'daily', 'stop-local'],
  )
  assert.deepEqual(liveActionCall(running, 'watch'), ['deploy.setUptime', 'p-shop', false])
  assert.deepEqual(liveActionCall(running, 'auto-deploy'), ['ship.setOptions', 'p-shop', { autoDeploy: false }])
  assert.deepEqual(liveActionCall(running, 'daily'), ['deploy.checkDaily', 'p-shop'])
  assert.deepEqual(liveActionCall(running, 'stop-local'), ['deploy.localStop', 'p-shop'])
  const checked = card('blog', { dailyCheck: { routineId: 'r', nextRunAt: 2 } })
  assert.deepEqual(
    liveActions(checked, say).map((action) => action.key),
    ['watch', 'auto-deploy'],
  )
})

test('has no Live app entry in the project menu, but keeps every project’s Delivery… there', () => {
  const menu = readFileSync(new URL('../src/components/ChatActions.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(menu, /Live app|ProjectDeploy/)
  assert.match(menu, /key: 'finish-line'[\s\S]*say\('Delivery…'\)[\s\S]*<ProjectFinishLine/)
})

test('picks the finish line with one picker, in the Delivery sheet and when a project is added', () => {
  const read = (name) => readFileSync(new URL(`../src/components/${name}`, import.meta.url), 'utf8')
  for (const sheet of ['ProjectFinishLine.tsx', 'DeliveryChoice.tsx']) assert.match(read(sheet), /<FinishLinePicker/)
  // The suggestion is a tag on its own row, never a second row of the same line.
  assert.doesNotMatch(read('ProjectFinishLine.tsx'), /Suggested: \{0\}/)
  assert.match(read('FinishLinePicker.tsx'), /line === marked \?/)
})

test('lists a question’s options by group, tags the recommended one and folds the rest under More options', () => {
  const transcript = readFileSync(new URL('../src/components/Transcript.tsx', import.meta.url), 'utf8')
  assert.match(transcript, /questionOptionRows\(q\.options/)
  assert.match(transcript, /q\.recommended === option\.label \? \{ tag: say\('Recommended'\) \}/)
  assert.match(transcript, /say\('More options'\)/)
})
