/**
 * 錄音保存（D）：讓重新整理、換裝置後報告頁仍能對比播放。以分析 id 為 key。
 * - 雲端模式（已登入）：壓成 Opus（frontend/singing/opus.ts，一首 4 分鐘約 1 MB）上傳到 Supabase Storage
 *   的 `recordings/<user_id>/<analysisId>`，只有本人讀得到。瀏覽器不能壓縮時上傳原本的 WAV。
 * - 沒有 Supabase：存在瀏覽器的 IndexedDB，只留最近 KEEP 筆（一首 4 分鐘約 7.7 MB）。
 * 設定頁「保留我的錄音」關掉時不再保存，並刪除已存的錄音。
 * 雲端上傳失敗（例如斷網）時先留在記憶體，網路恢復時自動重傳；這段期間報告頁也讀得到。
 */
import { wavToOpus } from "@/frontend/singing/opus";
import { CLOUD, RECORDINGS_BUCKET, supabase } from "@/frontend/shared/supabase";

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

// ---------------------------------------------------------------- 雲端（Supabase Storage）
let cloudUser: string | null = null;
/** store.ts 在登入／登出時呼叫 */
export function setRecordingsUser(userId: string | null) {
  if (userId !== cloudUser) pendingUploads.clear();
  cloudUser = userId;
}

const bucket = () => supabase().storage.from(RECORDINGS_BUCKET);
const cloudPath = (analysisId: string) => `${cloudUser}/${analysisId}`;

async function saveCloud(analysisId: string, wav: Blob) {
  const blob = (await wavToOpus(wav)) ?? wav;
  const { error } = await bucket().upload(cloudPath(analysisId), blob, { contentType: blob.type || "audio/wav", upsert: true });
  if (error) throw new Error(error.message);
}

/** 上傳失敗、等網路恢復再傳的錄音（以分析 id 為 key；換帳號時清掉） */
const pendingUploads = new Map<string, { user: string; wav: Blob }>();

async function retryPendingUploads() {
  for (const [id, p] of [...pendingUploads]) {
    if (p.user !== cloudUser) {
      pendingUploads.delete(id);
      continue;
    }
    try {
      await saveCloud(id, p.wav);
      pendingUploads.delete(id);
    } catch (e) {
      console.warn("[recording] 重傳失敗，下次連上網路再試", e);
      return;
    }
  }
}
if (typeof window !== "undefined") window.addEventListener("online", () => void retryPendingUploads());

async function getCloud(analysisId: string): Promise<Blob | null> {
  const { data, error } = await bucket().download(cloudPath(analysisId));
  if (error) {
    // 沒存過（舊紀錄、當時關掉保存）不算錯
    if (/not.?found|object not found|400|404/i.test(`${error.message} ${(error as { status?: number }).status ?? ""}`)) return null;
    throw new Error(error.message);
  }
  return data;
}

async function clearCloud() {
  const user = cloudUser;
  for (;;) {
    const { data, error } = await bucket().list(user ?? "", { limit: 100 });
    if (error) throw new Error(error.message);
    const files = (data ?? []).filter((f) => f.id); // 資料夾沒有 id
    if (!files.length) return;
    const { error: rmError } = await bucket().remove(files.map((f) => `${user}/${f.name}`));
    if (rmError) throw new Error(rmError.message);
  }
}

// ---------------------------------------------------------------- 對外
export async function saveRecording(analysisId: string, blob: Blob): Promise<void> {
  if (CLOUD) {
    const user = cloudUser;
    if (!user) return;
    try {
      await saveCloud(analysisId, blob);
    } catch (e) {
      pendingUploads.set(analysisId, { user, wav: blob });
      throw e;
    }
    return;
  }
  await run("readwrite", (s) => s.put({ id: analysisId, blob, at: Date.now() } satisfies StoredRecording));
  const all = await run<StoredRecording[]>("readonly", (s) => s.getAll());
  const old = all.sort((a, b) => b.at - a.at).slice(KEEP);
  for (const r of old) await run("readwrite", (s) => s.delete(r.id));
}

export async function getRecording(analysisId: string): Promise<Blob | null> {
  if (CLOUD) {
    const pending = pendingUploads.get(analysisId);
    if (pending && pending.user === cloudUser) return pending.wav;
    return cloudUser ? getCloud(analysisId) : null;
  }
  const r = await run<StoredRecording | undefined>("readonly", (s) => s.get(analysisId));
  return r?.blob ?? null;
}

export async function clearRecordings(): Promise<void> {
  if (CLOUD) {
    pendingUploads.clear();
    if (cloudUser) await clearCloud();
    return;
  }
  await run("readwrite", (s) => s.clear());
}
