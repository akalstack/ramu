import { describe, expect, it } from 'vitest'
import {
  applyInlineUi,
  inlineUiActionMessage,
  latestSurfaces,
  parseInlineUiActionMessage,
  readPointer,
  writePointer,
  type InlineSurface,
} from '../src/chat/inlineUi'
import {
  checkComponent,
  childrenOf,
  evaluate,
  formatDate,
  imageUrl,
  pressButton,
  textStyle,
  toneOf,
  type InlineUiPressable,
  type InlineUiScope,
} from '../src/chat/inlineUiRuntime'
import { inlineUiChannelCard } from '../src/chat/inlineUiText'

const form = [
  {
    version: '1.0',
    createSurface: {
      surfaceId: 'signup',
      catalogId: 'getramu.dev:inline/v1',
      components: [
        { id: 'root', component: 'Column', children: ['email', 'submit'] },
        { id: 'email', component: 'TextField', label: 'Email', value: { '@path': '/form/email' } },
        { id: 'submit_label', component: 'Text', text: 'Send' },
        {
          id: 'submit',
          component: 'Button',
          child: 'submit_label',
          variant: 'primary',
          action: {
            event: {
              name: 'submit',
              userMessage: { '@call': 'formatString', args: { value: 'Signed up ${/form/email}' } },
              context: { email: { '@path': '/form/email' }, plan: 'pro' },
            },
          },
          '@checks': [
            { condition: { '@call': 'email', args: { value: { '@path': '/form/email' } } }, message: 'Enter an email' },
          ],
        },
      ],
      dataModel: { form: { email: '' } },
    },
  },
]

const created = (): InlineSurface => {
  const result = applyInlineUi(new Map(), form)
  if (!result.ok) throw new Error(result.error)
  return result.surfaces[0]!
}
const scope = (model: Record<string, unknown>, extra: Partial<InlineUiScope> = {}): InlineUiScope => ({
  model,
  base: [],
  locale: 'en-US',
  ...extra,
})
const button = (surface: InlineSurface) => {
  const found = surface.components.find((c) => c.id === 'submit')
  if (found?.component !== 'Button') throw new Error('no button')
  return found
}

describe('applyInlineUi', () => {
  it('creates a card and changes it with later messages', () => {
    const surface = created()
    expect(surface.revision).toBe(1)
    const result = applyInlineUi(new Map([[surface.surfaceId, surface]]), [
      { version: '1.0', updateDataModel: { surfaceId: 'signup', path: '/form/email', value: 'a@b.co' } },
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 'signup',
          components: [{ id: 'submit_label', component: 'Text', text: 'Done' }],
        },
      },
    ])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const [next] = result.surfaces
    expect(next!.revision).toBe(2)
    expect(next!.dataModel).toEqual({ form: { email: 'a@b.co' } })
    expect(next!.components.find((c) => c.id === 'submit_label')).toMatchObject({ text: 'Done' })
  })

  it('rejects a batch that would leave a card broken, keeping nothing from it', () => {
    const missingRoot = applyInlineUi(new Map(), [
      { version: '1.0', createSurface: { surfaceId: 'a', components: [{ id: 'x', component: 'Text', text: 'hi' }] } },
    ])
    expect(missingRoot).toMatchObject({ ok: false, error: expect.stringContaining('"root"') })
    const dangling = applyInlineUi(new Map(), [
      {
        version: '1.0',
        createSurface: { surfaceId: 'a', components: [{ id: 'root', component: 'Card', child: 'gone' }] },
      },
    ])
    expect(dangling).toMatchObject({ ok: false, error: expect.stringContaining('"gone"') })
    const cycle = applyInlineUi(new Map(), [
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'a',
          components: [
            { id: 'root', component: 'Card', child: 'inner' },
            { id: 'inner', component: 'Column', children: ['root'] },
          ],
        },
      },
    ])
    expect(cycle).toMatchObject({ ok: false, error: expect.stringContaining('contains itself') })
  })

  it('refuses parts Ramu does not draw and catalogs it does not know', () => {
    const video = applyInlineUi(new Map(), [
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'a',
          components: [{ id: 'root', component: 'Video', url: 'https://x.test/a.mp4' }],
        },
      },
    ])
    expect(video.ok).toBe(false)
    const catalog = applyInlineUi(new Map(), [
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'a',
          catalogId: 'example.com:other',
          components: [{ id: 'root', component: 'Text', text: 'hi' }],
        },
      },
    ])
    expect(catalog).toMatchObject({ ok: false, error: expect.stringContaining('catalogId') })
  })

  it('needs createSurface before updates and a new id for a new card', () => {
    expect(
      applyInlineUi(new Map(), [{ version: '1.0', updateDataModel: { surfaceId: 'nope', value: {} } }]),
    ).toMatchObject({ ok: false, error: expect.stringContaining('createSurface') })
    const surface = created()
    expect(applyInlineUi(new Map([['signup', surface]]), form)).toMatchObject({
      ok: false,
      error: expect.stringContaining('already exists'),
    })
  })

  it('deletes a card, and the newest event per card wins', () => {
    const surface = created()
    const result = applyInlineUi(new Map([['signup', surface]]), [
      { version: '1.0', deleteSurface: { surfaceId: 'signup' } },
    ])
    expect(result).toMatchObject({ ok: true, surfaces: [{ deleted: true, revision: 2 }] })
    if (!result.ok) return
    const latest = latestSurfaces([
      { kind: 'inline-ui', surface },
      { kind: 'text' },
      { kind: 'inline-ui', surface: result.surfaces[0]! },
    ])
    expect(latest.get('signup')?.deleted).toBe(true)
  })
})

const booking = (catalogId: string) => [
  {
    version: '1.0',
    createSurface: {
      surfaceId: 'hotel',
      catalogId,
      components: [
        { id: 'root', component: 'Column', children: ['title', 'status', 'checkin', 'warn', 'options', 'cancel'] },
        { id: 'title', component: 'Text', text: 'Book Hotel Mulia', variant: 'title' },
        { id: 'status', component: 'Badge', text: 'Held 10 min', tone: 'warning' },
        { id: 'checkin', component: 'Detail', label: 'Check-in', value: 'Fri 12 Dec', icon: 'hotel' },
        { id: 'warn', component: 'Notice', text: 'Not refundable', tone: 'danger' },
        { id: 'options', component: 'List', children: { componentId: 'option', path: '/rooms' } },
        {
          id: 'option',
          component: 'Item',
          title: { '@path': 'name' },
          image: { '@path': 'photo' },
          badge: { '@path': 'state' },
          badgeTone: { '@path': 'tone' },
          action: { event: { name: 'choose', context: { room: { '@path': 'id' } } } },
        },
        { id: 'cancel_label', component: 'Text', text: 'Cancel' },
        {
          id: 'cancel',
          component: 'Button',
          child: 'cancel_label',
          variant: 'danger',
          action: { event: { name: 'x' } },
        },
      ],
      dataModel: {
        rooms: [{ id: 'r1', name: 'Deluxe', photo: 'https://x.test/r1.jpg', state: 'Best', tone: 'success' }],
      },
    },
  },
]

describe('errand parts', () => {
  it('draws badges, notices, details, items and a danger button in Ramu’s catalog only', () => {
    expect(applyInlineUi(new Map(), booking('getramu.dev:inline/v1')).ok).toBe(true)
    const basic = applyInlineUi(new Map(), booking('https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json'))
    expect(basic).toMatchObject({ ok: false, error: expect.stringContaining("Ramu's catalog only") })
  })

  it('accepts every basic icon, svg paths and pictures in A2UI’s basic catalog', () => {
    const result = applyInlineUi(new Map(), [
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'basic',
          catalogId: 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json',
          components: [
            { id: 'root', component: 'Row', children: ['a', 'b', 'c'] },
            { id: 'a', component: 'Icon', name: 'volumeUp' },
            { id: 'b', component: 'Icon', name: { svgPath: 'M0 0L10 10' } },
            { id: 'c', component: 'Image', url: 'https://x.test/a.png', variant: 'avatar' },
          ],
        },
      },
    ])
    expect(result.ok).toBe(true)
  })

  it('presses an item row with its own context, and an item without an action does nothing', () => {
    const result = applyInlineUi(new Map(), booking('getramu.dev:inline/v1'))
    if (!result.ok) throw new Error(result.error)
    const surface = result.surfaces[0]!
    const item = surface.components.find((c) => c.id === 'option') as InlineUiPressable
    const [row] = childrenOf({ componentId: 'option', path: '/rooms' }, scope(surface.dataModel))
    const rowScope = scope(surface.dataModel, { base: row!.base, index: row!.index })
    expect(pressButton(surface, item, rowScope, new Date(0))).toMatchObject({
      kind: 'event',
      action: { name: 'choose', sourceComponentId: 'option', context: { room: 'r1' } },
    })
    expect(toneOf(item.component === 'Item' ? item.badgeTone : undefined, rowScope)).toBe('success')
    expect(pressButton(surface, { ...item, action: undefined } as InlineUiPressable, rowScope)).toEqual({
      kind: 'none',
    })
  })

  it('shows pictures from https only and reads old heading variants as title and subtitle', () => {
    expect(imageUrl('https://x.test/a.png')).toBe('https://x.test/a.png')
    expect(imageUrl('http://x.test/a.png')).toBeNull()
    expect(imageUrl('file:///etc/passwd')).toBeNull()
    expect(imageUrl('data:image/png;base64,AAAA')).toBeNull()
    expect([textStyle('h2'), textStyle('h5'), textStyle('caption'), textStyle(undefined)]).toEqual([
      'title',
      'subtitle',
      'caption',
      'body',
    ])
    expect(toneOf('loud', scope({}))).toBe('neutral')
  })
})

describe('pointers', () => {
  it('writes copies, deletes with null and ignores prototype keys', () => {
    const model = { a: { b: 1 } }
    const next = writePointer(model, ['a', 'c'], 2)
    expect(model).toEqual({ a: { b: 1 } })
    expect(next).toEqual({ a: { b: 1, c: 2 } })
    expect(writePointer(next, ['a', 'b'], null)).toEqual({ a: { c: 2 } })
    expect(writePointer({}, ['__proto__', 'polluted'], true)).toEqual({})
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(readPointer({ list: ['x', 'y'] }, ['list', '1'])).toBe('y')
  })
})

describe('runtime', () => {
  it('keeps a button disabled until its checks pass, then sends the resolved action', () => {
    const surface = created()
    expect(checkComponent(button(surface), scope({ form: { email: 'nope' } }))).toEqual({
      valid: false,
      message: 'Enter an email',
    })
    expect(pressButton(surface, button(surface), scope({ form: { email: 'nope' } }))).toEqual({ kind: 'none' })
    const outcome = pressButton(surface, button(surface), scope({ form: { email: 'a@b.co' } }), new Date(0))
    expect(outcome).toEqual({
      kind: 'event',
      action: {
        name: 'submit',
        surfaceId: 'signup',
        sourceComponentId: 'submit',
        timestamp: '1970-01-01T00:00:00.000Z',
        context: { email: 'a@b.co', plan: 'pro' },
        userMessage: 'Signed up a@b.co',
      },
    })
  })

  it('opens only web links from a button', () => {
    const surface = created()
    const linkButton = (url: string) => ({
      ...button(surface),
      '@checks': undefined,
      action: { functionCall: { '@call': 'openUrl', args: { url } } },
    })
    expect(pressButton(surface, linkButton('https://getramu.dev'), scope({}))).toEqual({
      kind: 'open',
      url: 'https://getramu.dev/',
    })
    expect(pressButton(surface, linkButton('javascript:alert(1)'), scope({}))).toEqual({ kind: 'none' })
    expect(pressButton(surface, linkButton('file:///etc/passwd'), scope({}))).toEqual({ kind: 'none' })
  })

  it('repeats a template over a list with relative paths and @index', () => {
    const model = { people: [{ name: 'Ayu' }, { name: 'Bo' }] }
    const children = childrenOf({ componentId: 'row', path: '/people' }, scope(model))
    expect(children.map((child) => child.key)).toEqual(['row:0', 'row:1'])
    const second = scope(model, { base: children[1]!.base, index: children[1]!.index })
    expect(evaluate({ '@path': 'name' }, second)).toBe('Bo')
    expect(evaluate({ '@call': '@index', args: { offset: 1 } }, second)).toBe(2)
    expect(evaluate({ '@call': 'formatString', args: { value: '${name} \\${x}' } }, second)).toBe('Bo ${x}')
  })

  it('formats numbers, plurals and dates in the reader’s language', () => {
    const s = scope({ n: 1234.5, count: 1 })
    expect(evaluate({ '@call': 'formatNumber', args: { value: { '@path': '/n' }, decimals: 1 } }, s)).toBe('1,234.5')
    expect(evaluate({ '@call': 'formatCurrency', args: { value: 3, currency: 'USD' } }, s)).toBe('$3.00')
    expect(
      evaluate({ '@call': 'pluralize', args: { value: { '@path': '/count' }, one: 'file', other: 'files' } }, s),
    ).toBe('file')
    expect(formatDate(new Date(2026, 0, 16, 14, 30), "MMM dd, yyyy 'at' h:mm a", 'en-US')).toBe(
      'Jan 16, 2026 at 2:30 PM',
    )
    expect(formatDate('not a date', 'yyyy', 'en-US')).toBe('')
  })
})

describe('action messages', () => {
  it('carry the A2UI action to the agent and read back as what the person did', () => {
    const text = inlineUiActionMessage({
      name: 'submit',
      surfaceId: 'signup',
      sourceComponentId: 'submit',
      timestamp: '1970-01-01T00:00:00.000Z',
      context: { email: 'a@b.co' },
      userMessage: 'Signed up',
    })
    expect(text).toContain('"version":"1.0"')
    expect(text).toContain('"context":{"email":"a@b.co"}')
    expect(parseInlineUiActionMessage(text)).toEqual({ surfaceId: 'signup', summary: 'Signed up' })
    expect(parseInlineUiActionMessage('hello')).toBeNull()
  })
})

describe('totals', () => {
  it('sum and count a list in the data model, and a thread card cannot save records', () => {
    const s = scope({ spend: [{ id: 'r1', amount: 4 }, { id: 'r2', amount: '6' }, { id: 'r3' }] })
    expect(evaluate({ '@call': 'sum', args: { values: { '@path': '/spend' }, field: 'amount' } }, s)).toBe(10)
    expect(evaluate({ '@call': 'count', args: { values: { '@path': '/spend' } } }, s)).toBe(3)
    const saving = [
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'log',
          components: [
            { id: 'root', component: 'Column', children: ['go'] },
            { id: 'go_label', component: 'Text', text: 'Save' },
            {
              id: 'go',
              component: 'Button',
              child: 'go_label',
              action: { functionCall: { '@call': 'addRecord', args: { collection: 'spend' } } },
            },
          ],
        },
      },
    ]
    expect(applyInlineUi(new Map(), saving).ok).toBe(false)
  })
})

describe('channel cards', () => {
  it('write a card as plain text with one choice per action, resolved against its own values', () => {
    const result = applyInlineUi(new Map(), booking('getramu.dev:inline/v1'))
    if (!result.ok) throw new Error(result.error)
    const card = inlineUiChannelCard(result.surfaces[0]!, 'en-US', (text, values) =>
      text.replace('{0}', String(values?.[0] ?? '')),
    )
    expect(card.text).toBe(
      ['Book Hotel Mulia', '[Held 10 min]', 'Check-in: Fri 12 Dec', '⛔ Not refundable', '• Deluxe [Best]'].join('\n'),
    )
    expect(card.choices.map((choice) => [choice.label, choice.action.name, choice.action.context])).toEqual([
      ['Deluxe', 'choose', { room: 'r1' }],
      ['Cancel', 'x', {}],
    ])
    expect(card.more).toBe(0)
  })

  it('offers at most five choices, leaves out failing checks and says how many more are in Ramu', () => {
    const rows = Array.from({ length: 7 }, (_, index) => ({ id: `m${index}`, from: `Sender ${index}` }))
    const result = applyInlineUi(new Map(), [
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'inbox',
          components: [
            { id: 'root', component: 'Column', children: ['list', 'send'] },
            { id: 'list', component: 'List', children: { componentId: 'row', path: '/mail' } },
            {
              id: 'row',
              component: 'Item',
              title: { '@path': 'from' },
              action: { event: { name: 'open', context: { id: { '@path': 'id' } } } },
            },
            { id: 'send_label', component: 'Text', text: 'Send' },
            {
              id: 'send',
              component: 'Button',
              child: 'send_label',
              action: { event: { name: 'send' } },
              '@checks': [{ condition: { '@call': 'required', args: { value: { '@path': '/to' } } } }],
            },
          ],
          dataModel: { mail: rows, to: '' },
        },
      },
    ])
    if (!result.ok) throw new Error(result.error)
    const card = inlineUiChannelCard(result.surfaces[0]!, 'en-US', (text, values) =>
      text.replace('{0}', String(values?.[0] ?? '')),
    )
    expect(card.choices).toHaveLength(5)
    expect(card.choices[4]!.action.context).toEqual({ id: 'm4' })
    expect(card.more).toBe(2)
    expect(card.text.endsWith('2 more in Ramu.')).toBe(true)
    expect(card.choices.some((choice) => choice.action.name === 'send')).toBe(false)
  })
})
