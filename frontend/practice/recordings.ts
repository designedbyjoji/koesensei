/**
 * 錄音保存（D）：mock 模式／沒有後端時，把每次演唱的錄音存在瀏覽器的 IndexedDB，
 * 重新整理後報告頁仍能對比播放。以分析 id 為 key，只留最近 KEEP 筆（一首 4 分鐘約 7.7 MB）。
 * 設定頁「保留我的錄音」關掉時不再保存，並刪除已存的錄音。
 */
const DB_NAME = "koe";
const STORE = "recordings";
const KEEP = 20;

interface StoredRecording {
  id: string;
  blob: Blob;
  at: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("這個瀏覽器不支援 IndexedDB"));
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const tx = d.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      }),
  );
}

export async function saveRecording(analysisId: string, blob: Blob): Promise<void> {
  await run("readwrite", (s) => s.put({ id: analysisId, blob, at: Date.now() } satisfies StoredRecording));
  const all = await run<StoredRecording[]>("readonly", (s) => s.getAll());
  const old = all.sort((a, b) => b.at - a.at).slice(KEEP);
  for (const r of old) await run("readwrite", (s) => s.delete(r.id));
}

export async function getRecording(analysisId: string): Promise<Blob | null> {
  const r = await run<StoredRecording | undefined>("readonly", (s) => s.get(analysisId));
  return r?.blob ?? null;
}

export async function clearRecordings(): Promise<void> {
  await run("readwrite", (s) => s.clear());
}
