// The App Store's pictures of the iPhone and iPad app, which stay as they were in each new version until someone
// changes them:
//
//   node scripts/release/app-store-pictures.mjs                   # compares the newest version's with the live one's
//   node scripts/release/app-store-pictures.mjs upload <folder>   # puts store.mjs's store folder on the newest version
//
// It needs APPLE_API_KEY_ID, APPLE_API_ISSUER and APPLE_API_KEY_P8, the key itself. It never takes a version out of
// review or submits one. See docs/contributing/pictures.md.
import { createHash, sign } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const API = 'https://api.appstoreconnect.apple.com/v1'
const BUNDLE_ID = 'com.akalstack.ramu'
/** The most pictures Apple takes in a set. */
const MOST = 10
/** Apple's name for each set, and store.mjs's folder for it. */
const SETS = { APP_IPHONE_67: 'app-store-iphone', APP_IPAD_PRO_3GEN_129: 'app-store-ipad' }
const EDITABLE = ['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY']

const md5 = (bytes) => createHash('md5').update(bytes).digest('hex')

/**
 * The steps that replace a set's pictures. New ones go up before old ones go, as many at a time as the set has room for.
 * A full set first gives up one picture.
 */
export function swapSteps(old, fresh, most = MOST) {
  const steps = []
  const left = [...old]
  const waiting = [...fresh]
  let count = old.length
  while (waiting.length || left.length) {
    const upload = waiting.splice(0, most - count)
    count += upload.length
    // Each round removes as many as it added; the last one removes whatever is left.
    const remove = left.splice(0, waiting.length ? Math.max(upload.length, 1) : left.length)
    count -= remove.length
    steps.push({ upload, remove })
  }
  return steps
}

/** The sets whose pictures are exactly the live version's, in the same order. */
export function unchangedSets(newest, live) {
  return Object.keys(newest).filter((name) => newest[name].length && String(newest[name]) === String(live[name]))
}

const base64url = (value) => Buffer.from(value).toString('base64url')
function token() {
  const { APPLE_API_KEY_ID: kid, APPLE_API_ISSUER: iss, APPLE_API_KEY_P8: key } = process.env
  if (!kid || !iss || !key) throw new Error('Set APPLE_API_KEY_ID, APPLE_API_ISSUER and APPLE_API_KEY_P8.')
  const now = Math.floor(Date.now() / 1000)
  const body = [
    { alg: 'ES256', kid, typ: 'JWT' },
    { iss: iss.trim(), iat: now, exp: now + 600, aud: 'appstoreconnect-v1' },
  ]
    .map((part) => base64url(JSON.stringify(part)))
    .join('.')
  return `${body}.${sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
}

async function api(path, method = 'GET', data) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' },
    ...(data ? { body: JSON.stringify({ data }) } : {}),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`)
  return text ? JSON.parse(text) : undefined
}

async function versions() {
  const [app] = (await api(`/apps?filter[bundleId]=${BUNDLE_ID}`)).data
  const all = (await api(`/apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=10`)).data
  return { newest: all[0], live: all.find(({ attributes }) => attributes.appVersionState === 'READY_FOR_DISTRIBUTION') }
}

/** Every set of a version by language and size, such as `id/APP_IPHONE_67`, with its pictures in order. */
async function sets(version) {
  const found = {}
  for (const { id, attributes } of (await api(`/appStoreVersions/${version.id}/appStoreVersionLocalizations`)).data) {
    for (const set of (await api(`/appStoreVersionLocalizations/${id}/appScreenshotSets`)).data) {
      const pictures = (await api(`/appScreenshotSets/${set.id}/appScreenshots`)).data
      found[`${attributes.locale}/${set.attributes.screenshotDisplayType}`] = { id: set.id, pictures }
    }
  }
  return found
}
const checksums = (all) =>
  Object.fromEntries(
    Object.entries(all).map(([name, { pictures }]) => [
      name,
      pictures.map(({ attributes }) => attributes.sourceFileChecksum),
    ]),
  )

async function upload(setId, { name, bytes }) {
  const picture = (
    await api('/appScreenshots', 'POST', {
      type: 'appScreenshots',
      attributes: { fileName: name, fileSize: bytes.length },
      relationships: { appScreenshotSet: { data: { type: 'appScreenshotSets', id: setId } } },
    })
  ).data
  for (const { method, url, offset, length, requestHeaders } of picture.attributes.uploadOperations) {
    const headers = Object.fromEntries(requestHeaders.map((header) => [header.name, header.value]))
    const response = await fetch(url, { method, headers, body: bytes.subarray(offset, offset + length) })
    if (!response.ok) throw new Error(`Uploading ${name}: ${response.status}`)
  }
  await api(`/appScreenshots/${picture.id}`, 'PATCH', {
    type: 'appScreenshots',
    id: picture.id,
    attributes: { uploaded: true, sourceFileChecksum: md5(bytes) },
  })
  return picture.id
}

async function complete(id) {
  for (let tries = 0; tries < 60; tries++) {
    const { state, errors } = (await api(`/appScreenshots/${id}`)).data.attributes.assetDeliveryState
    if (state === 'COMPLETE') return
    if (state === 'FAILED') throw new Error(`Apple refused a picture: ${JSON.stringify(errors)}`)
    await setTimeout(5000)
  }
  throw new Error('Apple is still working on a picture after five minutes.')
}

async function replace(set, fresh) {
  const ids = []
  for (const step of swapSteps(set.pictures, fresh)) {
    const added = await Promise.all(step.upload.map((picture) => upload(set.id, picture)))
    await Promise.all(added.map(complete))
    ids.push(...added)
    for (const { id } of step.remove) await api(`/appScreenshots/${id}`, 'DELETE')
  }
  const order = ids.map((id) => ({ type: 'appScreenshots', id }))
  await api(`/appScreenshotSets/${set.id}/relationships/appScreenshots`, 'PATCH', order)
}

async function main([command, folder]) {
  const { newest, live } = await versions()
  const name = `${newest.attributes.versionString} (${newest.attributes.appVersionState})`
  const current = await sets(newest)
  if (command === 'upload') {
    if (!EDITABLE.includes(newest.attributes.appVersionState)) throw new Error(`${name} can't be edited.`)
    const work = Object.entries(current).flatMap(([key, set]) => {
      const [language, size] = key.split('/')
      const from = join(resolve(folder), language, SETS[size] ?? '')
      if (!SETS[size] || !existsSync(from)) return []
      const files = readdirSync(from).filter((file) => file.endsWith('.png'))
      return [{ key, set, fresh: files.sort().map((file) => ({ name: file, bytes: readFileSync(join(from, file)) })) }]
    })
    if (!work.length) throw new Error(`${folder} has no pictures for ${Object.keys(current).join(', ')}.`)
    for (const { key, set, fresh } of work) {
      await replace(set, fresh)
      console.log(`${key}: ${fresh.length} pictures uploaded`)
    }
    const after = checksums(await sets(newest))
    for (const { key, fresh } of work)
      if (String(after[key]) !== String(fresh.map(({ bytes }) => md5(bytes))))
        throw new Error(`${key} on App Store Connect is not what was uploaded.`)
    console.log(`${name} has the new pictures, in order, with the same checksums.`)
    return
  }
  if (!live || live.id === newest.id) return console.log(`${name} is the live version: nothing to compare it with.`)
  const same = unchangedSets(checksums(current), checksums(await sets(live)))
  if (!same.length) return console.log(`${name} has other pictures than ${live.attributes.versionString}.`)
  console.log(`${name} still has the pictures of ${live.attributes.versionString} in ${same.join(', ')}.`)
  console.log('Take new ones if the app looks different: docs/contributing/pictures.md')
  process.exitCode = 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main(process.argv.slice(2))
