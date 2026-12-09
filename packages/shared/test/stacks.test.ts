import { describe, expect, it } from 'vitest'
import { PROJECT_NAME, STACKS, STACK_IDS, commandLine } from '../src/stacks'

it('retains stack metadata for existing projects without generator recipes', () => {
  expect(Object.keys(STACKS)).toEqual(STACK_IDS)
  expect(STACKS.tauri.prerequisites).toMatch(/rustup/)
  expect(STACKS.flutter.installed).toBe(true)
  for (const stack of Object.values(STACKS)) {
    expect(stack).not.toHaveProperty('generator')
    expect(stack).not.toHaveProperty('dev')
  }
})

it('formats commands from existing project configuration', () => {
  expect(commandLine(['uv', 'add', 'fastapi[standard]', "it's here"])).toBe(`uv add fastapi[standard] 'it'\\''s here'`)
})

describe('project folder names', () => {
  it('allows simple names and rejects paths', () => {
    expect(PROJECT_NAME.test('barbershop-booking')).toBe(true)
    expect(PROJECT_NAME.test('../outside')).toBe(false)
    expect(PROJECT_NAME.test('a/b')).toBe(false)
  })
})
