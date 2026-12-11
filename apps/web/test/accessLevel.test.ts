import { expect, it } from 'vitest'
import { accessModeIcon } from '../src/chat/AccessLevel'
import { LockOpen, Pencil, ShieldCheck } from '../src/icons'

it('gives each access mode a shape of its own that says what it allows', () => {
  expect(accessModeIcon).toEqual({ edits: Pencil, auto: ShieldCheck, full: LockOpen })
  expect(new Set(Object.values(accessModeIcon)).size).toBe(3)
})
