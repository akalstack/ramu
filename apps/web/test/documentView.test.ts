// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const { OfficeError } = await import('../src/documents/officeArchive')
const { readDelimited } = await import('../src/documents/workbook')
// The reader itself, without the thread it runs on in the app.
vi.mock('../src/documents/readOffice', () => ({
  readOffice: async (_job: string, bytes: Uint8Array) => {
    if (!bytes.length) throw new OfficeError('broken')
    return { book: readDelimited(bytes) }
  },
}))
globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
} as unknown as typeof ResizeObserver
import { DocumentView } from '../src/documents/DocumentView'
import { readFileBytes } from '../src/documents/fileBytes'
import { frozenThatFit, indexAt, layoutSheet, rangeIn } from '../src/documents/sheetLayout'
import { MEDIA_CHUNK_BYTES } from '@ramu/shared/mediaFile'

// Loaded ahead, so the first test does not wait on it.
await import('../src/documents/SheetViewer')

let root: ReturnType<typeof createRoot> | undefined
afterEach(() => {
  act(() => root?.unmount())
  document.body.innerHTML = ''
})

describe('a table in the document view', () => {
  const element = () => document.body.firstElementChild!
  const draw = async (text: string, revision: number) => {
    if (!revision) {
      document.body.append(document.createElement('div'))
      root = createRoot(element())
    }
    await act(async () =>
      root!.render(
        createElement(DocumentView, {
          id: 'a.csv',
          kind: 'table',
          name: 'a.csv',
          revision,
          load: async () => new TextEncoder().encode(text),
          onError: () => {},
        }),
      ),
    )
    await vi.waitFor(() => expect(element().textContent).not.toContain('Loading'))
    await act(async () => {})
  }
  it('shows cells, follows a change and keeps the last good copy when one cannot be read', async () => {
    await draw('Region,Parcels\nJakarta,12', 0)
    await vi.waitFor(() =>
      expect([...element().querySelectorAll('[role=gridcell]')].map((cell) => cell.textContent)).toEqual([
        'Region',
        'Parcels',
        'Jakarta',
        '12',
      ]),
    )
    await draw('Region\nBandung', 1)
    await vi.waitFor(() => expect(element().textContent).toContain('Bandung'))
    await draw('', 2)
    await vi.waitFor(() => expect(element().querySelector('[role=status]')!.textContent).toContain('changed'))
    expect(element().textContent).toContain('Bandung')
  })
  it('says plainly when a file cannot be read at all', async () => {
    await draw('', 0)
    await vi.waitFor(() => expect(element().textContent).toContain('This file couldn’t be shown'))
  })
})

describe('reading a file in parts', () => {
  const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
  const file = new Uint8Array(MEDIA_CHUNK_BYTES * 2 + 5).map((_, at) => at % 251)
  const partOf = (bytes: Uint8Array, offset: number) => ({
    data: base64(bytes.subarray(offset, offset + MEDIA_CHUNK_BYTES)),
    size: bytes.length,
  })
  const signal = new AbortController().signal
  it('puts the parts together', async () => {
    const bytes = await readFileBytes(async (offset) => partOf(file, offset), { signal })
    expect(Buffer.compare(bytes, file)).toBe(0)
  })
  it('starts again when the file changes on the way', async () => {
    const longer = new Uint8Array(file.length + 10)
    let calls = 0
    const bytes = await readFileBytes(async (offset) => partOf(calls++ ? longer : file, offset), { signal })
    expect(bytes.length).toBe(longer.length)
  })
  it('reads it whole from a host without parts, and refuses one that is too large', async () => {
    const old = () => Promise.reject(new Error('Unknown method files.chunk'))
    const whole = async () => ({ url: `data:application/pdf;base64,${base64(new Uint8Array([1, 2]))}` })
    expect([...(await readFileBytes(old, { signal, whole }))]).toEqual([1, 2])
    await expect(readFileBytes(old, { signal })).rejects.toThrow('Unknown method')
    await expect(readFileBytes(async () => ({ data: '', size: 2 ** 30 }), { signal })).rejects.toThrow('larger than')
  })
})

describe('sheet layout', () => {
  const sheet = readDelimited(new TextEncoder().encode('a\n'.repeat(1000))).sheets[0]!
  it('finds the rows in view, with hidden ones taking no room', () => {
    const { tops } = layoutSheet({ ...sheet, heights: new Map([[1, 0]]) })
    expect([tops[1], tops[2], tops[3]]).toEqual([24, 24, 48])
    expect(indexAt(tops, 24)).toBe(2)
    expect(rangeIn(tops, 240, 480, 0, 2)).toEqual([9, 24])
  })
  it('lets fixed rows scroll when they would fill the view', () => {
    const { tops } = layoutSheet(sheet)
    expect(frozenThatFit(tops, 2, 400)).toBe(2)
    expect(frozenThatFit(tops, 40, 400)).toBe(0)
  })
})
