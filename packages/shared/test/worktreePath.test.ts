import { describe, expect, it } from 'vitest'
import { homePath, pathParts, worktreeBranch, worktreeMatches, worktreePath } from '@ramu/shared/workspace/worktreePath'

it('writes the home folder as ~, on a Mac and on Linux, and leaves other places whole', () => {
  expect(homePath('/Users/ana/Code/shop')).toBe('~/Code/shop')
  expect(homePath('/home/ana')).toBe('~')
  expect(homePath('/Users/Shared/shop')).toBe('/Users/Shared/shop')
  expect(homePath('/Volumes/Drive/Users/ana')).toBe('/Volumes/Drive/Users/ana')
})

describe('where a worktree is', () => {
  it('keeps the folder that tells it from the others apart from what they share', () => {
    const path = '/Volumes/Drive/.ramu/worktrees/shop/fix-the-cart/shop'
    expect(worktreePath({ path, folder: 'fix-the-cart' })).toEqual({
      start: '/Volumes/Drive/.ramu/worktrees/shop/',
      end: 'fix-the-cart/shop',
    })
  })
  it('names the one folder that holds several repositories', () => {
    expect(worktreePath({ path: '/home/ana/.ramu/worktrees/shop/fix-the-cart', folder: 'fix-the-cart' })).toEqual({
      start: '~/.ramu/worktrees/shop/',
      end: 'fix-the-cart',
    })
  })
  it('reads a Windows path, and a folder named as its repository', () => {
    expect(worktreePath({ path: 'C:\\w\\shop\\cart\\shop', folder: 'cart' })).toEqual({
      start: 'C:\\w\\shop\\',
      end: 'cart\\shop',
    })
    expect(worktreePath({ path: '/w/ramu/ramu/ramu', folder: 'ramu' })?.end).toBe('ramu/ramu')
  })
  it('is unknown from a host too old to say it', () => expect(worktreePath({})).toBeNull())
  it('has no beginning at the top of a disk', () => expect(pathParts('/shop')).toEqual({ start: '', end: '/shop' }))
})

it('says a branch only when it is not the one made from the name', () => {
  expect(worktreeBranch({ name: 'Fix the cart', branch: 'ramu/fix-the-cart' })).toBeNull()
  expect(worktreeBranch({ name: 'Fix the cart', branch: 'ana/fix-the-cart-2' })).toBeNull()
  expect(worktreeBranch({ name: 'Fix the cart', branch: 'SHOP-12' })).toEqual({ detached: false, name: 'SHOP-12' })
  expect(worktreeBranch({ name: 'Fix the cart', branch: 'ramu/fix-the-cart', detached: true })).toEqual({
    detached: true,
  })
  expect(worktreeBranch({ name: 'Not set up yet' })).toBeNull()
})

it('finds a worktree by its name, branch or path, in any case', () => {
  const worktree = { name: 'Fix quote popup', branch: 'ramu/quote-popup', path: '/Users/ana/work/shop' }
  for (const query of ['QUOTE', 'ramu/quote', 'work/shop', '~/work', ' Users/ana ', ''])
    expect(worktreeMatches(worktree, query)).toBe(true)
  expect(worktreeMatches(worktree, 'billing')).toBe(false)
  expect(worktreeMatches({ name: 'No branch yet' }, 'ramu/')).toBe(false)
})
