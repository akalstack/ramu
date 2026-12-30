import { REPO } from './repo.ts'

/** A page of the guide, or another document that describes the app, as it was in a released version. */
export const documentAt = (version: string, path: string) => `${REPO}/blob/v${version}/${path}`

// CONTRIBUTING.md and SECURITY.md are left out: they are about the repository as it is now.
const DESCRIBES_THE_APP = new RegExp(`${REPO.replaceAll('.', '\\.')}/blob/main/((?:docs|apps/mobile)/)`, 'g')

/** Points links to the documents on main, as the docs pages are written, at the released version's. */
export const linksAt = (version: string, html: string) =>
  html.replace(DESCRIBES_THE_APP, (_, path: string) => documentAt(version, path))
