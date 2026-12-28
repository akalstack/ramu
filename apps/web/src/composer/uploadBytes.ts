// The files of messages sent before they reached their host, kept on this device until they are there, so closing the
// app does not lose them. The messages themselves are kept with the thread's other unsent ones; only bytes, which local
// storage can't hold, are here.
const DATABASE = 'ramu-uploads'
const STORE = 'files'

const opened = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error as Error)
  })

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  if (typeof indexedDB === 'undefined') return null
  try {
    const database = await opened()
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(STORE, mode)
        const request = work(transaction.objectStore(STORE))
        transaction.oncomplete = () => resolve(request.result)
        transaction.onabort = transaction.onerror = () => reject(transaction.error as Error)
      })
    } finally {
      database.close()
    }
  } catch {
    // Storage that is full or blocked: the file still goes from memory while the app runs.
    return null
  }
}

export const keepBytes = (id: string, file: File) => run('readwrite', (store) => store.put(file, id))
export const readBytes = async (id: string) => (await run<unknown>('readonly', (store) => store.get(id))) as File | null
export const forgetBytes = (id: string) => run('readwrite', (store) => store.delete(id))
