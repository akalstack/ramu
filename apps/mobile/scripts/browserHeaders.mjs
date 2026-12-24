// What the browser page is served with. `_headers` is the format Cloudflare reads; a server of one's own sends the same.

const PAGE = {
  'default-src': "'none'",
  // Only the files of this build: no inline script, no eval, nothing from another address. The Markdown reader is
  // WebAssembly inside those files, which this allows without allowing eval.
  'script-src': "'self' 'wasm-unsafe-eval'",
  // The interface sets its styles from script, which browsers count as inline.
  'style-src': "'self' 'unsafe-inline'",
  'font-src': "'self' data:",
  // Pictures in messages and people's pictures on pull requests come from the web, as in the apps.
  'img-src': "'self' data: blob: https:",
  'media-src': "'self' data: blob:",
  // A host can be at any address, so this cannot be narrower than https.
  'connect-src': "'self' https: wss:",
  'frame-src': "'self' blob:",
  'manifest-src': "'self'",
  'worker-src': "'none'",
  'object-src': "'none'",
  'base-uri': "'none'",
  'form-action': "'none'",
  'frame-ancestors': "'none'",
}

/** For a `meta` tag, which cannot say who may frame the page. */
export const policyText = (where) =>
  Object.entries(PAGE)
    .filter(([name]) => where !== 'meta' || name !== 'frame-ancestors')
    .map(([name, value]) => `${name} ${value}`)
    .join('; ')

// The frame an artifact or the terminal runs in: scripts of its own, and no origin, storage, popups or navigation.
const FRAME_POLICY =
  "sandbox allow-scripts; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'self'"

// `no-transform` keeps Cloudflare from adding its analytics script to the page and to the frame artifacts run in.
export const browserHeaders = () => `/*
  Content-Security-Policy: ${policyText('header')}
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Strict-Transport-Security: max-age=31536000
  Cross-Origin-Opener-Policy: same-origin
  Origin-Agent-Cluster: ?1
  Permissions-Policy: camera=(), geolocation=(), payment=(), usb=(), microphone=(self)
  Cache-Control: no-cache, no-transform

/_expo/static/*
  ! Cache-Control
  Cache-Control: public, max-age=31536000, immutable

/frame.html
  ! Content-Security-Policy
  ! X-Frame-Options
  Content-Security-Policy: ${FRAME_POLICY}
  X-Frame-Options: SAMEORIGIN
`
