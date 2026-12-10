import { expect, it } from 'vitest'
import { ContentDocuments, MAX_CONTENT_DOCUMENT } from '../src/main/contentDocuments'
it('serves only bounded mounted documents with their own restrictive response policy', async () => {
  const documents = new ContentDocuments()
  const url = documents.mount('<p>Saved</p>')
  expect(url).toMatch(/^ramu-content:\/\/[\w-]+\/[\w-]+$/)
  const response = documents.response(url)
  expect(await response.text()).toBe('<p>Saved</p>')
  expect(response.headers.get('content-security-policy')).toContain('sandbox allow-scripts allow-same-origin')
  const policy = response.headers.get('content-security-policy')!
  // Remote https libraries and data load; frames, plugins, forms and plain http do not.
  for (const directive of [
    'connect-src https:',
    'script-src',
    "frame-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
  ])
    expect(policy).toContain(directive)
  expect(policy).not.toMatch(/http:(?!\/)|\*/)
  expect(documents.response(url + '?path=/etc/passwd').status).toBe(404)
  documents.release(url)
  expect(documents.response(url).status).toBe(404)
  expect(() => documents.mount('a'.repeat(MAX_CONTENT_DOCUMENT + 1))).toThrow('Invalid')
  for (let n = 0; n < 4; n++) documents.mount('document')
  expect(() => documents.mount('fifth')).toThrow('Too many')
  documents.clear()
  expect(() => documents.mount('again')).not.toThrow()
})

it("keeps an artifact on one origin of its own, so the browser's storage lasts between openings", () => {
  const documents = new ContentDocuments()
  const first = new URL(documents.mount('<p>a</p>', 'Artifact-1'))
  const again = new URL(documents.mount('<p>a</p>', 'artifact-1'))
  const other = new URL(documents.mount('<p>b</p>', 'artifact-2'))
  expect(first.host).toBe('artifact-1')
  expect(again.host).toBe(first.host)
  expect(again.href).not.toBe(first.href)
  expect(other.host).not.toBe(first.host)
  // A name that is not a plain host name gets a throwaway origin instead.
  expect(new URL(documents.mount('<p>c</p>', 'evil.example/x')).host).not.toContain('evil')
})
