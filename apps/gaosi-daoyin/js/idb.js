// 本机存储：IndexedDB。
// kv   —— 结构化数据（题库、记录、错题本…），启动时整体读进内存，读写都走内存缓存
// img  —— 整页原图（dataURL），体积大，只在需要时按需读取

const DB_NAME = 'gaosi-daoyin'
const DB_VERSION = 1

let dbPromise = null

function openDb() {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv')
      if (!db.objectStoreNames.contains('img')) db.createObjectStore('img')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbPromise
}

function tx(store, mode, run) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(store, mode)
        const store_ = t.objectStore(store)
        let result
        try {
          result = run(store_)
        } catch (err) {
          reject(err)
          return
        }
        t.oncomplete = () => resolve(result?.result ?? result)
        t.onerror = () => reject(t.error)
        t.onabort = () => reject(t.error)
      }),
  )
}

const cache = new Map()

// 启动时把 kv 全部读进内存
export async function preloadAll() {
  const db = await openDb()
  const keys = await new Promise((resolve, reject) => {
    const t = db.transaction('kv', 'readonly')
    const req = t.objectStore('kv').getAllKeys()
    req.onsuccess = () => resolve(req.result || [])
    req.onerror = () => reject(req.error)
  })
  const values = await new Promise((resolve, reject) => {
    const t = db.transaction('kv', 'readonly')
    const req = t.objectStore('kv').getAll()
    req.onsuccess = () => resolve(req.result || [])
    req.onerror = () => reject(req.error)
  })
  cache.clear()
  keys.forEach((k, i) => cache.set(String(k), values[i]))
}

export function peek(key, fallback) {
  if (!cache.has(key)) return fallback
  const v = cache.get(key)
  return v === undefined || v === null ? fallback : v
}

export async function set(key, value) {
  cache.set(key, value)
  await tx('kv', 'readwrite', (s) => s.put(value, key))
  return value
}

export async function remove(key) {
  cache.delete(key)
  await tx('kv', 'readwrite', (s) => s.delete(key))
}

export function keys(prefix = '') {
  return Array.from(cache.keys()).filter((k) => k.startsWith(prefix))
}

export async function getImage(key) {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const t = db.transaction('img', 'readonly')
    const req = t.objectStore('img').get(key)
    req.onsuccess = () => resolve(req.result || null)
    req.onerror = () => reject(req.error)
  })
}

export async function setImage(key, dataUrl) {
  await tx('img', 'readwrite', (s) => s.put(dataUrl, key))
}

export async function removeImages(prefix) {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const t = db.transaction('img', 'readwrite')
    const store = t.objectStore('img')
    const req = store.getAllKeys()
    req.onsuccess = () => {
      for (const k of req.result || []) {
        if (String(k).startsWith(prefix)) store.delete(k)
      }
    }
    t.oncomplete = () => resolve()
    t.onerror = () => reject(t.error)
  })
}

export async function clearAll() {
  cache.clear()
  const db = await openDb()
  await new Promise((resolve, reject) => {
    const t = db.transaction(['kv', 'img'], 'readwrite')
    t.objectStore('kv').clear()
    t.objectStore('img').clear()
    t.oncomplete = () => resolve()
    t.onerror = () => reject(t.error)
  })
}

// 导出 / 导入整套数据（换电脑、备份用）
export async function exportAll() {
  const db = await openDb()
  const images = await new Promise((resolve, reject) => {
    const t = db.transaction('img', 'readonly')
    const store = t.objectStore('img')
    const kreq = store.getAllKeys()
    const vreq = store.getAll()
    t.oncomplete = () =>
      resolve((kreq.result || []).map((k, i) => [String(k), vreq.result[i]]))
    t.onerror = () => reject(t.error)
  })
  return { version: 1, exportedAt: new Date().toISOString(), kv: Object.fromEntries(cache), images }
}

export async function importAll(payload, { keepImages = true } = {}) {
  if (!payload || typeof payload !== 'object' || !payload.kv) throw new Error('备份文件格式不对')
  if (!keepImages) await clearAll()
  for (const [k, v] of Object.entries(payload.kv)) await set(k, v)
  for (const [k, v] of payload.images || []) await setImage(k, v)
}
