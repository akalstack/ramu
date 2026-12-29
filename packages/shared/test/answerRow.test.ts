import { describe, expect, it, vi } from 'vitest'
import {
  actionLook,
  actionOpened,
  actionProgress,
  actionRequest,
  actionRowFits,
  answersFitRow,
  labelsFitRow,
  sendAction,
} from '../src/chat/answerRow'
import type { AgentQuestion } from '../src/types/agent'

const ask = (labels: string[], more: Partial<AgentQuestion> = {}): AgentQuestion => ({
  id: 'q',
  question: 'Which one?',
  header: '',
  multiSelect: false,
  options: labels.map((label) => ({ label, description: '' })),
  ...more,
})
const signIn = ask(['Done', "I can't"], { open: { kind: 'browser', tabId: 'tab', label: 'Open sign-in' } })

describe('a request to act', () => {
  it('is one question with a place to go, and its answers are the words the agent reads', () => {
    expect(actionRequest('s', 'r', [signIn])).toEqual({
      sessionId: 's',
      requestId: 'r',
      place: { kind: 'browser', tabId: 'tab', label: 'Open sign-in' },
      key: 'q',
      answers: ['Done', "I can't"],
    })
    expect(actionRequest('s', 'r', [ask(['Yes', 'No'])])).toBeNull()
    expect(actionRequest('s', 'r', [signIn, signIn])).toBeNull()
  })

  it('stands out on the place, then on Done once the place was opened; I can’t stays quiet', () => {
    expect([actionLook('Done', false), actionLook("I can't", false)]).toEqual(['plain', 'quiet'])
    expect([actionLook('Done', true), actionLook("I can't", true)]).toEqual(['main', 'quiet'])
    expect(actionProgress('opened').opened).toBe(false)
    actionOpened('opened')
    expect(actionProgress('opened').opened).toBe(true)
  })

  it('sends one answer however often it is tapped, also after it arrived', async () => {
    let arrive = () => {}
    const send = vi.fn(() => new Promise<void>((resolve) => (arrive = resolve)))
    const first = sendAction('twice', 'Done', send)
    void sendAction('twice', 'Done', send)
    void sendAction('twice', "I can't", send)
    expect(actionProgress('twice').sending).toBe('Done')
    arrive()
    await first
    await sendAction('twice', 'Done', send)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('says why an answer failed and takes it again', async () => {
    await sendAction('fails', 'Done', () => Promise.reject(new Error('The host is offline.')))
    expect(actionProgress('fails')).toMatchObject({ sending: null, error: 'The host is offline.' })
    const send = vi.fn(async () => {})
    await sendAction('fails', 'Done', send)
    expect(send).toHaveBeenCalledTimes(1)
    expect(actionProgress('fails').error).toBeNull()
  })

  it('keeps one row in English and Indonesian, and gives the answers their own at the largest text', () => {
    expect(actionRowFits(['Done', "I can't"])).toBe(true)
    expect(actionRowFits(['Selesai', 'Tidak bisa'])).toBe(true)
    expect(actionRowFits(['Selesai', 'Tidak bisa'], 2)).toBe(false)
  })
})

describe('answers side by side', () => {
  it('takes two or three short ones, the recommended mark counted', () => {
    expect(answersFitRow([ask(['Approved', "I can't now"])])).toBe(true)
    expect(answersFitRow([ask(['Approved', "I can't now"], { recommended: 'Approved' })])).toBe(true)
    expect(answersFitRow([ask(['Yes', 'No', 'Later'])])).toBe(true)
    expect(answersFitRow([ask(['Approved', "I can't now"])], 2)).toBe(false)
  })

  it('leaves every other question as a list', () => {
    const described = ask(['Yes', 'No'])
    described.options[0]!.description = 'Publishes it now.'
    for (const questions of [
      [described],
      [ask(['Only'])],
      [ask(['A', 'B', 'C', 'D'])],
      [ask(['Yes', 'No'], { multiSelect: true })],
      [ask(['Build both apps now', 'Wait until the tests pass'])],
      [ask(['Yes', 'No']), ask(['Yes', 'No'])],
      [signIn],
    ])
      expect(answersFitRow(questions)).toBe(false)
  })
})

describe('the choices of a form field', () => {
  it('stand side by side when there are two or three short ones', () => {
    expect(labelsFitRow(['Yes', 'No'])).toBe(true)
    expect(labelsFitRow(['Yes'])).toBe(false)
    expect(labelsFitRow(['One', 'Two', 'Three', 'Four'])).toBe(false)
    expect(labelsFitRow(['Only this repository', 'Every repository on this host'])).toBe(false)
    expect(labelsFitRow(['Yes, always', 'Not this time'], 2)).toBe(false)
  })
})
