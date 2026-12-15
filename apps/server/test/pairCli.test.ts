import { expect, it, vi } from 'vitest'
import { findRequest } from '../src/cli/pair'

const request = (id: string, code: string) => ({ id, name: 'Phone', address: 'account:x', code, expiresAt: 1 })

it('finds the waiting request by the code the person compared, however they typed it', () => {
  const waiting = [request('a', '123 456'), request('b', '654 321')]
  expect(findRequest(waiting, '123456').id).toBe('a')
  expect(findRequest(waiting, '654 321').id).toBe('b')
  expect(findRequest(waiting, 'b').id).toBe('b')
})

it('allows nothing for a code no request shows', () => {
  const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
    throw new Error('exit')
  })
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    expect(() => findRequest([request('a', '123 456')], '000000')).toThrow('exit')
    expect(() => findRequest([request('a', '123 456')], 'gone')).toThrow('exit')
  } finally {
    exit.mockRestore()
    error.mockRestore()
  }
})
