import { t } from '../i18n'

/** A file's bytes as a `data:` address, the form pictures are drawn from and files are sent in. */
export const readDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error(t('Could not read {0}', { 0: file.name })))
    reader.readAsDataURL(file)
  })
