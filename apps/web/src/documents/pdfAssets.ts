import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

// The files pdf.js asks for by name: character maps for Chinese, Japanese and Korean text, stand-ins for the fonts a
// PDF may leave out, and image decoders. Never inlined: a `data:` address cannot be fetched under the window's policy,
// and the text that needs a small map would come out blank.
const FILES = import.meta.glob<string>(
  [
    '../../../../node_modules/pdfjs-dist/cmaps/*.bcmap',
    '../../../../node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}',
    '../../../../node_modules/pdfjs-dist/wasm/{jbig2,openjpeg,qcms_bg}.wasm',
    // The terms those files are shared under travel with them.
    '../../../../node_modules/pdfjs-dist/{cmaps,standard_fonts,wasm}/LICENSE*',
  ],
  { eager: true, query: '?url&no-inline', import: 'default' },
)
const ADDRESS = new Map(Object.entries(FILES).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1), url]))

/** Answers pdf.js's requests for those files from the app's own, and nothing else. */
class AppFiles {
  async fetch({ filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const address = ADDRESS.get(filename)
    if (!address) throw new Error(`No such PDF resource: ${filename}`)
    return new Uint8Array(await (await fetch(address)).arrayBuffer())
  }
}

/** A picture with more pixels than this is left out of its page rather than drawn. */
const MAX_IMAGE_PIXELS = 100_000_000

/** Opens a PDF on a thread of its own, which ends with `close`. Scripts and form logic in the file never run. */
export function openPdf(bytes: Uint8Array) {
  const thread = new Worker(workerUrl, { type: 'module' })
  const worker = pdfjs.PDFWorker.create({ port: thread })
  const task = pdfjs.getDocument({
    // Handed over to the thread, so the caller's own bytes stay whole.
    data: bytes.slice(),
    worker,
    BinaryDataFactory: AppFiles,
    useWorkerFetch: false,
    enableXfa: false,
    maxImageSize: MAX_IMAGE_PIXELS,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  })
  return {
    task,
    close: () => {
      void task
        .destroy()
        .catch(() => {})
        .finally(() => {
          worker.destroy()
          thread.terminate()
        })
    },
  }
}
