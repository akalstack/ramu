import { VOICE_NOTES_BYTES } from '@ramu/shared/voiceNotes'

/** A published file, taken only from this address and used only when its content matches the digest here. */
export interface SpeechAsset {
  url: string
  algorithm: 'sha256' | 'sha512'
  /** Base64 for the npm registry's own digests, hex for the model's. */
  digest: string
  encoding: 'hex' | 'base64'
}

export interface SpeechRelease {
  /** Names the pair on disk, so a newer pin never uses older files. */
  id: string
  model: SpeechAsset
  engine: SpeechAsset
  bytes: number
}

const ENGINE = '1.2.0-rc.4'
/** whisper.cpp built as a Node add-on (MIT), as published on the npm registry for each system. */
const ENGINES: Record<string, string> = {
  'darwin-arm64': 'ZTQvSXmol990+oSY5x15OvQX1WL4dAJCqVxLZtrE0NrKbdRbDR+YbY4/ejJThu77KznkEZDr1SwOMelYIHcxOQ==',
  'darwin-x64': 'ONpTi/ioDBRsTKLvx+rHuBsITr/FM8/WsLAPWGmgDkEatEGcUBHu1sYagh0KojXwRDgKpFjXzTLi2T3i7SqF/A==',
  'linux-x64': 'O/0HIdlhTQTscsI+iqfd5hNxgbuXghOqYudumT+J/p9gb+l7M54xuI/u2NXEstaNCnHOsrLhO7JYhKYBXmdIeA==',
  'linux-arm64': 'J31xPAuJpCbd+mPEDcpNEAzDOJMaODw152EVziwNrVoqofdG7zcDGXPkUokvFcwBgtwgOOEvXjW7yT1+7NaS4g==',
  'win32-x64': 'ZT00MPcYP8ao497+Gccp1WaF6ZnbC2X8qr2ZT6JOBR1SFwuW9P/wNp30Eg/Mm0Ap8D8smGOs19f47GUHVgIYwQ==',
  'win32-arm64': '7AgpvxNnYp1w5pgZS7emmOlDDVMrHc6UzJOx8wNfcVPOzefpje0lDGDdIxybSh5QEHyECDgzMntmhgc12KtXtA==',
}

/** Whisper large-v3-turbo in 5 bits (MIT), from the whisper.cpp author's own repository at one revision. */
const MODEL: SpeechAsset = {
  url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-large-v3-turbo-q5_0.bin',
  algorithm: 'sha256',
  digest: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2',
  encoding: 'hex',
}

/** The engine for this host, or null where none is published. */
export function speechRelease(platform: string = process.platform, arch: string = process.arch): SpeechRelease | null {
  const target = `${platform}-${arch}`
  const digest = ENGINES[target]
  if (!digest) return null
  const name = `node-whisper-${target}`
  return {
    id: `${ENGINE}-${MODEL.digest.slice(0, 8)}`,
    model: MODEL,
    engine: {
      url: `https://registry.npmjs.org/@fugood/${name}/-/${name}-${ENGINE}.tgz`,
      algorithm: 'sha512',
      digest,
      encoding: 'base64',
    },
    bytes: VOICE_NOTES_BYTES,
  }
}
