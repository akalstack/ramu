/** Hands a file this page holds to the browser's own downloads. */
export function saveInBrowser(url: string, name: string) {
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
}

/** The same for content that has no address yet. */
export function saveContentInBrowser(content: BlobPart, name: string, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([content], { type }))
  saveInBrowser(url, name)
  // The browser has taken the file by then; a slow one still reads it after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
