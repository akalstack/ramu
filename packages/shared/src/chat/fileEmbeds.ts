/** A markdown image, its target in angle brackets or bare; a bare path may hold spaces and one pair of parentheses. */
const EMBED = /!\[([^\]]*)\]\(\s*(?:<([^>\n]+)>|((?:[^()\n]|\([^()\n]*\))+?))(?:\s+"[^"\n]*")?\s*\)/g
/** A web or inline image is a link the app can show or follow; anything else is a file on the host. */
const REMOTE = /^(https?|data|blob):/i
const PICTURE = /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico|heic)$/i
const FILE = /\.[a-z0-9]{1,8}$/i
const ARTIFACT = /^ramu:\/\/artifact\//i
/** Code shows what is written in it, so nothing in it is a file to send or draw. */
const CODE = /(```[\s\S]*?(?:```|$)|`[^`\n]*`)/

/** A file on the host that a reply embeds as `![what it is](/its/path)`. */
export interface EmbeddedFile {
  caption: string
  path: string
}

const eachEmbed = (text: string, replace: (whole: string, file: EmbeddedFile) => string): string =>
  text
    .split(CODE)
    .map((part, index) =>
      index % 2
        ? part
        : part.replace(EMBED, (whole, caption: string, angled?: string, bare?: string) => {
            const path = (angled ?? bare ?? '').trim()
            return REMOTE.test(path) ? whole : replace(whole, { caption: caption.trim(), path })
          }),
    )
    .join('')

/** Takes the host's files out of a reply: a chat app can't open a path, so they go as attachments. */
export function splitEmbeddedFiles(reply: string): { text: string; files: EmbeddedFile[] } {
  const files: EmbeddedFile[] = []
  const text = eachEmbed(reply, (_whole, file) => {
    if (!files.some((other) => other.path === file.path)) files.push(file)
    return ''
  })
  if (!files.length) return { text: reply, files }
  return {
    text: text
      .replace(/[ \t]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    files,
  }
}

/** Shows an embedded file that is no picture, such as a PDF, as a link to it instead of a picture that cannot load. */
export function embeddedFilesAsLinks(text: string): string {
  if (!text.includes('![')) return text
  return eachEmbed(text, (whole, { caption, path }) =>
    ARTIFACT.test(path) || (FILE.test(path) && !PICTURE.test(path))
      ? `[${caption || path.split(/[\\/]/).at(-1)}](<${path}>)`
      : whole,
  )
}
