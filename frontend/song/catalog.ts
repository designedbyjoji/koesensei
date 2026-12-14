/**
 * A｜原曲解構：事先解構好的 Demo 歌（靜態檔案）。
 *
 * 部署版沒有後端可以跑解構，所以把歌在本機解構好，用 `backend.songs.publish` 發佈成：
 *   public/songs/index.json        SongSummary[]（首頁列表）
 *   public/songs/<id>/song.json    SongData（音檔網址可以是 /songs/<id>/... 或 R2 的完整網址）
 * mock 模式下 songApi 會把這些歌和範例歌一起列出來。
 */
import type { SongData, SongSummary } from "@/contracts";

export const CATALOG_BASE = "/songs";

type Fetch = (url: string) => Promise<Response>;

let cache: Promise<SongSummary[]> | null = null;

/** 讀目錄；沒有 index.json（還沒發佈任何歌）或格式不對時回傳空陣列 */
export function listCatalog(fetchFn: Fetch = fetch): Promise<SongSummary[]> {
  if (!cache) {
    cache = fetchFn(`${CATALOG_BASE}/index.json`)
      .then((r) => (r.ok ? r.json() : []))
      .then((list: unknown) => (Array.isArray(list) ? (list as SongSummary[]) : []))
      .catch(() => []);
  }
  return cache;
}

export async function isCatalogSong(id: string, fetchFn: Fetch = fetch): Promise<boolean> {
  return (await listCatalog(fetchFn)).some((s) => s.id === id);
}

export async function getCatalogSong(id: string, fetchFn: Fetch = fetch): Promise<SongData> {
  const r = await fetchFn(`${CATALOG_BASE}/${encodeURIComponent(id)}/song.json`);
  if (!r.ok) throw new Error(`讀不到歌曲 ${id}（${r.status}）`);
  return (await r.json()) as SongData;
}

/** 測試用：清掉目錄快取 */
export function resetCatalogCache() {
  cache = null;
}
