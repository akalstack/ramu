import { test } from 'node:test'
import assert from 'node:assert/strict'
import { childPath, repositoryCloneUrl } from '../src/runtime/cloneRepository.ts'

test('a clone lands beside the folder in view, with the separator the host writes', () => {
  assert.equal(childPath('/Users/me/code', 'ramu'), '/Users/me/code/ramu')
  assert.equal(childPath('/', 'ramu'), '/ramu')
  assert.equal(childPath('C:\\Users\\me', 'ramu'), 'C:\\Users\\me\\ramu')
})

test("a pull request's repository clones from the address the host's account lists, else its service's", () => {
  const found = [{ fullName: 'Acme/Web', cloneUrl: 'https://github.com/Acme/Web.git' }]
  assert.equal(repositoryCloneUrl('acme/web', found), 'https://github.com/Acme/Web.git')
  assert.equal(repositoryCloneUrl('acme/api', found, 'git.acme.dev'), 'https://git.acme.dev/acme/api.git')
  assert.equal(repositoryCloneUrl('acme/api', [], 'evil.dev/x?'), 'https://github.com/acme/api.git')
})

test("a repository on Azure DevOps clones from its service's own address, which a host name alone cannot build", () => {
  const azure = 'https://dev.azure.com/acme/Web%20Platform/_git/site'
  assert.equal(repositoryCloneUrl('acme/Web Platform/site', [], 'dev.azure.com', azure), azure)
  // The host's own listing still wins, and only an HTTPS address is taken.
  const found = [{ fullName: 'acme/Web Platform/site', cloneUrl: 'git@ssh.dev.azure.com:v3/acme/Web%20Platform/site' }]
  assert.equal(repositoryCloneUrl('acme/Web Platform/site', found, 'dev.azure.com', azure), found[0].cloneUrl)
  assert.equal(repositoryCloneUrl('acme/api', [], 'git.acme.dev', 'file:///etc'), 'https://git.acme.dev/acme/api.git')
})
