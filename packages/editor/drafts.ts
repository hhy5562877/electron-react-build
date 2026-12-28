import type { Project } from '../schema/index.ts'

export interface DocumentRef {
  id: string
  file: string
  revision: string
  compact: boolean
}
export type OpenDocument = DocumentRef & { project: Project }
export interface Draft {
  project: Project
  revision?: string
}
let db: Promise<IDBDatabase> | undefined
export async function draft(key: string, change?: Draft | null): Promise<Draft | undefined> {
  db ??= new Promise((resolve, reject) => {
    const op = indexedDB.open('erb-studio', 1)
    op.onupgradeneeded = () => op.result.createObjectStore('drafts')
    op.onsuccess = () => resolve(op.result)
    op.onerror = () => reject(op.error)
  })
  const store = await db
  return new Promise((resolve, reject) => {
    const tx = store.transaction('drafts', change === undefined ? 'readonly' : 'readwrite')
    const drafts = tx.objectStore('drafts')
    const req = change === undefined ? drafts.get(key) : change ? drafts.put(change, key) : drafts.delete(key)
    tx.oncomplete = () => resolve(change === undefined ? req.result : undefined)
    tx.onabort = () => reject(tx.error)
  })
}
